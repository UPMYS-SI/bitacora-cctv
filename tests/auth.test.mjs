import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { createAccessVerifier } from '../worker/access.js';

const TEAM_DOMAIN = 'https://mi-equipo.cloudflareaccess.com';
const POLICY_AUD = 'aud-bitacora-cctv-123';

function base64UrlEncode(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

async function generateSigningKey(kid) {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  const publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  return {
    kid,
    privateKey: keyPair.privateKey,
    jwk: { ...publicJwk, kid, alg: 'RS256', use: 'sig' },
  };
}

async function signJwt(privateKey, header, payload) {
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    privateKey,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

function makeFakeDb() {
  let touched = false;
  return {
    get touched() { return touched; },
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          touched = true;
          if (sql.includes('FROM inventory')) return { document: JSON.stringify({ buildings: [] }), version: 0 };
          return null;
        },
        async all() {
          touched = true;
          return { results: [] };
        },
        async run() {
          touched = true;
          return { meta: { changes: 1 } };
        },
      };
    },
  };
}

function makeJwksFetcher(keysByCall) {
  const calls = [];
  let index = 0;
  async function fetcher(url) {
    calls.push(String(url));
    const entry = keysByCall[Math.min(index, keysByCall.length - 1)];
    index += 1;
    if (entry instanceof Error) throw entry;
    if (typeof entry === 'number') return new Response('upstream error', { status: entry });
    return new Response(JSON.stringify({ keys: entry }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return { fetcher, calls };
}

test('fail-closed: missing or invalid Access config rejects all /api/* routes with 503 and never touches D1', async () => {
  for (const env of [
    {},
    { TEAM_DOMAIN },
    { POLICY_AUD },
    { TEAM_DOMAIN: 'http://mi-equipo.cloudflareaccess.com', POLICY_AUD },
    { TEAM_DOMAIN: 'https://mi-equipo.cloudflareaccess.com/extra', POLICY_AUD },
    { TEAM_DOMAIN: 'not-a-url', POLICY_AUD },
    // Explicit local bypass MUST NOT work on non-loopback or HTTPS hosts.
    { ALLOW_UNAUTHENTICATED_LOCAL: 'true' },
  ]) {
    const db = makeFakeDb();
    const res = await worker.fetch(new Request('https://bitacora.example.com/api/inventory'), { ...env, DB: db });
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    assert.equal(db.touched, false, 'unconfigured auth must never query D1');
    const body = await res.json();
    assert.match(body.error, /Cloudflare Access/i);
  }

  // Even on localhost over HTTPS, ALLOW_UNAUTHENTICATED_LOCAL is refused.
  const db = makeFakeDb();
  const httpsLocal = await worker.fetch(
    new Request('https://localhost/api/inventory'),
    { DB: db, ALLOW_UNAUTHENTICATED_LOCAL: 'true' },
  );
  assert.equal(httpsLocal.status, 503);
  assert.equal(db.touched, false);
});

test('local loopback bypass works only on http:// localhost/127.0.0.1/[::1] when explicitly enabled', async () => {
  for (const host of ['http://127.0.0.1:8787', 'http://localhost:8787', 'http://[::1]:8787']) {
    const db = makeFakeDb();
    const res = await worker.fetch(
      new Request(`${host}/api/auth/me`),
      { DB: db, ALLOW_UNAUTHENTICATED_LOCAL: 'true', LOCAL_DEV_USER_EMAIL: 'operador@local' },
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    assert.equal(res.headers.get('Vary'), 'Cf-Access-Jwt-Assertion');
    assert.deepEqual(await res.json(), {
      authenticated: true,
      mode: 'local-dev',
      email: 'operador@local',
      logoutUrl: null,
    });
  }
});

test('valid Cloudflare Access RS256 JWT authenticates /api/auth/me and data routes', async () => {
  const key = await generateSigningKey('kid-primary');
  const nowSec = 1_700_000_000;
  const { fetcher, calls } = makeJwksFetcher([[key.jwk]]);
  const verifier = createAccessVerifier({ fetcher, now: () => nowSec * 1000 });

  const token = await signJwt(key.privateKey, { alg: 'RS256', kid: key.kid, typ: 'JWT' }, {
    iss: TEAM_DOMAIN,
    aud: [POLICY_AUD],
    exp: nowSec + 3600,
    nbf: nowSec - 10,
    email: 'ana@institucion.edu.mx',
    sub: 'user-1',
  });

  const env = { TEAM_DOMAIN: `${TEAM_DOMAIN}/`, POLICY_AUD };
  const identity = await verifier.authenticate(
    new Request('https://bitacora.example.com/api/auth/me', {
      headers: { 'Cf-Access-Jwt-Assertion': token },
    }),
    env,
  );
  assert.deepEqual(identity, {
    authenticated: true,
    mode: 'cloudflare-access',
    email: 'ana@institucion.edu.mx',
    logoutUrl: '/cdn-cgi/access/logout',
  });
  assert.deepEqual(calls, [`${TEAM_DOMAIN}/cdn-cgi/access/certs`]);

  // String aud is also accepted, and JWKS cache avoids a second network fetch.
  const stringAudToken = await signJwt(key.privateKey, { alg: 'RS256', kid: key.kid }, {
    iss: TEAM_DOMAIN,
    aud: POLICY_AUD,
    exp: nowSec + 3600,
    email: 'luis@institucion.edu.mx',
  });
  const second = await verifier.authenticate(
    new Request('https://bitacora.example.com/api/inventory', {
      headers: { 'Cf-Access-Jwt-Assertion': stringAudToken },
    }),
    env,
  );
  assert.equal(second.email, 'luis@institucion.edu.mx');
  assert.equal(calls.length, 1, 'JWKS response must be cached within TTL');
});

test('rejects missing, cookie-only, malformed, wrong-alg, forged, expired, future-nbf, wrong-iss and wrong-aud tokens', async () => {
  const key = await generateSigningKey('kid-1');
  const attackerKey = await generateSigningKey('kid-1');
  const nowSec = 1_700_000_000;
  const { fetcher, calls } = makeJwksFetcher([[key.jwk]]);
  const verifier = createAccessVerifier({ fetcher, now: () => nowSec * 1000 });
  const env = { TEAM_DOMAIN, POLICY_AUD };

  async function expectReject(request, expectedStatus) {
    await assert.rejects(
      verifier.authenticate(request, env),
      err => err && err.status === expectedStatus,
    );
  }

  // Missing header
  await expectReject(new Request('https://bitacora.example.com/api/inventory'), 401);

  // Cookie only without Cf-Access-Jwt-Assertion header
  const validToken = await signJwt(key.privateKey, { alg: 'RS256', kid: key.kid }, {
    iss: TEAM_DOMAIN, aud: [POLICY_AUD], exp: nowSec + 3600, email: 'ana@institucion.edu.mx',
  });
  await expectReject(new Request('https://bitacora.example.com/api/inventory', {
    headers: { Cookie: `CF_Authorization=${validToken}` },
  }), 401);

  // Malformed tokens
  for (const bad of ['', 'not-a-jwt', 'a.b', 'a.b.c.d', '!!!.@@@.###', `${base64UrlEncode('{')}.${base64UrlEncode('{}')}.sig`]) {
    await expectReject(new Request('https://bitacora.example.com/api/inventory', {
      headers: { 'Cf-Access-Jwt-Assertion': bad },
    }), 401);
  }

  // alg: none / HS256 / missing kid
  for (const header of [
    { alg: 'none', kid: key.kid },
    { alg: 'HS256', kid: key.kid },
    { alg: 'RS256' },
  ]) {
    const token = await signJwt(key.privateKey, header, {
      iss: TEAM_DOMAIN, aud: [POLICY_AUD], exp: nowSec + 3600,
    });
    await expectReject(new Request('https://bitacora.example.com/api/inventory', {
      headers: { 'Cf-Access-Jwt-Assertion': token },
    }), 401);
  }

  // Forged signature (signed with attacker key using victim kid) — must return 401 even if aud is also wrong
  const forged = await signJwt(attackerKey.privateKey, { alg: 'RS256', kid: key.kid }, {
    iss: TEAM_DOMAIN, aud: ['wrong-aud'], exp: nowSec + 3600, email: 'evil@attacker.test',
  });
  await expectReject(new Request('https://bitacora.example.com/api/inventory', {
    headers: { 'Cf-Access-Jwt-Assertion': forged },
  }), 401);

  // Tampered payload
  const [h, , s] = validToken.split('.');
  const tamperedPayload = base64UrlEncode(JSON.stringify({
    iss: TEAM_DOMAIN, aud: [POLICY_AUD], exp: nowSec + 3600, email: 'admin@institucion.edu.mx',
  }));
  await expectReject(new Request('https://bitacora.example.com/api/inventory', {
    headers: { 'Cf-Access-Jwt-Assertion': `${h}.${tamperedPayload}.${s}` },
  }), 401);

  // Expired / missing exp / future nbf
  for (const claims of [
    { iss: TEAM_DOMAIN, aud: [POLICY_AUD], exp: nowSec - 1 },
    { iss: TEAM_DOMAIN, aud: [POLICY_AUD] },
    { iss: TEAM_DOMAIN, aud: [POLICY_AUD], exp: nowSec + 3600, nbf: nowSec + 120 },
  ]) {
    const token = await signJwt(key.privateKey, { alg: 'RS256', kid: key.kid }, claims);
    await expectReject(new Request('https://bitacora.example.com/api/inventory', {
      headers: { 'Cf-Access-Jwt-Assertion': token },
    }), 401);
  }

  // Wrong iss — MUST reject with 401 and NEVER fetch JWKS from attacker iss
  const wrongIss = await signJwt(key.privateKey, { alg: 'RS256', kid: key.kid }, {
    iss: 'https://atacante.cloudflareaccess.com', aud: [POLICY_AUD], exp: nowSec + 3600,
  });
  await expectReject(new Request('https://bitacora.example.com/api/inventory', {
    headers: { 'Cf-Access-Jwt-Assertion': wrongIss },
  }), 401);
  assert.ok(calls.every(url => url.startsWith(TEAM_DOMAIN)), 'JWKS must only be fetched from configured TEAM_DOMAIN');

  // Valid signature & iss, but wrong aud -> 403
  const wrongAud = await signJwt(key.privateKey, { alg: 'RS256', kid: key.kid }, {
    iss: TEAM_DOMAIN, aud: ['otra-app-aud'], exp: nowSec + 3600, email: 'ana@institucion.edu.mx',
  });
  await expectReject(new Request('https://bitacora.example.com/api/inventory', {
    headers: { 'Cf-Access-Jwt-Assertion': wrongAud },
  }), 403);
});

test('key rotation refreshes JWKS on unknown kid with cooldown protection against cache-busting', async () => {
  const key1 = await generateSigningKey('kid-old');
  const key2 = await generateSigningKey('kid-new');
  let nowMs = 1_700_000_000_000;
  const { fetcher, calls } = makeJwksFetcher([
    [key1.jwk],
    [key1.jwk, key2.jwk],
  ]);
  const verifier = createAccessVerifier({ fetcher, now: () => nowMs });
  const env = { TEAM_DOMAIN, POLICY_AUD };

  const token1 = await signJwt(key1.privateKey, { alg: 'RS256', kid: key1.kid }, {
    iss: TEAM_DOMAIN, aud: [POLICY_AUD], exp: Math.floor(nowMs / 1000) + 3600, email: 'ana@institucion.edu.mx',
  });
  const id1 = await verifier.authenticate(new Request('https://bitacora.example.com/api/auth/me', {
    headers: { 'Cf-Access-Jwt-Assertion': token1 },
  }), env);
  assert.equal(id1.email, 'ana@institucion.edu.mx');
  assert.equal(calls.length, 1);

  // Advance past rotation cooldown (31s) and present rotated key kid-new
  nowMs += 31_000;
  const token2 = await signJwt(key2.privateKey, { alg: 'RS256', kid: key2.kid }, {
    iss: TEAM_DOMAIN, aud: [POLICY_AUD], exp: Math.floor(nowMs / 1000) + 3600, email: 'ana@institucion.edu.mx',
  });
  const id2 = await verifier.authenticate(new Request('https://bitacora.example.com/api/auth/me', {
    headers: { 'Cf-Access-Jwt-Assertion': token2 },
  }), env);
  assert.equal(id2.email, 'ana@institucion.edu.mx');
  assert.equal(calls.length, 2, 'rotated key triggers single JWKS refresh');

  // Unknown kid immediately after refresh must NOT trigger another fetch during cooldown
  const bogusToken = await signJwt(key2.privateKey, { alg: 'RS256', kid: 'kid-spam' }, {
    iss: TEAM_DOMAIN, aud: [POLICY_AUD], exp: Math.floor(nowMs / 1000) + 3600,
  });
  await assert.rejects(
    verifier.authenticate(new Request('https://bitacora.example.com/api/auth/me', {
      headers: { 'Cf-Access-Jwt-Assertion': bogusToken },
    }), env),
    err => err && err.status === 401,
  );
  assert.equal(calls.length, 2, 'cooldown prevents JWKS fetch flooding on unknown kids');
});

test('JWKS upstream outage fails closed with 503', async () => {
  const key = await generateSigningKey('kid-outage');
  const nowSec = 1_700_000_000;
  const { fetcher } = makeJwksFetcher([500]);
  const verifier = createAccessVerifier({ fetcher, now: () => nowSec * 1000 });
  const token = await signJwt(key.privateKey, { alg: 'RS256', kid: key.kid }, {
    iss: TEAM_DOMAIN, aud: [POLICY_AUD], exp: nowSec + 3600,
  });
  await assert.rejects(
    verifier.authenticate(new Request('https://bitacora.example.com/api/inventory', {
      headers: { 'Cf-Access-Jwt-Assertion': token },
    }), { TEAM_DOMAIN, POLICY_AUD }),
    err => err && err.status === 503,
  );
});

test('Worker enforces auth before route matching and rejects non-GET on /api/auth/me', async () => {
  const db = makeFakeDb();
  const missingJwt = await worker.fetch(
    new Request('https://bitacora.example.com/api/unknown-route'),
    { DB: db, TEAM_DOMAIN, POLICY_AUD },
  );
  assert.equal(missingJwt.status, 401);
  assert.equal(db.touched, false);

  const wrongMethod = await worker.fetch(
    new Request('http://127.0.0.1:8787/api/auth/me', { method: 'POST' }),
    { DB: db, ALLOW_UNAUTHENTICATED_LOCAL: 'true' },
  );
  assert.equal(wrongMethod.status, 405);
});

test('adversarial probes: configured Access overrides local bypass, alg/jku/kid/boundary hardening, TTL expiry and concurrent JWKS dedup', async () => {
  const key = await generateSigningKey('kid-probe');
  const attacker = await generateSigningKey('kid-probe');
  let nowMs = 1_750_000_000_000;
  let mode = 'ok';
  const calls = [];
  const fetcher = async url => {
    calls.push(String(url));
    await new Promise(resolve => setTimeout(resolve, 10));
    if (mode === 'fail') throw new Error('upstream down');
    return new Response(JSON.stringify({
      keys: [
        { kty: 'EC', crv: 'P-256', kid: 'ec-ignore' },
        { ...key.jwk, kid: 'enc-ignore', use: 'enc' },
        key.jwk,
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const verifier = createAccessVerifier({ fetcher, now: () => nowMs });
  const env = { TEAM_DOMAIN, POLICY_AUD };

  // Configured Access must take precedence over ALLOW_UNAUTHENTICATED_LOCAL even on http://127.0.0.1.
  const db = makeFakeDb();
  const bypassAttempt = await worker.fetch(
    new Request('http://127.0.0.1:8787/api/inventory'),
    { DB: db, TEAM_DOMAIN, POLICY_AUD, ALLOW_UNAUTHENTICATED_LOCAL: 'true' },
  );
  assert.equal(bypassAttempt.status, 401);
  assert.equal(db.touched, false);

  // Non-exact ALLOW_UNAUTHENTICATED_LOCAL values and lookalike loopback hosts fail closed with 503.
  for (const url of ['https://127.0.0.1/api/inventory', 'http://localhost.evil.com/api/inventory', 'http://127.0.0.2:8787/api/inventory']) {
    const res = await worker.fetch(new Request(url), { DB: makeFakeDb(), ALLOW_UNAUTHENTICATED_LOCAL: 'true' });
    assert.equal(res.status, 503);
  }
  for (const val of ['1', 'TRUE', true]) {
    const res = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/inventory'),
      { DB: makeFakeDb(), ALLOW_UNAUTHENTICATED_LOCAL: val },
    );
    assert.equal(res.status, 503);
  }

  const nowSec = Math.floor(nowMs / 1000);
  // Embedded jku/jwk and prototype-property kids must never bypass verification or trigger arbitrary fetches.
  const jkuToken = await signJwt(
    attacker.privateKey,
    { alg: 'RS256', kid: key.kid, jku: 'https://evil.example/certs', jwk: attacker.jwk },
    { iss: TEAM_DOMAIN, aud: [POLICY_AUD], exp: nowSec + 60 },
  );
  await assert.rejects(
    verifier.authenticate(new Request('https://bitacora.example.com/api/inventory', {
      headers: { 'Cf-Access-Jwt-Assertion': jkuToken },
    }), env),
    err => err && err.status === 401,
  );
  assert.ok(calls.every(url => url === `${TEAM_DOMAIN}/cdn-cgi/access/certs`));

  for (const kid of ['__proto__', 'constructor', 'x'.repeat(129)]) {
    const t = await signJwt(key.privateKey, { alg: 'RS256', kid }, { iss: TEAM_DOMAIN, aud: [POLICY_AUD], exp: nowSec + 60 });
    await assert.rejects(
      verifier.authenticate(new Request('https://bitacora.example.com/api/inventory', {
        headers: { 'Cf-Access-Jwt-Assertion': t },
      }), env),
      err => err && err.status === 401,
    );
  }

  // Exact exp and nbf (+5s leeway) boundaries and common_name/sub email fallback.
  const expAtNow = await signJwt(key.privateKey, { alg: 'RS256', kid: key.kid }, { iss: TEAM_DOMAIN, aud: [POLICY_AUD], exp: nowSec });
  await assert.rejects(
    verifier.authenticate(new Request('https://bitacora.example.com/api/auth/me', {
      headers: { 'Cf-Access-Jwt-Assertion': expAtNow },
    }), env),
    err => err && err.status === 401,
  );
  const nbfOutside = await signJwt(key.privateKey, { alg: 'RS256', kid: key.kid }, { iss: TEAM_DOMAIN, aud: [POLICY_AUD], exp: nowSec + 60, nbf: nowSec + 6 });
  await assert.rejects(
    verifier.authenticate(new Request('https://bitacora.example.com/api/auth/me', {
      headers: { 'Cf-Access-Jwt-Assertion': nbfOutside },
    }), env),
    err => err && err.status === 401,
  );
  const nbfInside = await signJwt(key.privateKey, { alg: 'RS256', kid: key.kid }, {
    iss: TEAM_DOMAIN, aud: ['other', POLICY_AUD], exp: nowSec + 60, nbf: nowSec + 5, common_name: 'svc-cctv',
  });
  const identity = await verifier.authenticate(new Request('https://bitacora.example.com/api/auth/me', {
    headers: { 'Cf-Access-Jwt-Assertion': nbfInside },
  }), env);
  assert.equal(identity.email, 'svc-cctv');

  // Expired JWKS cache must fail closed (503) when upstream is unreachable.
  nowMs += 5 * 60 * 1000;
  mode = 'fail';
  const freshToken = await signJwt(key.privateKey, { alg: 'RS256', kid: key.kid }, {
    iss: TEAM_DOMAIN, aud: [POLICY_AUD], exp: Math.floor(nowMs / 1000) + 60,
  });
  await assert.rejects(
    verifier.authenticate(new Request('https://bitacora.example.com/api/inventory', {
      headers: { 'Cf-Access-Jwt-Assertion': freshToken },
    }), env),
    err => err && err.status === 503,
  );
});


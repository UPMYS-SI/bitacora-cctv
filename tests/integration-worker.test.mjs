import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const TEAM_DOMAIN = 'https://mi-equipo.cloudflareaccess.com';
const POLICY_AUD = 'aud-integration-camera-logbook';

async function createAccessFixture() {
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
  const kid = 'kid-miniflare-1';
  const jwk = { ...publicJwk, kid, alg: 'RS256', use: 'sig' };
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    iss: TEAM_DOMAIN,
    aud: [POLICY_AUD],
    exp: nowSec + 3600,
    nbf: nowSec - 10,
    email: 'supervisor@institucion.edu.mx',
  })).toString('base64url');
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    keyPair.privateKey,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  const token = `${header}.${payload}.${Buffer.from(new Uint8Array(signature)).toString('base64url')}`;
  return { jwk, token };
}

// No Wrangler configuration or persistence path: Miniflare owns disposable,
// isolated storage and never opens the application's .wrangler database.
test('Worker HTTP + D1: Cloudflare Access JWT verification, inventory, confirmation, immutable daily review and history', async t => {
  const { jwk, token } = await createAccessFixture();
  const runtime = new Miniflare(convertV4MiniflareOptions({
    port: 0,
    cf: false,
    modules: [
      {
        type: 'ESModule',
        path: 'worker/index.js',
        contents: await readFile(new URL('../worker/index.js', import.meta.url), 'utf8'),
      },
      {
        type: 'ESModule',
        path: 'worker/access.js',
        contents: await readFile(new URL('../worker/access.js', import.meta.url), 'utf8'),
      },
    ],
    compatibilityDate: '2026-06-01',
    d1Databases: { DB: 'integration-only' },
    d1Persist: false,
    bindings: { TEAM_DOMAIN, POLICY_AUD },
    outboundService(request) {
      if (request.url === `${TEAM_DOMAIN}/cdn-cgi/access/certs`) {
        return new Response(JSON.stringify({ keys: [jwk] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Unexpected outbound request', { status: 500 });
    },
  }));
  t.after(() => runtime.dispose());
  const db = await runtime.getD1Database('DB');
  const migration = await readFile(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8');
  await db.batch(migration.split(';').map(sql => sql.trim()).filter(Boolean).map(sql => db.prepare(sql)));

  // Unauthenticated request is rejected before touching D1.
  const unauth = await runtime.dispatchFetch('https://bitacora.example.com/api/inventory');
  assert.equal(unauth.status, 401);
  assert.equal(unauth.headers.get('Cache-Control'), 'no-store');
  assert.equal(unauth.headers.get('Vary'), 'Cf-Access-Jwt-Assertion');

  async function call(path, method = 'GET', body) {
    // dispatchFetch sends HTTP through workerd, not a direct call to worker.fetch.
    const response = await runtime.dispatchFetch(`https://bitacora.example.com${path}`, {
      method,
      headers: {
        'Cf-Access-Jwt-Assertion': token,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('Vary'), 'Cf-Access-Jwt-Assertion');
    assert.match(response.headers.get('Content-Type'), /^application\/json/);
    return { status: response.status, body: await response.json() };
  }
  assert.deepEqual(await call('/api/auth/me'), {
    status: 200,
    body: {
      authenticated: true,
      mode: 'cloudflare-access',
      email: 'supervisor@institucion.edu.mx',
      logoutUrl: '/cdn-cgi/access/logout',
    },
  });
  const emptyHistory = { status: 200, body: { reviews: [] } };
  assert.deepEqual(await call('/api/inventory'), { status: 200, body: { buildings: [] } });
  assert.deepEqual(await call('/api/reviews'), emptyHistory);

  const inventory = { buildings: [{ id: 'b1', name: 'Edificio norte', nvrs: [
    { id: 'n1', name: 'NVR acceso', cameras: [
      { id: 'c1', name: 'Entrada', active: true },
      { id: 'c2', name: 'Pasillo', active: true },
      { id: 'c3', name: 'Retirada', active: false },
    ] },
  ] }] };
  assert.deepEqual(await call('/api/inventory', 'PUT', inventory), { status: 200, body: inventory });
  assert.deepEqual(await call('/api/inventory'), { status: 200, body: inventory });
  // Inventory replacement must preserve validation and leave persisted data alone on rejection.
  const invalidInventory = structuredClone(inventory);
  invalidInventory.buildings[0].nvrs[0].cameras[1].id = 'c1';
  assert.deepEqual(await call('/api/inventory', 'PUT', invalidInventory), {
    status: 400, body: { error: 'Inventario inválido.' },
  });
  assert.deepEqual(await call('/api/inventory'), { status: 200, body: inventory });
  assert.deepEqual(await call('/api/reviews'), emptyHistory);

  const input = {
    reviewDate: '2026-06-01', responsible: 'Ana',
    entries: [
      { cameraId: 'c1', status: 'ok', observation: '' },
      { cameraId: 'c2', status: 'failure', observation: 'Sin imagen' },
    ],
  };
  // A visually-OK draft is not a stored review: all active cameras must be explicit.
  for (const entries of [[], input.entries.slice(0, 1)]) {
    assert.deepEqual(await call('/api/reviews', 'POST', { ...input, entries }), {
      status: 400,
      body: { error: 'Debe confirmar exactamente todas las cámaras activas con estado válido.' },
    });
    assert.deepEqual(await call('/api/reviews'), emptyHistory);
    assert.deepEqual(await call('/api/inventory'), { status: 200, body: inventory });
  }

  const before = Date.now();
  const saved = await call('/api/reviews', 'POST', {
    ...input,
    // Client-supplied identity/timestamp and snapshot labels are never authoritative.
    id: 'client-id', createdAt: '2000-01-01T00:00:00.000Z',
    entries: input.entries.map(entry => ({ ...entry, cameraName: 'Forged name' })),
  });
  const after = Date.now();
  assert.equal(saved.status, 201);
  assert.match(saved.body.id, /^[0-9a-f-]{36}$/);
  assert.notEqual(saved.body.id, 'client-id');
  assert.equal(new Date(saved.body.createdAt).toISOString(), saved.body.createdAt);
  // Bounds, rather than a hard-coded current date or sleep, verify server time.
  assert.ok(Date.parse(saved.body.createdAt) >= before && Date.parse(saved.body.createdAt) <= after);
  const expected = {
    id: saved.body.id, reviewDate: input.reviewDate, responsible: 'Ana', createdAt: saved.body.createdAt,
    entries: input.entries.map((entry, index) => ({
      cameraId: entry.cameraId, cameraName: ['Entrada', 'Pasillo'][index],
      nvrId: 'n1', nvrName: 'NVR acceso', buildingId: 'b1', buildingName: 'Edificio norte',
      status: entry.status, observation: entry.observation,
    })),
  };
  assert.deepEqual(saved.body, expected);
  assert.deepEqual(await call(`/api/reviews/${expected.id}`), { status: 200, body: expected });
  const history = { status: 200, body: { reviews: [{
    id: expected.id, reviewDate: expected.reviewDate, responsible: expected.responsible,
    createdAt: expected.createdAt, total: 2, failures: 1,
  }] } };
  assert.deepEqual(await call('/api/reviews'), history);
  assert.deepEqual(await call('/api/reviews', 'POST', {
    ...input, responsible: 'Otra persona',
    entries: input.entries.map(entry => ({ ...entry, status: 'ok', observation: '' })),
  }), { status: 409, body: { error: 'Ya existe una revisión para esta fecha.' } });
  assert.deepEqual(await call('/api/reviews'), history);
  assert.deepEqual(await call(`/api/reviews/${expected.id}`), { status: 200, body: expected });
  assert.deepEqual(await call('/api/inventory'), { status: 200, body: inventory });

  const renamed = structuredClone(inventory);
  renamed.buildings[0].name = 'Edificio renombrado';
  renamed.buildings[0].nvrs[0].name = 'NVR renombrado';
  renamed.buildings[0].nvrs[0].cameras[0].name = 'Entrada renombrada';
  renamed.buildings[0].nvrs[0].cameras[1].active = false;
  assert.deepEqual(await call('/api/inventory', 'PUT', renamed), { status: 200, body: renamed });
  assert.deepEqual(await call('/api/inventory'), { status: 200, body: renamed });
  assert.deepEqual(await call('/api/reviews'), history);
  assert.deepEqual(await call(`/api/reviews/${expected.id}`), { status: 200, body: expected });
});

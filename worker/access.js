const JWKS_TTL_MS = 5 * 60 * 1000;
const ROTATION_COOLDOWN_MS = 30 * 1000;
const NBF_LEEWAY_SEC = 5;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const utf8Encoder = new TextEncoder();

export class AccessAuthError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Validates and normalizes TEAM_DOMAIN to a bare HTTPS origin without path, query, or credentials. */
export function parseTeamDomain(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\/$/, '');
  if (!trimmed) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== 'https:'
    || parsed.pathname !== '/'
    || parsed.search
    || parsed.hash
    || parsed.username
    || parsed.password
    || !parsed.hostname
  ) {
    return null;
  }
  return parsed.origin;
}

function isLoopbackHttp(url) {
  return url.protocol === 'http:' && (
    url.hostname === 'localhost'
    || url.hostname === '127.0.0.1'
    || url.hostname === '[::1]'
    || url.hostname === '::1'
  );
}

function decodeBase64Url(segment) {
  if (typeof segment !== 'string' || segment.length === 0 || !BASE64URL.test(segment)) {
    throw new AccessAuthError(401, 'Sesión inválida o expirada. Inicia sesión con Cloudflare Access.');
  }
  if (segment.length % 4 === 1) {
    throw new AccessAuthError(401, 'Sesión inválida o expirada. Inicia sesión con Cloudflare Access.');
  }
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/')
    + '='.repeat((4 - (segment.length % 4)) % 4);
  let binary;
  try {
    binary = atob(padded);
  } catch {
    throw new AccessAuthError(401, 'Sesión inválida o expirada. Inicia sesión con Cloudflare Access.');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeJsonSegment(segment) {
  const bytes = decodeBase64Url(segment);
  let parsed;
  try {
    parsed = JSON.parse(utf8Decoder.decode(bytes));
  } catch {
    throw new AccessAuthError(401, 'Sesión inválida o expirada. Inicia sesión con Cloudflare Access.');
  }
  if (!isPlainObject(parsed)) {
    throw new AccessAuthError(401, 'Sesión inválida o expirada. Inicia sesión con Cloudflare Access.');
  }
  return parsed;
}

async function importJwksKeys(jwks) {
  const keys = new Map();
  if (!isPlainObject(jwks) || !Array.isArray(jwks.keys)) return keys;
  for (const jwk of jwks.keys) {
    if (!isPlainObject(jwk)) continue;
    if (jwk.kty !== 'RSA') continue;
    if (jwk.use && jwk.use !== 'sig') continue;
    if (jwk.alg && jwk.alg !== 'RS256') continue;
    if (typeof jwk.kid !== 'string' || !jwk.kid || jwk.kid.length > 128) continue;
    try {
      const cryptoKey = await crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify'],
      );
      keys.set(jwk.kid, cryptoKey);
    } catch {
      // Skip malformed key entries while preserving valid keys in the set.
    }
  }
  return keys;
}

/**
 * Creates a fail-closed Cloudflare Access JWT verifier backed by Web Crypto RS256 and
 * per-team JWKS caching with rate-limited key-rotation refresh.
 */
export function createAccessVerifier({ fetcher = (...args) => fetch(...args), now = () => Date.now() } = {}) {
  const cache = new Map();
  const inFlight = new Map();

  async function fetchJwks(teamOrigin) {
    if (inFlight.has(teamOrigin)) return inFlight.get(teamOrigin);
    const pending = (async () => {
      let response;
      try {
        response = await fetcher(`${teamOrigin}/cdn-cgi/access/certs`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
      } catch {
        throw new AccessAuthError(503, 'No se pudieron verificar las llaves de Cloudflare Access. Intenta nuevamente.');
      }
      if (!response.ok) {
        throw new AccessAuthError(503, 'No se pudieron verificar las llaves de Cloudflare Access. Intenta nuevamente.');
      }
      let data;
      try {
        data = await response.json();
      } catch {
        throw new AccessAuthError(503, 'No se pudieron verificar las llaves de Cloudflare Access. Intenta nuevamente.');
      }
      const keys = await importJwksKeys(data);
      if (keys.size === 0) {
        throw new AccessAuthError(503, 'No se pudieron verificar las llaves de Cloudflare Access. Intenta nuevamente.');
      }
      const fetchedAt = now();
      const entry = { keys, fetchedAt, expiresAt: fetchedAt + JWKS_TTL_MS };
      cache.set(teamOrigin, entry);
      return entry;
    })();
    inFlight.set(teamOrigin, pending);
    try {
      return await pending;
    } finally {
      inFlight.delete(teamOrigin);
    }
  }

  async function getVerificationKey(teamOrigin, kid) {
    const currentMs = now();
    let entry = cache.get(teamOrigin);
    if (!entry || currentMs >= entry.expiresAt) {
      entry = await fetchJwks(teamOrigin);
    }
    let key = entry.keys.get(kid);
    if (!key && currentMs - entry.fetchedAt >= ROTATION_COOLDOWN_MS) {
      entry = await fetchJwks(teamOrigin);
      key = entry.keys.get(kid);
    }
    return key || null;
  }

  async function authenticate(request, env = {}) {
    const requestUrl = new URL(request.url);
    const teamOrigin = parseTeamDomain(env?.TEAM_DOMAIN);
    const policyAud = typeof env?.POLICY_AUD === 'string' ? env.POLICY_AUD.trim() : '';

    if (!teamOrigin || !policyAud) {
      if (env?.ALLOW_UNAUTHENTICATED_LOCAL === 'true' && isLoopbackHttp(requestUrl)) {
        const localEmail = typeof env.LOCAL_DEV_USER_EMAIL === 'string' && env.LOCAL_DEV_USER_EMAIL.trim()
          ? env.LOCAL_DEV_USER_EMAIL.trim()
          : 'desarrollo@local';
        return {
          authenticated: true,
          mode: 'local-dev',
          email: localEmail,
          logoutUrl: null,
        };
      }
      throw new AccessAuthError(503, 'La autenticación con Cloudflare Access no está configurada en el servidor.');
    }

    const token = request.headers.get('cf-access-jwt-assertion')?.trim();
    if (!token) {
      throw new AccessAuthError(401, 'Sesión requerida. Inicia sesión con Cloudflare Access para continuar.');
    }

    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new AccessAuthError(401, 'Sesión inválida o expirada. Inicia sesión con Cloudflare Access.');
    }
    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    const header = decodeJsonSegment(encodedHeader);
    const payload = decodeJsonSegment(encodedPayload);
    const signature = decodeBase64Url(encodedSignature);

    if (header.alg !== 'RS256') {
      throw new AccessAuthError(401, 'Sesión inválida o expirada. Inicia sesión con Cloudflare Access.');
    }
    if (typeof header.kid !== 'string' || !header.kid || header.kid.length > 128) {
      throw new AccessAuthError(401, 'Sesión inválida o expirada. Inicia sesión con Cloudflare Access.');
    }

    const nowSec = Math.floor(now() / 1000);
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || nowSec >= payload.exp) {
      throw new AccessAuthError(401, 'Sesión inválida o expirada. Inicia sesión con Cloudflare Access.');
    }
    if (payload.nbf !== undefined) {
      if (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf) || nowSec < payload.nbf - NBF_LEEWAY_SEC) {
        throw new AccessAuthError(401, 'Sesión inválida o expirada. Inicia sesión con Cloudflare Access.');
      }
    }
    if (payload.iss !== teamOrigin) {
      throw new AccessAuthError(401, 'Sesión inválida o expirada. Inicia sesión con Cloudflare Access.');
    }

    const key = await getVerificationKey(teamOrigin, header.kid);
    if (!key) {
      throw new AccessAuthError(401, 'Sesión inválida o expirada. Inicia sesión con Cloudflare Access.');
    }

    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      signature,
      utf8Encoder.encode(`${encodedHeader}.${encodedPayload}`),
    );
    if (!valid) {
      throw new AccessAuthError(401, 'Sesión inválida o expirada. Inicia sesión con Cloudflare Access.');
    }

    const audMatch = typeof payload.aud === 'string'
      ? payload.aud === policyAud
      : Array.isArray(payload.aud) && payload.aud.includes(policyAud);
    if (!audMatch) {
      throw new AccessAuthError(403, 'Tu cuenta no tiene autorización para acceder a esta aplicación.');
    }

    const email = typeof payload.email === 'string' && payload.email.trim()
      ? payload.email.trim()
      : (typeof payload.common_name === 'string' && payload.common_name.trim()
        ? payload.common_name.trim()
        : (typeof payload.sub === 'string' ? payload.sub.trim() : ''));

    return {
      authenticated: true,
      mode: 'cloudflare-access',
      email,
      logoutUrl: '/cdn-cgi/access/logout',
    };
  }

  return { authenticate };
}

export const defaultAccessVerifier = createAccessVerifier();

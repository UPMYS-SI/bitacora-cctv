import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../src/api.mjs';

test('API sends the exact L4 paths and whole inventory tree, with no fabricated persistence', async () => {
  const calls = [];
  const api = createApi(async (url, options) => {
    calls.push([url, options]);
    return { ok: true, json: async () => ({ accepted: true }) };
  });
  const tree = { buildings: [] };
  assert.deepEqual(await api.inventory(), { accepted: true });
  await api.saveInventory(tree);
  await api.reviews();
  await api.review('id /1');
  const payload = { reviewDate: '2026-01-02', responsible: 'Ana', entries: [] };
  await api.saveReview(payload);
  assert.deepEqual(calls.map(([url, options]) => [url, options.method]), [
    ['/api/inventory', 'GET'], ['/api/inventory', 'PUT'], ['/api/reviews', 'GET'],
    ['/api/reviews/id%20%2F1', 'GET'], ['/api/reviews', 'POST'],
  ]);
  assert.equal(calls[1][1].body, JSON.stringify(tree));
  assert.equal(calls[4][1].body, JSON.stringify(payload));
  assert.equal(calls[1][1].headers['Content-Type'], 'application/json');
});

test('API authenticates with same-origin credentials and exposes the session identity endpoint', async () => {
  const identity = { authenticated: true, mode: 'local-dev', email: null, logoutUrl: null };
  const calls = [];
  const api = createApi(async (url, options) => {
    calls.push([url, options]);
    return { ok: true, json: async () => identity };
  });
  assert.deepEqual(await api.me(), identity);
  await api.inventory();
  await api.saveInventory({ buildings: [] });
  await api.reviews();
  await api.review('r1');
  await api.saveReview({});
  assert.deepEqual(calls.map(([url, options]) => [url, options.method]), [
    ['/api/auth/me', 'GET'], ['/api/inventory', 'GET'], ['/api/inventory', 'PUT'],
    ['/api/reviews', 'GET'], ['/api/reviews/r1', 'GET'], ['/api/reviews', 'POST'],
  ]);
  for (const [url, options] of calls) {
    assert.equal(options.credentials, 'same-origin', `${url} must send same-origin credentials`);
  }
});

test('session identity failures keep the exact server status and message', async () => {
  for (const status of [401, 403, 503]) {
    const api = createApi(async () => ({ ok: false, status, json: async () => ({ error: 'Acceso denegado' }) }));
    await assert.rejects(api.me(), error => error.status === status && error.message === 'Acceso denegado');
  }
});

test('409 and other server errors preserve status and exact server message', async () => {
  for (const status of [409, 400, 500]) {
    const api = createApi(async () => ({ ok: false, status, json: async () => ({ error: 'Ya existe' }) }));
    await assert.rejects(api.saveReview({}), error => error.status === status && error.message === 'Ya existe');
  }
});

test('network and non-JSON failures reject rather than showing saved success', async () => {
  const offline = createApi(async () => { throw new Error('Sin conexión'); });
  await assert.rejects(offline.inventory(), /Sin conexión/);
  const invalid = createApi(async () => ({ ok: false, status: 502, json: async () => { throw new Error('HTML'); } }));
  await assert.rejects(invalid.reviews(), /502/);
  const badSuccess = createApi(async () => ({ ok: true, json: async () => { throw new Error('HTML'); } }));
  await assert.rejects(badSuccess.inventory(), /Respuesta no válida/);
});

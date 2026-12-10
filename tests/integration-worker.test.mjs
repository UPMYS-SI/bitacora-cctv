import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

// No Wrangler configuration or persistence path: Miniflare owns disposable,
// isolated storage and never opens the application's .wrangler database.
test('Worker HTTP + D1: inventory, confirmation, immutable daily review and history', async t => {
  const runtime = new Miniflare(convertV4MiniflareOptions({
    port: 0,
    cf: false,
    modules: true,
    scriptPath: fileURLToPath(new URL('../worker/index.js', import.meta.url)),
    compatibilityDate: '2026-06-01',
    d1Databases: { DB: 'integration-only' },
    d1Persist: false,
  }));
  t.after(() => runtime.dispose());
  const db = await runtime.getD1Database('DB');
  const migration = await readFile(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8');
  await db.batch(migration.split(';').map(sql => sql.trim()).filter(Boolean).map(sql => db.prepare(sql)));

  async function call(path, method = 'GET', body) {
    // dispatchFetch sends HTTP through workerd, not a direct call to worker.fetch.
    const response = await runtime.dispatchFetch(`http://localhost${path}`, {
      method,
      ...(body === undefined ? {} : {
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      }),
    });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.match(response.headers.get('Content-Type'), /^application\/json/);
    return { status: response.status, body: await response.json() };
  }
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

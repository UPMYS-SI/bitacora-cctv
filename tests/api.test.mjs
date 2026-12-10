import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../worker/index.js';

const inventory = () => ({ buildings: [{ id: 'b1', name: 'Edificio A', nvrs: [
  { id: 'n1', name: 'NVR 1', cameras: [
    { id: 'c1', name: 'Entrada', active: true },
    { id: 'c2', name: 'Patio', active: true },
    { id: 'c3', name: 'Retirada', active: false },
  ] },
] }] });
const review = () => ({ reviewDate: '2026-06-01', responsible: 'Ana', entries: [
  { cameraId: 'c1', status: 'ok', observation: '' },
  { cameraId: 'c2', status: 'failure', observation: 'Sin señal' },
] });

// Small D1 protocol double: atomic conditional INSERT models the version race.
// Real SQLite/D1 execution remains an integration check for the parent.
class Database {
  tree = { buildings: [] };
  version = 0;
  reviews = [];
  writes = 0;
  beforeInsert = null;
  fail = false;
  prepare(sql) {
    const db = this;
    const text = sql.replace(/\s+/g, ' ').trim();
    return {
      args: [],
      bind(...args) { this.args = args; return this; },
      async first() {
        if (db.fail) throw new Error('private database details');
        if (text.includes('FROM inventory')) return { document: JSON.stringify(db.tree), version: db.version };
        if (text.includes('WHERE review_date =')) return db.reviews.find(r => r.review_date === this.args[0]) ?? null;
        if (text.includes('WHERE id =')) return db.reviews.find(r => r.id === this.args[0]) ?? null;
        throw new Error(`Unexpected first: ${text}`);
      },
      async all() {
        if (db.fail) throw new Error('private database details');
        assert.match(text, /FROM reviews/);
        return { results: [...db.reviews].sort((a, b) => b.review_date.localeCompare(a.review_date)) };
      },
      async run() {
        if (db.fail) throw new Error('private database details');
        if (text.startsWith('UPDATE inventory')) {
          db.tree = JSON.parse(this.args[0]);
          db.version++;
          db.writes++;
          return { meta: { changes: 1 } };
        }
        assert.match(text, /^INSERT INTO reviews/);
        assert.match(text, /SELECT .* FROM inventory WHERE id = 1 AND version = \?/);
        assert.match(text, /ON CONFLICT\(review_date\) DO NOTHING/);
        if (db.beforeInsert) { db.beforeInsert(); db.beforeInsert = null; }
        const [id, date, responsible, created, entries, total, failures, version] = this.args;
        if (version !== db.version || db.reviews.some(r => r.review_date === date)) return { meta: { changes: 0 } };
        db.reviews.push({ id, review_date: date, responsible, created_at: created, entries, total, failures });
        db.writes++;
        return { meta: { changes: 1 } };
      },
    };
  }
}

function setup() {
  const db = new Database();
  async function call(path, method = 'GET', body, headers = {}) {
    const response = await worker.fetch(new Request(`http://127.0.0.1${path}`, {
      method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    }), { DB: db, ALLOW_UNAUTHENTICATED_LOCAL: 'true' });
    return { status: response.status, body: await response.json() };
  }
  return { db, call };
}
async function initialized() {
  const ctx = setup();
  assert.deepEqual(await ctx.call('/api/inventory', 'PUT', inventory()), { status: 200, body: inventory() });
  return ctx;
}
async function rejectUnchanged(ctx, path, body, error, status = 400, method = 'POST') {
  const before = JSON.stringify({ tree: ctx.db.tree, version: ctx.db.version, reviews: ctx.db.reviews, writes: ctx.db.writes });
  assert.deepEqual(await ctx.call(path, method, body), { status, body: { error } });
  assert.equal(JSON.stringify({ tree: ctx.db.tree, version: ctx.db.version, reviews: ctx.db.reviews, writes: ctx.db.writes }), before);
}

test('empty inventory and history; PUT and GET share the complete inventory shape', async () => {
  const { call } = setup();
  assert.deepEqual(await call('/api/inventory'), { status: 200, body: { buildings: [] } });
  assert.deepEqual(await call('/api/reviews'), { status: 200, body: { reviews: [] } });
  assert.deepEqual(await call('/api/inventory', 'PUT', inventory()), { status: 200, body: inventory() });
  assert.deepEqual(await call('/api/inventory'), { status: 200, body: inventory() });
});

test('complete review captures immutable names, server timestamp, summary and history', async () => {
  const { call, db } = await initialized();
  const start = Date.now();
  const result = await call('/api/reviews', 'POST', review());
  assert.equal(result.status, 201);
  const saved = result.body;
  assert.equal(typeof saved.id, 'string');
  assert.equal(saved.reviewDate, '2026-06-01');
  assert.equal(saved.responsible, 'Ana');
  assert.ok(Date.parse(saved.createdAt) >= start && Date.parse(saved.createdAt) <= Date.now());
  assert.deepEqual(saved.entries, [
    { cameraId: 'c1', cameraName: 'Entrada', nvrId: 'n1', nvrName: 'NVR 1', buildingId: 'b1', buildingName: 'Edificio A', status: 'ok', observation: '' },
    { cameraId: 'c2', cameraName: 'Patio', nvrId: 'n1', nvrName: 'NVR 1', buildingId: 'b1', buildingName: 'Edificio A', status: 'failure', observation: 'Sin señal' },
  ]);
  const renamed = inventory();
  renamed.buildings[0].name = 'Otro edificio';
  renamed.buildings[0].nvrs[0].cameras = [];
  await call('/api/inventory', 'PUT', renamed);
  assert.deepEqual(await call(`/api/reviews/${saved.id}`), { status: 200, body: saved });
  assert.deepEqual(await call('/api/reviews'), { status: 200, body: { reviews: [
    { id: saved.id, reviewDate: saved.reviewDate, responsible: 'Ana', createdAt: saved.createdAt, total: 2, failures: 1 },
  ] } });
  assert.equal(db.reviews.length, 1);
});

test('one immutable review per calendar date, including simultaneous insert conflict', async () => {
  const ctx = await initialized();
  assert.equal((await ctx.call('/api/reviews', 'POST', review())).status, 201);
  await rejectUnchanged(ctx, '/api/reviews', review(), 'Ya existe una revisión para esta fecha.', 409);
  const fresh = await initialized();
  fresh.db.beforeInsert = () => fresh.db.reviews.push({ id: 'other', review_date: review().reviewDate });
  assert.deepEqual(await fresh.call('/api/reviews', 'POST', review()), {
    status: 409, body: { error: 'Ya existe una revisión para esta fecha.' },
  });
  assert.equal(fresh.db.writes, 1);
});

test('requires exactly every active camera, unique IDs and explicit valid status', async () => {
  const ctx = await initialized();
  for (const entries of [[], review().entries.slice(0, 1), [...review().entries, review().entries[0]],
    [...review().entries, { cameraId: 'c3', status: 'ok', observation: '' }],
    [...review().entries, { cameraId: 'unknown', status: 'ok', observation: '' }],
    [{ cameraId: 'c1', observation: '' }, review().entries[1]],
    [{ cameraId: 'c1', status: 'OK', observation: '' }, review().entries[1]],
  ]) {
    await rejectUnchanged(ctx, '/api/reviews', { ...review(), entries }, 'Debe confirmar exactamente todas las cámaras activas con estado válido.');
  }
  const empty = setup();
  await rejectUnchanged(empty, '/api/reviews', { ...review(), entries: [] }, 'No hay cámaras activas para revisar.');
});

test('inventory version prevents accepting stale camera completeness', async () => {
  const ctx = await initialized();
  ctx.db.beforeInsert = () => { ctx.db.version++; ctx.db.tree.buildings[0].nvrs[0].cameras.push({ id: 'new', name: 'Nueva', active: true }); };
  assert.deepEqual(await ctx.call('/api/reviews', 'POST', review()), {
    status: 409, body: { error: 'El inventario cambió. Recargue e intente nuevamente.' },
  });
  assert.equal(ctx.db.reviews.length, 0);
  assert.equal(ctx.db.writes, 1);
});

test('validates calendar dates, responsible and bounded observations without writes', async () => {
  const ctx = await initialized();
  for (const date of ['2026-02-29', '2026-04-31', '2026-13-01', '2026-00-01', '2026-01-00', '26-01-01', '0000-01-01', '2026-1-01', null]) {
    await rejectUnchanged(ctx, '/api/reviews', { ...review(), reviewDate: date }, 'Fecha inválida. Use YYYY-MM-DD.');
  }
  for (const responsible of ['', '   ', 'a'.repeat(121), 3]) {
    await rejectUnchanged(ctx, '/api/reviews', { ...review(), responsible }, 'Responsable inválido (1 a 120 caracteres).');
  }
  for (const observation of ['a'.repeat(501), 4, null]) {
    const body = review(); body.entries[0].observation = observation;
    await rejectUnchanged(ctx, '/api/reviews', body, 'Observación inválida (máximo 500 caracteres).');
  }
  const valid = review(); valid.reviewDate = '2024-02-29'; valid.responsible = 'a'.repeat(120);
  valid.entries[1].observation = 'a'.repeat(500);
  assert.equal((await ctx.call('/api/reviews', 'POST', valid)).status, 201);
  // Tuesday is allowed; weekdays are a UI reminder, not a server prohibition.
  valid.reviewDate = '2026-06-02';
  assert.equal((await ctx.call('/api/reviews', 'POST', valid)).status, 201);
});

test('inventory validation is atomic, bounded, and enforces global node ID uniqueness', async () => {
  const ctx = await initialized();
  const invalid = [null, {}, { buildings: {} }];
  for (const value of ['', ' ', 'x'.repeat(121), 5]) {
    const tree = inventory(); tree.buildings[0].name = value; invalid.push(tree);
  }
  for (const value of ['', 'bad id', 'x'.repeat(81), 4]) {
    const tree = inventory(); tree.buildings[0].nvrs[0].cameras[0].id = value; invalid.push(tree);
  }
  const duplicate = inventory(); duplicate.buildings[0].nvrs[0].cameras[0].id = 'b1'; invalid.push(duplicate);
  const active = inventory(); active.buildings[0].nvrs[0].cameras[0].active = 'true'; invalid.push(active);
  const nvrs = inventory(); nvrs.buildings[0].nvrs = null; invalid.push(nvrs);
  const cameras = inventory(); cameras.buildings[0].nvrs[0].cameras = null; invalid.push(cameras);
  invalid.push({ buildings: Array.from({ length: 101 }, (_, i) => ({ id: `b${i}`, name: 'B', nvrs: [] })) });
  const manyNvrs = inventory(); manyNvrs.buildings[0].nvrs = Array.from({ length: 101 }, (_, i) => ({ id: `n${i}`, name: 'N', cameras: [] })); invalid.push(manyNvrs);
  const tooMany = inventory(); tooMany.buildings[0].nvrs[0].cameras = Array.from({ length: 2001 }, (_, i) => ({ id: `c${i}`, name: 'C', active: true })); invalid.push(tooMany);
  for (const tree of invalid) await rejectUnchanged(ctx, '/api/inventory', tree, 'Inventario inválido.', 400, 'PUT');
  const boundary = inventory(); boundary.buildings[0].name = 'x'.repeat(120); boundary.buildings[0].id = 'x'.repeat(80);
  assert.equal((await ctx.call('/api/inventory', 'PUT', boundary)).status, 200);
});

test('inventory persists trimmed optional ip and location and omits blank or missing fields', async () => {
  const { call } = setup();
  const provided = inventory();
  provided.buildings[0].location = '  Piso 1 ';
  provided.buildings[0].nvrs[0].ip = ' 10.0.0.5 ';
  provided.buildings[0].nvrs[0].location = ' Sala de servidores ';
  provided.buildings[0].nvrs[0].cameras[0].ip = '192.168.1.10';
  provided.buildings[0].nvrs[0].cameras[0].location = ' Hall de entrada ';
  const expected = inventory();
  expected.buildings[0].location = 'Piso 1';
  expected.buildings[0].nvrs[0].ip = '10.0.0.5';
  expected.buildings[0].nvrs[0].location = 'Sala de servidores';
  expected.buildings[0].nvrs[0].cameras[0].ip = '192.168.1.10';
  expected.buildings[0].nvrs[0].cameras[0].location = 'Hall de entrada';
  assert.deepEqual(await call('/api/inventory', 'PUT', provided), { status: 200, body: expected });
  assert.deepEqual(await call('/api/inventory'), { status: 200, body: expected });

  const blanks = inventory();
  blanks.buildings[0].location = '   ';
  blanks.buildings[0].nvrs[0].ip = '';
  blanks.buildings[0].nvrs[0].location = null;
  blanks.buildings[0].nvrs[0].cameras[1].ip = '  ';
  blanks.buildings[0].nvrs[0].cameras[1].location = undefined;
  assert.deepEqual(await call('/api/inventory', 'PUT', blanks), { status: 200, body: inventory() });
  const stored = await call('/api/inventory');
  assert.equal(JSON.stringify(stored.body), JSON.stringify(inventory()));

  const boundaries = inventory();
  boundaries.buildings[0].location = 'x'.repeat(120);
  boundaries.buildings[0].nvrs[0].ip = 'x'.repeat(64);
  boundaries.buildings[0].nvrs[0].location = 'x'.repeat(120);
  boundaries.buildings[0].nvrs[0].cameras[0].ip = 'x'.repeat(64);
  boundaries.buildings[0].nvrs[0].cameras[0].location = 'x'.repeat(120);
  assert.equal((await call('/api/inventory', 'PUT', boundaries)).status, 200);
});

test('invalid ip and location values reject the whole inventory without writes', async () => {
  const ctx = await initialized();
  const cases = [
    ['buildings[0].location', tree => { tree.buildings[0].location = 'x'.repeat(121); }],
    ['buildings[0].location', tree => { tree.buildings[0].location = 5; }],
    ['buildings[0].location', tree => { tree.buildings[0].location = ['Piso 1']; }],
    ['nvrs[0].ip', tree => { tree.buildings[0].nvrs[0].ip = 'x'.repeat(65); }],
    ['nvrs[0].ip', tree => { tree.buildings[0].nvrs[0].ip = 42; }],
    ['nvrs[0].location', tree => { tree.buildings[0].nvrs[0].location = 'x'.repeat(121); }],
    ['nvrs[0].location', tree => { tree.buildings[0].nvrs[0].location = { name: 'Sala' }; }],
    ['cameras[0].ip', tree => { tree.buildings[0].nvrs[0].cameras[0].ip = 'x'.repeat(65); }],
    ['cameras[0].ip', tree => { tree.buildings[0].nvrs[0].cameras[0].ip = true; }],
    ['cameras[0].location', tree => { tree.buildings[0].nvrs[0].cameras[0].location = 'x'.repeat(121); }],
    ['cameras[0].location', tree => { tree.buildings[0].nvrs[0].cameras[0].location = 0; }],
  ];
  for (const [label, mutate] of cases) {
    const tree = inventory();
    mutate(tree);
    try {
      await rejectUnchanged(ctx, '/api/inventory', tree, 'Inventario inválido.', 400, 'PUT');
    } catch (error) {
      error.message = `${label}: ${error.message}`;
      throw error;
    }
  }
  assert.deepEqual(await ctx.call('/api/inventory'), { status: 200, body: inventory() });
});

test('review snapshots preserve camera ip and location only when set', async () => {
  const ctx = setup();
  const tree = inventory();
  tree.buildings[0].nvrs[0].cameras[0].ip = ' 192.168.1.10 ';
  tree.buildings[0].nvrs[0].cameras[0].location = ' Hall de entrada ';
  assert.equal((await ctx.call('/api/inventory', 'PUT', tree)).status, 200);
  const result = await ctx.call('/api/reviews', 'POST', review());
  assert.equal(result.status, 201);
  assert.deepEqual(result.body.entries, [
    { cameraId: 'c1', cameraName: 'Entrada', cameraIp: '192.168.1.10', cameraLocation: 'Hall de entrada',
      nvrId: 'n1', nvrName: 'NVR 1', buildingId: 'b1', buildingName: 'Edificio A', status: 'ok', observation: '' },
    { cameraId: 'c2', cameraName: 'Patio', nvrId: 'n1', nvrName: 'NVR 1', buildingId: 'b1', buildingName: 'Edificio A',
      status: 'failure', observation: 'Sin señal' },
  ]);
  assert.equal('cameraIp' in result.body.entries[1], false);
  assert.equal('cameraLocation' in result.body.entries[1], false);
  assert.deepEqual(await ctx.call(`/api/reviews/${result.body.id}`), { status: 200, body: result.body });

  const plain = await initialized();
  const plainReview = (await plain.call('/api/reviews', 'POST', review())).body;
  assert.equal(plainReview.entries.every(entry => !('cameraIp' in entry) && !('cameraLocation' in entry)), true);
});

test('malformed and oversized JSON, unsupported methods, unknown records and safe server errors', async () => {
  const ctx = await initialized();
  await rejectUnchanged(ctx, '/api/reviews', '{', 'JSON inválido.');
  await rejectUnchanged(ctx, '/api/reviews', 'x'.repeat(262145), 'Solicitud demasiado grande.', 413);
  assert.deepEqual(await ctx.call('/api/reviews', 'POST', '{}', { 'Content-Type': 'text/plain' }), { status: 415, body: { error: 'Use Content-Type application/json.' } });
  assert.deepEqual(await ctx.call('/api/reviews/missing'), { status: 404, body: { error: 'Revisión no encontrada.' } });
  assert.deepEqual(await ctx.call('/api/reviews/id', 'PUT', review()), { status: 405, body: { error: 'Método no permitido.' } });
  assert.deepEqual(await ctx.call('/api/unknown'), { status: 404, body: { error: 'Ruta no encontrada.' } });
  ctx.db.fail = true;
  assert.deepEqual(await ctx.call('/api/inventory'), { status: 500, body: { error: 'No se pudo completar la solicitud.' } });
});

test('migration is additive, seeds empty inventory and makes dates unique', async () => {
  const sql = await readFile(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(sql, /\b(DROP|DELETE|TRUNCATE)\b/i);
  assert.match(sql, /review_date TEXT NOT NULL UNIQUE/);
  assert.match(sql, /version INTEGER NOT NULL/);
  assert.match(sql, /INSERT OR IGNORE INTO inventory/);
  assert.match(sql, /\{"buildings":\[\]\}/);
});

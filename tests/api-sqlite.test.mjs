import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import worker from '../worker/index.js';

test('real SQLite: additive migration, API persistence, unique date and atomic inventory version guard', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    const migration = await readFile(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8');
    sqlite.exec(migration);
    let changeInventoryBeforeInsert = false;
    const db = {
      prepare(sql) {
        let args = [];
        return {
          bind(...values) { args = values; return this; },
          async first() { return sqlite.prepare(sql).get(...args) ?? null; },
          async all() { return { results: sqlite.prepare(sql).all(...args) }; },
          async run() {
            if (changeInventoryBeforeInsert && sql.includes('INSERT INTO reviews')) {
              sqlite.exec('UPDATE inventory SET version = version + 1 WHERE id = 1');
              changeInventoryBeforeInsert = false;
            }
            return { meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } };
          },
        };
      },
    };
    async function call(path, method = 'GET', body) {
      const response = await worker.fetch(new Request(`http://127.0.0.1${path}`, {
        method,
        ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
      }), { DB: db, ALLOW_UNAUTHENTICATED_LOCAL: 'true' });
      return { status: response.status, body: await response.json() };
    }
    const tree = { buildings: [{ id: 'b', name: 'B', nvrs: [{ id: 'n', name: 'N', cameras: [
      { id: 'c', name: 'C', active: true },
    ] }] }] };
    assert.deepEqual(await call('/api/inventory', 'PUT', tree), { status: 200, body: tree });
    sqlite.exec(migration);
    assert.deepEqual(await call('/api/inventory'), { status: 200, body: tree });
    const input = { reviewDate: '2026-06-01', responsible: 'Ana', entries: [{ cameraId: 'c', status: 'ok', observation: '' }] };
    const saved = await call('/api/reviews', 'POST', input);
    assert.equal(saved.status, 201);
    assert.deepEqual(await call(`/api/reviews/${saved.body.id}`), { status: 200, body: saved.body });
    assert.throws(() => sqlite.prepare(`
      INSERT INTO reviews (id, review_date, responsible, created_at, entries, total, failures)
      VALUES ('other', '2026-06-01', 'Ana', 'now', '[]', 1, 0)
    `).run(), /UNIQUE constraint failed: reviews.review_date/);
    changeInventoryBeforeInsert = true;
    assert.deepEqual(await call('/api/reviews', 'POST', { ...input, reviewDate: '2026-06-02' }), {
      status: 409, body: { error: 'El inventario cambió. Recargue e intente nuevamente.' },
    });
    const history = await call('/api/reviews');
    assert.deepEqual(history, { status: 200, body: { reviews: [{
      id: saved.body.id, reviewDate: '2026-06-01', responsible: 'Ana',
      createdAt: saved.body.createdAt, total: 1, failures: 0,
    }] } });
    assert.equal((await call('/api/reviews', 'POST', { ...input, reviewDate: '2026-06-02' })).status, 201);
    assert.deepEqual((await call('/api/reviews')).body.reviews.map(r => r.reviewDate), ['2026-06-02', '2026-06-01']);
  } finally {
    sqlite.close();
  }
});

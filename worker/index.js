import { AccessAuthError, defaultAccessVerifier } from './access.js';

const MAX_BYTES = 262144;
const ID = /^[A-Za-z0-9_-]{1,80}$/;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const reject = (status, message) => { throw new HttpError(status, message); };
const json = (value, status = 200) => Response.json(value, {
  status, headers: { 'Cache-Control': 'no-store', Vary: 'Cf-Access-Jwt-Assertion' },
});
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

async function readBody(request) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    reject(415, 'Use Content-Type application/json.');
  }
  if (Number(request.headers.get('content-length')) > MAX_BYTES) reject(413, 'Solicitud demasiado grande.');
  const reader = request.body?.getReader();
  if (!reader) reject(400, 'JSON inválido.');
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        reject(413, 'Solicitud demasiado grande.');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    reject(400, 'JSON inválido.');
  } finally {
    reader.releaseLock();
  }
}

function validateInventory(value) {
  const invalid = () => reject(400, 'Inventario inválido.');
  if (!object(value) || !Array.isArray(value.buildings) || value.buildings.length > 100) invalid();
  const ids = new Set();
  let nodes = 0;
  let cameras = 0;
  function optionalText(value, max) {
    if (value === undefined || value === null || value === '') return undefined;
    if (typeof value !== 'string' || value.length > max) invalid();
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  function optionalFields(value) {
    const ip = optionalText(value.ip, 64);
    const location = optionalText(value.location, 120);
    return {
      ...(ip === undefined ? {} : { ip }),
      ...(location === undefined ? {} : { location }),
    };
  }
  function node(value) {
    if (!object(value) || typeof value.id !== 'string' || !ID.test(value.id) ||
        ids.has(value.id) || !text(value.name, 120) || ++nodes > 3000) invalid();
    ids.add(value.id);
    return { id: value.id, name: value.name.trim() };
  }
  return { buildings: value.buildings.map(building => {
    const result = node(building);
    if (!Array.isArray(building.nvrs) || building.nvrs.length > 100) invalid();
    return { ...result, ...optionalFields({ location: building.location }), nvrs: building.nvrs.map(nvr => {
      const result = node(nvr);
      if (!Array.isArray(nvr.cameras) || nvr.cameras.length > 2000) invalid();
      return { ...result, ...optionalFields(nvr), cameras: nvr.cameras.map(camera => {
        const result = node(camera);
        if (typeof camera.active !== 'boolean' || ++cameras > 2000) invalid();
        return { ...result, ...optionalFields(camera), active: camera.active };
      }) };
    }) };
  }) };
}

function validDate(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

async function inventoryRow(db) {
  return db.prepare('SELECT document, version FROM inventory WHERE id = 1').first();
}
function fullReview(row) {
  return {
    id: row.id, reviewDate: row.review_date, responsible: row.responsible,
    createdAt: row.created_at, entries: JSON.parse(row.entries),
  };
}
function summary(row) {
  return {
    id: row.id, reviewDate: row.review_date, responsible: row.responsible,
    createdAt: row.created_at, total: row.total, failures: row.failures,
  };
}
async function byDate(db, date) {
  return db.prepare('SELECT id FROM reviews WHERE review_date = ?').bind(date).first();
}
const duplicate = () => reject(409, 'Ya existe una revisión para esta fecha.');

async function createReview(db, body) {
  if (!object(body) || !validDate(body.reviewDate)) reject(400, 'Fecha inválida. Use YYYY-MM-DD.');
  if (!text(body.responsible, 120)) reject(400, 'Responsable inválido (1 a 120 caracteres).');
  if (await byDate(db, body.reviewDate)) duplicate();
  const row = await inventoryRow(db);
  const inventory = JSON.parse(row.document);
  const active = new Map();
  for (const building of inventory.buildings) {
    for (const nvr of building.nvrs) {
      for (const camera of nvr.cameras) {
        if (camera.active) active.set(camera.id, {
          cameraId: camera.id, cameraName: camera.name,
          ...(camera.ip ? { cameraIp: camera.ip } : {}),
          ...(camera.location ? { cameraLocation: camera.location } : {}),
          nvrId: nvr.id, nvrName: nvr.name,
          buildingId: building.id, buildingName: building.name,
        });
      }
    }
  }
  if (active.size === 0) reject(400, 'No hay cámaras activas para revisar.');
  const incomplete = () => reject(400, 'Debe confirmar exactamente todas las cámaras activas con estado válido.');
  if (!Array.isArray(body.entries) || body.entries.length !== active.size) incomplete();
  const entries = [];
  const seen = new Set();
  for (const entry of body.entries) {
    if (!object(entry) || typeof entry.cameraId !== 'string' || !active.has(entry.cameraId) ||
        seen.has(entry.cameraId) || !['ok', 'failure'].includes(entry.status)) incomplete();
    if (typeof entry.observation !== 'string' || entry.observation.length > 500) {
      reject(400, 'Observación inválida (máximo 500 caracteres).');
    }
    seen.add(entry.cameraId);
    entries.push({ ...active.get(entry.cameraId), status: entry.status, observation: entry.observation.trim() });
  }
  const review = {
    id: crypto.randomUUID(), reviewDate: body.reviewDate,
    responsible: body.responsible.trim(), createdAt: new Date().toISOString(), entries,
  };
  // The check and insertion are one statement: an inventory replacement between
  // reading the tree and writing the snapshot must never admit stale completeness.
  const result = await db.prepare(`
    INSERT INTO reviews (id, review_date, responsible, created_at, entries, total, failures)
    SELECT ?, ?, ?, ?, ?, ?, ? FROM inventory WHERE id = 1 AND version = ?
    ON CONFLICT(review_date) DO NOTHING
  `).bind(review.id, review.reviewDate, review.responsible, review.createdAt,
    JSON.stringify(entries), entries.length, entries.filter(e => e.status === 'failure').length,
    row.version).run();
  if (result.meta.changes === 0) {
    if (await byDate(db, review.reviewDate)) duplicate();
    reject(409, 'El inventario cambió. Recargue e intente nuevamente.');
  }
  return json(review, 201);
}

export default {
  async fetch(request, env) {
    try {
      const { pathname } = new URL(request.url);
      const identity = await defaultAccessVerifier.authenticate(request, env);
      if (pathname === '/api/auth/me') {
        if (request.method === 'GET') return json(identity);
        reject(405, 'Método no permitido.');
      }
      const db = env.DB;
      if (pathname === '/api/inventory') {
        if (request.method === 'GET') {
          const row = await inventoryRow(db);
          return json(JSON.parse(row.document));
        }
        if (request.method === 'PUT') {
          const inventory = validateInventory(await readBody(request));
          await db.prepare('UPDATE inventory SET document = ?, version = version + 1 WHERE id = 1')
            .bind(JSON.stringify(inventory)).run();
          return json(inventory);
        }
        reject(405, 'Método no permitido.');
      }
      if (pathname === '/api/reviews') {
        if (request.method === 'GET') {
          const rows = await db.prepare('SELECT id, review_date, responsible, created_at, total, failures FROM reviews ORDER BY review_date DESC').all();
          return json({ reviews: rows.results.map(summary) });
        }
        if (request.method === 'POST') return await createReview(db, await readBody(request));
        reject(405, 'Método no permitido.');
      }
      if (/^\/api\/reviews\/[^/]+$/.test(pathname)) {
        if (request.method !== 'GET') reject(405, 'Método no permitido.');
        const id = pathname.slice('/api/reviews/'.length);
        if (!ID.test(id)) reject(404, 'Revisión no encontrada.');
        const row = await db.prepare('SELECT * FROM reviews WHERE id = ?').bind(id).first();
        if (!row) reject(404, 'Revisión no encontrada.');
        return json(fullReview(row));
      }
      reject(404, 'Ruta no encontrada.');
    } catch (error) {
      const known = error instanceof HttpError || error instanceof AccessAuthError;
      return json({ error: known ? error.message : 'No se pudo completar la solicitud.' },
        known ? error.status : 500);
    }
  },
};

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QUICK_FAILURE_REASONS, toggleFailureReason, hasFailureReason,
  extractRecurrentFailures, buildMonthCalendar,
  filterCaptureEntries, filterReviews, availableReviewMonths,
  reviewsToCsv, reportToCsv,
  markNvrStatus, draftStorageKey, saveDraftState, loadSavedDraft, clearSavedDraft,
  validationSummaryMessage,
} from '../src/control.mjs';

test('quick failure reasons are the six neutral Spanish labels', () => {
  assert.deepEqual(QUICK_FAILURE_REASONS,
    ['Sin señal', 'Imagen borrosa', 'Sin grabación', 'Desconectada', 'Obstruida', 'Sin visión nocturna']);
  assert.ok(QUICK_FAILURE_REASONS.every(reason => typeof reason === 'string' && reason.length > 0));
});

test('quick failure toggle appends, preserves custom text and removes case-insensitive exact matches', () => {
  assert.equal(toggleFailureReason('', 'Sin señal'), 'Sin señal');
  assert.equal(toggleFailureReason(null, 'Sin señal'), 'Sin señal');
  assert.equal(toggleFailureReason('Revisar mañana', ' Sin señal '), 'Revisar mañana · Sin señal');
  assert.equal(toggleFailureReason(' Sin señal ', 'Sin señal'), '');
  assert.equal(toggleFailureReason('Revisar  ·  mañana', 'Obstruida'), 'Revisar · mañana · Obstruida');
  assert.equal(toggleFailureReason('Sin señal · sin SEÑAL', 'Imagen borrosa'), 'Sin señal · Imagen borrosa');
  assert.equal(toggleFailureReason('Revisar · SIN SEÑAL', 'Sin señal'), 'Revisar');
  assert.equal(toggleFailureReason('Sin señal · Obstruida', 'Sin señal'), 'Obstruida');
  assert.equal(toggleFailureReason(toggleFailureReason('Revisar', 'Desconectada'), 'Desconectada'), 'Revisar');
  assert.equal(toggleFailureReason('   ', '   '), '');
});

test('quick failure toggle never exceeds the observation length limit', () => {
  const custom = 'x'.repeat(10);
  assert.equal(toggleFailureReason(custom, 'Sin señal', 18), custom);
  assert.equal(toggleFailureReason(custom, 'Sin señal', 22), `${custom} · Sin señal`);
  assert.equal(toggleFailureReason(custom, 'Sin señal', 21), custom);
  const long = `${'y'.repeat(30)} · Sin señal`;
  assert.equal(toggleFailureReason(long, 'Sin señal', 20), 'y'.repeat(30));
  assert.equal(toggleFailureReason('', 'Sin señal').length, 9);
});

test('hasFailureReason matches whole segments case-insensitively without substring leakage', () => {
  assert.equal(hasFailureReason('Revisar · sin SEÑAL', 'Sin señal'), true);
  assert.equal(hasFailureReason('Revisar · sin señal débil', 'Sin señal'), false);
  assert.equal(hasFailureReason('', 'Sin señal'), false);
  assert.equal(hasFailureReason('Sin señal', ''), false);
  assert.equal(hasFailureReason(undefined, 'Obstruida'), false);
});

test('recurrent failures index the latest review failures by camera id', () => {
  assert.deepEqual(extractRecurrentFailures(null), {});
  assert.deepEqual(extractRecurrentFailures(undefined), {});
  assert.deepEqual(extractRecurrentFailures({ reviewDate: '2026-01-05', entries: [] }), {});
  const latest = { id: 'r9', reviewDate: '2026-01-05', entries: [
    { cameraId: 'a', status: 'failure', observation: 'Sin señal · Obstruida' },
    { cameraId: 'b', status: 'ok', observation: '' },
    { cameraId: 'c', status: 'failure', observation: '' },
  ] };
  assert.deepEqual(extractRecurrentFailures(latest), {
    a: { reviewDate: '2026-01-05', observation: 'Sin señal · Obstruida' },
    c: { reviewDate: '2026-01-05', observation: '' },
  });
});

const januaryReviews = [
  { id: 'r05', reviewDate: '2026-01-05', responsible: 'Ana', total: 4, failures: 0 },
  { id: 'r06', reviewDate: '2026-01-06', responsible: 'Ana', total: 4, failures: 1 },
  { id: 'r07', reviewDate: '2026-01-07', responsible: 'Ana', total: 4, failures: 2 },
  { id: 'r10', reviewDate: '2026-01-10', responsible: 'Ana', total: 4, failures: 0 },
  { id: 'r99', reviewDate: '2025-12-31', responsible: 'Ana', total: 4, failures: 3 },
];

test('month calendar builds Monday-first weeks with a Spanish label and blank padding', () => {
  const calendar = buildMonthCalendar(2026, 1, januaryReviews, '2026-01-15');
  assert.equal(calendar.year, 2026);
  assert.equal(calendar.month, 1);
  assert.match(calendar.label, /^Enero\b.*\b2026$/);
  assert.equal(calendar.weeks.length, 5);
  assert.ok(calendar.weeks.every(week => week.length === 7));
  assert.deepEqual(calendar.weeks[0].slice(0, 3), [null, null, null]);
  assert.equal(calendar.weeks[0][3].date, '2026-01-01');
  assert.equal(calendar.weeks[4][6], null);
  const days = calendar.weeks.flat().filter(Boolean);
  assert.equal(days.length, 31);
  assert.deepEqual(days.map(cell => cell.day), Array.from({ length: 31 }, (_, index) => index + 1));
  assert.equal(buildMonthCalendar(2026, 6, [], '2026-06-30').weeks[0][0].day, 1);
});

test('month calendar marks scheduled Mon-Wed-Fri days and every review state', () => {
  const calendar = buildMonthCalendar(2026, 1, januaryReviews, '2026-01-15');
  const byDay = new Map(calendar.weeks.flat().filter(Boolean).map(cell => [cell.day, cell]));
  assert.deepEqual([1, 2, 5, 6, 7].map(day => byDay.get(day).scheduled), [false, true, true, false, true]);
  assert.equal(byDay.get(2).state, 'missed');
  assert.equal(byDay.get(5).state, 'validated-ok');
  assert.equal(byDay.get(6).state, 'validated-failure');
  assert.equal(byDay.get(7).state, 'validated-failure');
  assert.equal(byDay.get(10).state, 'validated-ok');
  assert.equal(byDay.get(15).state, 'today-pending');
  assert.equal(byDay.get(16).state, 'scheduled-future');
  assert.equal(byDay.get(13).state, 'other');
  assert.equal(byDay.get(20).state, 'other');
  assert.equal(byDay.get(9).state, 'missed');
  assert.equal(byDay.get(12).state, 'missed');
  assert.equal(byDay.get(14).state, 'missed');
  assert.equal(byDay.get(16).review, null);
  assert.equal(byDay.get(5).review.id, 'r05');
  assert.equal(byDay.get(6).review.id, 'r06');
  assert.equal(byDay.get(99), undefined);
});

test('month calendar summary counts only this month and never leaks other months', () => {
  const calendar = buildMonthCalendar(2026, 1, januaryReviews, '2026-01-15');
  assert.deepEqual(calendar.summary, {
    scheduledElapsed: 6, completedScheduled: 2, missedScheduled: 4,
    exceptionalCompleted: 2, validatedTotal: 4, totalIncidents: 3,
  });
  const todayValidated = buildMonthCalendar(2026, 1, [januaryReviews[0]], '2026-01-05');
  assert.equal(todayValidated.weeks.flat().filter(Boolean).find(cell => cell.day === 5).state, 'validated-ok');
  assert.deepEqual(todayValidated.summary, {
    scheduledElapsed: 2, completedScheduled: 1, missedScheduled: 1,
    exceptionalCompleted: 0, validatedTotal: 1, totalIncidents: 0,
  });
  const empty = buildMonthCalendar(2026, 2, [], '2026-01-15');
  assert.deepEqual(empty.summary, {
    scheduledElapsed: 0, completedScheduled: 0, missedScheduled: 0,
    exceptionalCompleted: 0, validatedTotal: 0, totalIncidents: 0,
  });
  assert.match(empty.label, /^Febrero\b.*\b2026$/);
});

const captureEntries = [
  { cameraId: 'a', cameraName: 'Puerta Principal', nvrName: 'NVR Recepción', buildingName: 'Edificio Central', status: 'ok' },
  { cameraId: 'b', cameraName: 'Estacionamiento', nvrName: 'NVR Exterior', buildingName: 'Edificio Norte', status: 'failure' },
  { cameraId: 'c', cameraName: 'Bodega', nvrName: 'NVR Depósito', buildingName: 'Edificio Sur', status: 'failure' },
];

test('capture filtering combines status filter with accent-insensitive search over camera, NVR and building', () => {
  const ids = (entries, options) => filterCaptureEntries(entries, options).map(entry => entry.cameraId);
  assert.deepEqual(ids(captureEntries, {}), ['a', 'b', 'c']);
  assert.deepEqual(ids(captureEntries, { filter: 'all', query: '   ' }), ['a', 'b', 'c']);
  assert.deepEqual(ids(captureEntries, { filter: 'failures' }), ['b', 'c']);
  assert.deepEqual(ids(captureEntries, { query: 'recepcion' }), ['a']);
  assert.deepEqual(ids(captureEntries, { query: 'DEPOSITO' }), ['c']);
  assert.deepEqual(ids(captureEntries, { query: ' central ' }), ['a']);
  assert.deepEqual(ids(captureEntries, { query: 'bodega' }), ['c']);
  assert.deepEqual(ids(captureEntries, { filter: 'failures', query: 'norte' }), ['b']);
  assert.deepEqual(ids(captureEntries, { filter: 'failures', query: 'central' }), []);
  assert.deepEqual(ids(captureEntries, { query: 'zzz' }), []);
  assert.deepEqual(ids([], {}), []);
  assert.equal(captureEntries.length, 3);
});

test('capture filtering matches entries by camera ip and location', () => {
  const entries = [
    { cameraId: 'a', cameraName: 'Puerta Principal', nvrName: 'NVR Recepción', buildingName: 'Edificio Central',
      cameraIp: '192.168.1.10', cameraLocation: 'Hall de entrada', status: 'ok' },
    { cameraId: 'b', cameraName: 'Estacionamiento', nvrName: 'NVR Exterior', buildingName: 'Edificio Norte',
      cameraIp: '10.0.0.24', cameraLocation: 'Portón sur', status: 'failure' },
    { cameraId: 'c', cameraName: 'Bodega', nvrName: 'NVR Depósito', buildingName: 'Edificio Sur', status: 'failure' },
  ];
  const ids = (list, options) => filterCaptureEntries(list, options).map(entry => entry.cameraId);
  assert.deepEqual(ids(entries, { query: '192.168.1.10' }), ['a']);
  assert.deepEqual(ids(entries, { query: '10.0.0' }), ['b']);
  assert.deepEqual(ids(entries, { query: 'hall de ENTRADA' }), ['a']);
  assert.deepEqual(ids(entries, { query: 'porton' }), ['b']);
  assert.deepEqual(ids(entries, { filter: 'failures', query: 'portón sur' }), ['b']);
  assert.deepEqual(ids(entries, { filter: 'failures', query: 'hall' }), []);
  assert.deepEqual(ids(entries, { query: 'zzz' }), []);
  assert.deepEqual(ids([], { query: '192.168.1.10' }), []);
});

const reviewSummaries = [
  { id: 'r1', reviewDate: '2026-01-05', responsible: 'Ana Núñez', total: 4, failures: 0 },
  { id: 'r2', reviewDate: '2026-01-07', responsible: 'Luis Pérez', total: 3, failures: 2 },
  { id: 'r3', reviewDate: '2026-02-02', responsible: 'Ana Núñez', total: 2, failures: 1 },
];

test('review filtering combines month, only-failures and accent-insensitive responsible search', () => {
  const ids = options => filterReviews(reviewSummaries, options).map(review => review.id);
  assert.deepEqual(ids({}), ['r1', 'r2', 'r3']);
  assert.deepEqual(ids({ month: '2026-01' }), ['r1', 'r2']);
  assert.deepEqual(ids({ month: '' }), ['r1', 'r2', 'r3']);
  assert.deepEqual(ids({ onlyFailures: true }), ['r2', 'r3']);
  assert.deepEqual(ids({ query: 'nunez' }), ['r1', 'r3']);
  assert.deepEqual(ids({ query: 'PEREZ' }), ['r2']);
  assert.deepEqual(ids({ query: '2026-02' }), ['r3']);
  assert.deepEqual(ids({ month: '2026-01', onlyFailures: true, query: 'perez' }), ['r2']);
  assert.deepEqual(ids({ query: 'nunez', onlyFailures: true }), ['r3']);
  assert.deepEqual(ids({ query: 'zzz' }), []);
});

test('available review months are unique and sorted newest first', () => {
  assert.deepEqual(availableReviewMonths(reviewSummaries), ['2026-02', '2026-01']);
  assert.deepEqual(availableReviewMonths([...reviewSummaries, { id: 'r4', reviewDate: '2026-01-30', failures: 0 }]),
    ['2026-02', '2026-01']);
  assert.deepEqual(availableReviewMonths([]), []);
  assert.deepEqual(availableReviewMonths([{ id: 'x', reviewDate: '2025-12-31', failures: 0 }, { id: 'y', reviewDate: '2026-02-02', failures: 0 }]),
    ['2026-02', '2025-12']);
});

test('reviews CSV is BOM-prefixed RFC-4180 with Spanish headers and computed OK counts', () => {
  const csv = reviewsToCsv([
    { id: 'r1', reviewDate: '2026-01-05', responsible: 'Ana', total: 4, failures: 1 },
    { id: 'r2', reviewDate: '2026-01-07', responsible: 'Luis, "Peña"', total: 2, failures: 0 },
    { id: 'r3', reviewDate: '2026-01-09', responsible: '=SUM(A1)', total: 2, failures: 2 },
    { id: 'r4', reviewDate: '2026-01-12', responsible: 'Sofía\nRuiz', total: 1, failures: 0 },
  ]);
  assert.equal(csv.at(0), '\uFEFF');
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines[0], 'Fecha,Responsable,Registro,Cámaras,OK,Fallas');
  assert.equal(lines[1], '2026-01-05,Ana,r1,4,3,1');
  assert.equal(lines[2], '2026-01-07,"Luis, ""Peña""",r2,2,2,0');
  assert.equal(lines[3], "2026-01-09,'=SUM(A1),r3,2,0,2");
  assert.equal(lines[4], '2026-01-12,"Sofía\nRuiz",r4,1,1,0');
  assert.equal(lines[5], '');
  assert.equal(reviewsToCsv([]), '\uFEFFFecha,Responsable,Registro,Cámaras,OK,Fallas\r\n');
});

test('report CSV exports one row per camera with safe cells', () => {
  const csv = reportToCsv({
    id: 'r1', reviewDate: '2026-01-05', responsible: 'Ana Núñez', createdAt: '2026-01-05T12:00:00.000Z',
    entries: [
      { cameraId: 'a', cameraName: 'Acceso', buildingName: 'Central', nvrName: 'NVR 1', status: 'ok', observation: '' },
      { cameraId: 'b', cameraName: 'Patio, norte', buildingName: 'Central', nvrName: 'NVR 1', status: 'failure', observation: 'Sin señal · "Obstruida"' },
      { cameraId: 'c', cameraName: 'Bodega', buildingName: 'Sur', nvrName: 'NVR 2', status: 'failure', observation: '-2 sin imagen' },
      { cameraId: 'd', cameraName: 'Rampa', buildingName: 'Sur', nvrName: 'NVR 2', status: 'failure', observation: '@riesgo' },
    ],
  });
  assert.equal(csv.at(0), '\uFEFF');
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines[0], 'Fecha,Responsable,Edificio,NVR,Cámara,Estado,Observación');
  assert.equal(lines[1], '2026-01-05,Ana Núñez,Central,NVR 1,Acceso,OK,');
  assert.equal(lines[2], '2026-01-05,Ana Núñez,Central,NVR 1,"Patio, norte",Falla,"Sin señal · ""Obstruida"""');
  assert.equal(lines[3], "2026-01-05,Ana Núñez,Sur,NVR 2,Bodega,Falla,'-2 sin imagen");
  assert.equal(lines[4], "2026-01-05,Ana Núñez,Sur,NVR 2,Rampa,Falla,'@riesgo");
  assert.equal(lines[5], '');
  assert.equal(reportToCsv({ id: 'r2', reviewDate: '2026-01-07', responsible: 'Ana', entries: [] }),
    '\uFEFFFecha,Responsable,Edificio,NVR,Cámara,Estado,Observación\r\n');
});

function bulkDraft() {
  return {
    confirmed: true,
    entries: [
      { cameraId: 'a', nvrId: 'n1', status: 'ok', observation: '' },
      { cameraId: 'b', nvrId: 'n1', status: 'ok', observation: 'Sin señal' },
      { cameraId: 'c', nvrId: 'n1', status: 'ok', observation: '   ' },
      { cameraId: 'd', nvrId: 'n2', status: 'failure', observation: 'Obstruida' },
    ],
  };
}

test('bulk NVR failure marks every camera of that NVR and keeps existing observations', () => {
  const draft = bulkDraft();
  const result = markNvrStatus(draft, 'n1', 'failure');
  assert.equal(result.confirmed, false);
  assert.deepEqual(result.entries, [
    { cameraId: 'a', nvrId: 'n1', status: 'failure', observation: 'NVR sin conexión' },
    { cameraId: 'b', nvrId: 'n1', status: 'failure', observation: 'Sin señal' },
    { cameraId: 'c', nvrId: 'n1', status: 'failure', observation: 'NVR sin conexión' },
    { cameraId: 'd', nvrId: 'n2', status: 'failure', observation: 'Obstruida' },
  ]);
});

test('bulk NVR failure uses a custom default observation truncated to 500 characters', () => {
  const draft = bulkDraft();
  const result = markNvrStatus(draft, 'n1', 'failure', 'x'.repeat(600));
  assert.equal(result.entries.find(entry => entry.cameraId === 'a').observation.length, 500);
  assert.equal(result.entries.find(entry => entry.cameraId === 'b').observation, 'Sin señal');
  assert.equal(markNvrStatus(draft, 'n1', 'failure', 'Sin enlace').entries[0].observation, 'Sin enlace');
});

test('bulk NVR restore clears status and observations only for that NVR', () => {
  const draft = bulkDraft();
  const result = markNvrStatus(draft, 'n1', 'ok');
  assert.equal(result.confirmed, false);
  assert.deepEqual(result.entries.slice(0, 3), [
    { cameraId: 'a', nvrId: 'n1', status: 'ok', observation: '' },
    { cameraId: 'b', nvrId: 'n1', status: 'ok', observation: '' },
    { cameraId: 'c', nvrId: 'n1', status: 'ok', observation: '' },
  ]);
  assert.equal(result.entries[3], draft.entries[3]);
});

test('bulk NVR status is pure and returns the same draft when nothing matches', () => {
  const draft = bulkDraft();
  const snapshot = structuredClone(draft);
  const failure = markNvrStatus(draft, 'n1', 'failure');
  assert.deepEqual(draft, snapshot);
  assert.notEqual(failure, draft);
  assert.notEqual(failure.entries[0], draft.entries[0]);
  assert.equal(failure.entries[3], draft.entries[3]);
  assert.equal(markNvrStatus(draft, 'n9', 'failure'), draft);
  assert.equal(markNvrStatus(draft, 'n1', 'unknown'), draft);
  assert.equal(markNvrStatus(null, 'n1', 'failure'), null);
});

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: key => { data.delete(key); },
  };
}

const throwingStorage = {
  getItem: () => { throw new Error('storage unavailable'); },
  setItem: () => { throw new Error('storage unavailable'); },
  removeItem: () => { throw new Error('storage unavailable'); },
};

function persistenceDraft() {
  return { confirmed: false, entries: [
    { cameraId: 'a', cameraName: 'Acceso', nvrId: 'n1', status: 'failure', observation: 'Sin señal' },
    { cameraId: 'b', cameraName: 'Patio', nvrId: 'n1', status: 'ok', observation: '' },
    { cameraId: 'c', cameraName: 'Bodega', nvrId: 'n2', status: 'failure', observation: '' },
  ] };
}

test('draft storage key is deterministic per review date', () => {
  assert.equal(draftStorageKey('2026-12-09'), 'camera-logbook-draft:2026-12-09');
  assert.equal(draftStorageKey('2026-12-09'), draftStorageKey('2026-12-09'));
  assert.notEqual(draftStorageKey('2026-12-09'), draftStorageKey('2026-12-10'));
});

test('saving the draft persists only failures as compact JSON', () => {
  const storage = memoryStorage();
  assert.equal(saveDraftState(storage, '2026-12-09', persistenceDraft()), true);
  assert.equal(storage.getItem('camera-logbook-draft:2026-12-09'), JSON.stringify([
    { cameraId: 'a', status: 'failure', observation: 'Sin señal' },
    { cameraId: 'c', status: 'failure', observation: '' },
  ]));
  assert.equal(saveDraftState(memoryStorage(), '2026-12-09', { confirmed: false, entries: [] }), true);
});

test('saving a clean draft removes the stored key instead of leaving stale entries', () => {
  const storage = memoryStorage({ 'camera-logbook-draft:2026-12-09': '[{"cameraId":"a","status":"failure"}]' });
  const clean = { confirmed: false, entries: [{ cameraId: 'a', status: 'ok', observation: '' }] };
  assert.equal(saveDraftState(storage, '2026-12-09', clean), true);
  assert.equal(storage.getItem('camera-logbook-draft:2026-12-09'), null);
  assert.equal(storage.data.has('camera-logbook-draft:2026-12-09'), false);
});

test('saving the draft reports failure for unavailable or throwing storage', () => {
  assert.equal(saveDraftState(null, '2026-12-09', persistenceDraft()), false);
  assert.equal(saveDraftState(undefined, '2026-12-09', persistenceDraft()), false);
  assert.equal(saveDraftState(throwingStorage, '2026-12-09', persistenceDraft()), false);
  assert.equal(saveDraftState(throwingStorage, '2026-12-09', { confirmed: false, entries: [] }), false);
});

test('loading without a saved draft returns the base draft untouched', () => {
  const base = persistenceDraft();
  const missing = loadSavedDraft(memoryStorage(), '2026-12-09', base);
  assert.equal(missing.restored, false);
  assert.equal(missing.draft, base);
  const throwing = loadSavedDraft(throwingStorage, '2026-12-09', base);
  assert.equal(throwing.restored, false);
  assert.equal(throwing.draft, base);
  const unavailable = loadSavedDraft(null, '2026-12-09', base);
  assert.equal(unavailable.restored, false);
  assert.equal(unavailable.draft, base);
});

test('loading rejects invalid JSON and payloads with the wrong shape', () => {
  for (const payload of ['{not json', '{"a":1}', '[]x', '[1,2]', '[{"cameraId":5,"status":"failure"}]',
    '[{"cameraId":"a","status":"ok","observation":""}]', '[{"status":"failure"}]']) {
    const base = persistenceDraft();
    const storage = memoryStorage({ 'camera-logbook-draft:2026-12-09': payload });
    const result = loadSavedDraft(storage, '2026-12-09', base);
    assert.equal(result.restored, false, payload);
    assert.equal(result.draft, base, payload);
  }
});

test('loading overlays saved failures onto active cameras only', () => {
  const base = persistenceDraft();
  const storage = memoryStorage({ 'camera-logbook-draft:2026-12-09': JSON.stringify([
    { cameraId: 'b', status: 'failure', observation: 'Sin grabación' },
    { cameraId: 'retired', status: 'failure', observation: 'Ignorada' },
  ]) });
  const result = loadSavedDraft(storage, '2026-12-09', base);
  assert.equal(result.restored, true);
  assert.equal(result.draft.confirmed, false);
  assert.notEqual(result.draft, base);
  assert.deepEqual(result.draft.entries, [
    { cameraId: 'a', cameraName: 'Acceso', nvrId: 'n1', status: 'failure', observation: 'Sin señal' },
    { cameraId: 'b', cameraName: 'Patio', nvrId: 'n1', status: 'failure', observation: 'Sin grabación' },
    { cameraId: 'c', cameraName: 'Bodega', nvrId: 'n2', status: 'failure', observation: '' },
  ]);
  assert.equal(base.entries[1].status, 'ok');
  assert.equal(base.entries[1].observation, '');
});

test('loading sanitizes restored observations and ignores unmatched saved cameras', () => {
  const base = { confirmed: true, entries: [{ cameraId: 'a', cameraName: 'Acceso', status: 'ok', observation: '' }] };
  const long = memoryStorage({ 'camera-logbook-draft:2026-12-09': JSON.stringify([
    { cameraId: 'a', status: 'failure', observation: 'y'.repeat(600) },
  ]) });
  const truncated = loadSavedDraft(long, '2026-12-09', base);
  assert.equal(truncated.draft.entries[0].observation.length, 500);
  const nonString = memoryStorage({ 'camera-logbook-draft:2026-12-09': JSON.stringify([
    { cameraId: 'a', status: 'failure', observation: 42 },
  ]) });
  assert.equal(loadSavedDraft(nonString, '2026-12-09', base).draft.entries[0].observation, '');
  const unmatched = memoryStorage({ 'camera-logbook-draft:2026-12-09': JSON.stringify([
    { cameraId: 'zz', status: 'failure', observation: 'Sin señal' },
  ]) });
  const none = loadSavedDraft(unmatched, '2026-12-09', base);
  assert.equal(none.restored, false);
  assert.equal(none.draft, base);
});

test('saving and loading the draft round-trips failures without changing ok cameras', () => {
  const storage = memoryStorage();
  assert.equal(saveDraftState(storage, '2026-12-09', persistenceDraft()), true);
  const result = loadSavedDraft(storage, '2026-12-09', persistenceDraft());
  assert.equal(result.restored, true);
  assert.deepEqual(result.draft.entries.map(entry => entry.status), ['failure', 'ok', 'failure']);
  assert.deepEqual(result.draft.entries.map(entry => entry.observation), ['Sin señal', '', '']);
});

test('clearing the saved draft removes the key and never throws', () => {
  const storage = memoryStorage({ 'camera-logbook-draft:2026-12-09': '[]' });
  clearSavedDraft(storage, '2026-12-09');
  assert.equal(storage.getItem('camera-logbook-draft:2026-12-09'), null);
  assert.doesNotThrow(() => clearSavedDraft(null, '2026-12-09'));
  assert.doesNotThrow(() => clearSavedDraft(undefined, '2026-12-09'));
  assert.doesNotThrow(() => clearSavedDraft(throwingStorage, '2026-12-09'));
});

test('validation summary states date, responsible, counts and the irreversibility reminder', () => {
  const draft = {
    confirmed: false,
    entries: [
      { cameraId: 'a', status: 'failure', observation: '' },
      { cameraId: 'b', status: 'failure', observation: 'Sin señal' },
      { cameraId: 'c', status: 'ok', observation: '' },
      { cameraId: 'd', status: 'failure', observation: '   ' },
      { cameraId: 'e', status: 'ok', observation: '' },
    ],
  };
  assert.equal(validationSummaryMessage(draft, '2026-12-09', 'Ana Núñez'),
    'Revisión del 2026-12-09 — responsable: Ana Núñez. 5 cámaras, 3 fallas. '
    + '2 fallas sin observación. La revisión validada no se podrá editar después.');
  assert.match(validationSummaryMessage(draft, '2026-12-09', 'Ana Núñez'), /no se podrá editar después\.$/);
});

test('validation summary uses singular forms for one camera and one failure', () => {
  const draft = { confirmed: false, entries: [{ cameraId: 'a', status: 'failure', observation: ' ' }] };
  assert.equal(validationSummaryMessage(draft, '2026-01-07', 'Luis Pérez'),
    'Revisión del 2026-01-07 — responsable: Luis Pérez. 1 cámara, 1 falla. '
    + '1 falla sin observación. La revisión validada no se podrá editar después.');
});

test('validation summary omits the missing-observation sentence when there are none', () => {
  const draft = { confirmed: false, entries: [
    { cameraId: 'a', status: 'failure', observation: 'Sin señal' },
    { cameraId: 'b', status: 'ok', observation: '' },
  ] };
  assert.equal(validationSummaryMessage(draft, '2026-01-05', 'Ana'),
    'Revisión del 2026-01-05 — responsable: Ana. 2 cámaras, 1 falla. '
    + 'La revisión validada no se podrá editar después.');
  assert.doesNotMatch(validationSummaryMessage(draft, '2026-01-05', 'Ana'), /sin observación/);
});

test('validation summary handles empty drafts and empty responsible names', () => {
  assert.equal(validationSummaryMessage({ confirmed: false, entries: [] }, '2026-01-05', 'Ana'),
    'Revisión del 2026-01-05 — responsable: Ana. 0 cámaras, 0 fallas. '
    + 'La revisión validada no se podrá editar después.');
  assert.equal(validationSummaryMessage(null, '2026-01-05', 'Ana'),
    'Revisión del 2026-01-05 — responsable: Ana. 0 cámaras, 0 fallas. '
    + 'La revisión validada no se podrá editar después.');
  assert.equal(validationSummaryMessage({ confirmed: false, entries: [] }, '2026-01-05', '   '),
    'Revisión del 2026-01-05 — responsable sin definir. 0 cámaras, 0 fallas. '
    + 'La revisión validada no se podrá editar después.');
});

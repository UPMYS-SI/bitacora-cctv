import test from 'node:test';
import assert from 'node:assert/strict';
import { localDate, isReviewDay, createDraft, toggleStatus, summarize, groupEntries, reviewPayload } from '../src/domain.mjs';

const inventory = { buildings: [{ id: 'b', name: 'Principal', nvrs: [{ id: 'n', name: 'NVR 1', cameras: [
  { id: 'a', name: 'Acceso', active: true }, { id: 'b', name: 'Patio', active: true }, { id: 'c', name: 'Baja', active: false },
] }] }] };

test('draft defaults to OK but remains explicitly unconfirmed and includes only active cameras', () => {
  const draft = createDraft(inventory);
  assert.equal(draft.confirmed, false);
  assert.equal(draft.entries.length, 2);
  assert.deepEqual(draft.entries.map(e => [e.cameraId, e.status, e.observation]), [['a', 'ok', ''], ['b', 'ok', '']]);
  assert.equal(draft.entries[0].buildingName, 'Principal');
  assert.equal(draft.entries[0].nvrName, 'NVR 1');
  assert.equal(inventory.buildings[0].nvrs[0].cameras.length, 3);
  assert.deepEqual(createDraft({ buildings: [] }), { confirmed: false, entries: [] });
});

test('toggle changes just one camera, invalidates confirmation and clears obsolete failure notes', () => {
  const original = createDraft(inventory);
  const failed = toggleStatus(original, 'a');
  assert.equal(failed.entries[0].status, 'failure');
  assert.equal(original.entries[0].status, 'ok');
  assert.equal(failed.entries[1].status, 'ok');
  failed.entries[0].observation = 'Sin imagen';
  const restored = toggleStatus({ ...failed, confirmed: true }, 'a');
  assert.equal(restored.confirmed, false);
  assert.equal(restored.entries[0].status, 'ok');
  assert.equal(restored.entries[0].observation, '');
});

test('counts and grouped report include every camera, with failures separated', () => {
  const draft = toggleStatus(createDraft(inventory), 'b');
  assert.deepEqual(summarize(draft.entries), { total: 2, ok: 1, failures: 1 });
  assert.deepEqual(summarize([]), { total: 0, ok: 0, failures: 0 });
  const groups = groupEntries(draft.entries);
  assert.equal(groups[0].name, 'Principal');
  assert.equal(groups[0].nvrs[0].name, 'NVR 1');
  assert.deepEqual(groups[0].nvrs[0].entries, draft.entries);
  assert.deepEqual(groupEntries([]), []);
});

test('grouping preserves distinct building and NVR IDs even when display names repeat', () => {
  const entry = createDraft(inventory).entries[0];
  const entries = [entry, { ...entry, cameraId: 'd', nvrId: 'n2' },
    { ...entry, cameraId: 'e', buildingId: 'b2', nvrId: 'n3', status: 'failure' }];
  const groups = groupEntries(entries);
  assert.deepEqual(groups.map(building => [building.id, building.nvrs.map(nvr => nvr.id)]),
    [['b', ['n', 'n2']], ['b2', ['n3']]]);
  assert.deepEqual(groups.flatMap(building => building.nvrs.flatMap(nvr => nvr.entries)), entries);
  assert.deepEqual(summarize(entries), { total: 3, ok: 2, failures: 1 });
});

test('local dates use browser calendar components, not UTC, and reminders allow other days', () => {
  const nearMidnight = { getFullYear: () => 2026, getMonth: () => 0, getDate: () => 2,
    toISOString: () => { throw new Error('must not use UTC'); } };
  assert.equal(localDate(nearMidnight), '2026-01-02');
  for (const day of [1, 3, 5]) assert.equal(isReviewDay({ getDay: () => day }), true);
  for (const day of [0, 2, 4, 6]) assert.equal(isReviewDay({ getDay: () => day }), false);
});

test('draft keeps optional camera ip and location only when present, and payload stays minimal', () => {
  const withMetadata = { buildings: [{ id: 'b', name: 'Principal', nvrs: [{ id: 'n', name: 'NVR 1', cameras: [
    { id: 'a', name: 'Acceso', active: true, ip: '192.168.1.10', location: 'Hall de entrada' },
    { id: 'b', name: 'Patio', active: true },
    { id: 'c', name: 'Baja', active: false, ip: '192.168.1.11', location: 'Depósito' },
  ] }] }] };
  const draft = createDraft(withMetadata);
  assert.deepEqual(draft.entries, [
    { cameraId: 'a', cameraName: 'Acceso', buildingId: 'b', buildingName: 'Principal',
      nvrId: 'n', nvrName: 'NVR 1', cameraIp: '192.168.1.10', cameraLocation: 'Hall de entrada',
      status: 'ok', observation: '' },
    { cameraId: 'b', cameraName: 'Patio', buildingId: 'b', buildingName: 'Principal',
      nvrId: 'n', nvrName: 'NVR 1', status: 'ok', observation: '' },
  ]);
  assert.equal('cameraIp' in draft.entries[1], false);
  assert.equal('cameraLocation' in draft.entries[1], false);
  assert.deepEqual(reviewPayload(toggleStatus(draft, 'a'), '2026-01-02', ' Ana '), {
    reviewDate: '2026-01-02', responsible: 'Ana', entries: [
      { cameraId: 'a', status: 'failure', observation: '' },
      { cameraId: 'b', status: 'ok', observation: '' },
    ],
  });
});

test('POST payload uses exact contract without client snapshot or confirmation fields', () => {
  const draft = toggleStatus(createDraft(inventory), 'a');
  draft.entries[0].observation = 'Sin imagen';
  assert.deepEqual(reviewPayload(draft, '2026-01-02', ' Ana '), {
    reviewDate: '2026-01-02', responsible: 'Ana', entries: [
      { cameraId: 'a', status: 'failure', observation: 'Sin imagen' },
      { cameraId: 'b', status: 'ok', observation: '' },
    ],
  });
});

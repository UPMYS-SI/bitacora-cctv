export function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function isReviewDay(date = new Date()) {
  return [1, 3, 5].includes(date.getDay());
}

export function createDraft(inventory) {
  const entries = inventory.buildings.flatMap(building => building.nvrs.flatMap(nvr =>
    nvr.cameras.filter(camera => camera.active).map(camera => ({
      cameraId: camera.id, cameraName: camera.name,
      buildingId: building.id, buildingName: building.name,
      nvrId: nvr.id, nvrName: nvr.name,
      ...(camera.ip ? { cameraIp: camera.ip } : {}),
      ...(camera.location ? { cameraLocation: camera.location } : {}),
      status: 'ok', observation: '',
    }))));
  return { confirmed: false, entries };
}

export function toggleStatus(draft, cameraId) {
  return { confirmed: false, entries: draft.entries.map(entry => entry.cameraId === cameraId
    ? { ...entry, status: entry.status === 'ok' ? 'failure' : 'ok', observation: '' }
    : entry) };
}

export function summarize(entries) {
  const failures = entries.filter(entry => entry.status === 'failure').length;
  return { total: entries.length, ok: entries.length - failures, failures };
}

export function groupEntries(entries) {
  const buildings = [];
  for (const entry of entries) {
    let building = buildings.find(item => item.id === entry.buildingId);
    if (!building) {
      building = { id: entry.buildingId, name: entry.buildingName, nvrs: [] };
      buildings.push(building);
    }
    let nvr = building.nvrs.find(item => item.id === entry.nvrId);
    if (!nvr) {
      nvr = { id: entry.nvrId, name: entry.nvrName, entries: [] };
      building.nvrs.push(nvr);
    }
    nvr.entries.push(entry);
  }
  return buildings;
}

export function reviewPayload(draft, reviewDate, responsible) {
  return { reviewDate, responsible: responsible.trim(), entries: draft.entries.map(entry => ({
    cameraId: entry.cameraId, status: entry.status,
    observation: entry.status === 'failure' ? entry.observation : '',
  })) };
}

import { toggleStatus } from './domain.mjs';

export function selectStatus(draft, cameraId, status) {
  return draft.entries.find(entry => entry.cameraId === cameraId)?.status === status
    ? draft : toggleStatus(draft, cameraId);
}

export function visibleEntries(entries, filter) {
  return filter === 'failures' ? entries.filter(entry => entry.status === 'failure') : entries;
}

export function formatDate(date) {
  return new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    .format(new Date(`${date}T12:00:00`));
}

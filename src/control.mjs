export const QUICK_FAILURE_REASONS = Object.freeze([
  'Sin señal', 'Imagen borrosa', 'Sin grabación', 'Desconectada', 'Obstruida', 'Sin visión nocturna',
]);

const SEPARATOR = ' · ';
const MAX_OBSERVATION = 500;

function segments(observation) {
  if (typeof observation !== 'string') return [];
  const seen = new Set();
  const kept = [];
  for (const part of observation.split('·')) {
    const value = part.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(value);
  }
  return kept;
}

function sameSegment(candidate, reason) {
  return candidate.trim().toLowerCase() === reason.trim().toLowerCase();
}

export function hasFailureReason(currentObservation, reason) {
  if (typeof reason !== 'string' || !reason.trim()) return false;
  return segments(currentObservation).some(segment => sameSegment(segment, reason));
}

export function toggleFailureReason(currentObservation, reason, maxLength = MAX_OBSERVATION) {
  const current = segments(currentObservation);
  if (typeof reason !== 'string' || !reason.trim()) return current.join(SEPARATOR);
  const active = current.some(segment => sameSegment(segment, reason));
  const next = active
    ? current.filter(segment => !sameSegment(segment, reason))
    : [...current, reason.trim()];
  const joined = next.join(SEPARATOR);
  if (!active && Number.isFinite(maxLength) && joined.length > maxLength) return current.join(SEPARATOR);
  return joined;
}

export function extractRecurrentFailures(latestReview) {
  const recurrent = {};
  if (!latestReview || !Array.isArray(latestReview.entries)) return recurrent;
  for (const entry of latestReview.entries) {
    if (!entry || entry.status !== 'failure' || typeof entry.cameraId !== 'string') continue;
    recurrent[entry.cameraId] = {
      reviewDate: latestReview.reviewDate,
      observation: typeof entry.observation === 'string' ? entry.observation : '',
    };
  }
  return recurrent;
}

const REVIEW_DAYS = [1, 3, 5];

function isoDate(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function monthLabel(year, month) {
  const label = new Intl.DateTimeFormat('es', { month: 'long', year: 'numeric' })
    .format(new Date(year, month - 1, 1));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function cellState({ review, scheduled, date, todayDate }) {
  if (review) return Number(review.failures) > 0 ? 'validated-failure' : 'validated-ok';
  if (date === todayDate) return 'today-pending';
  if (date < todayDate) return scheduled ? 'missed' : 'other';
  return scheduled ? 'scheduled-future' : 'other';
}

export function buildMonthCalendar(year, month, reviews, todayDate) {
  const summaries = new Map();
  for (const review of Array.isArray(reviews) ? reviews : []) {
    if (!review || typeof review.reviewDate !== 'string') continue;
    if (review.reviewDate.startsWith(`${year}-${String(month).padStart(2, '0')}`)) {
      summaries.set(review.reviewDate, review);
    }
  }
  const daysInMonth = new Date(year, month, 0).getDate();
  const firstWeekday = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const cells = Array.from({ length: firstWeekday }, () => null);
  const summary = {
    scheduledElapsed: 0, completedScheduled: 0, missedScheduled: 0,
    exceptionalCompleted: 0, validatedTotal: 0, totalIncidents: 0,
  };
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = isoDate(year, month, day);
    const review = summaries.get(date) || null;
    const scheduled = REVIEW_DAYS.includes(new Date(year, month - 1, day).getDay());
    if (scheduled && date <= todayDate) summary.scheduledElapsed += 1;
    if (scheduled && review) summary.completedScheduled += 1;
    if (scheduled && !review && date < todayDate) summary.missedScheduled += 1;
    if (!scheduled && review) summary.exceptionalCompleted += 1;
    if (review) {
      summary.validatedTotal += 1;
      summary.totalIncidents += Number(review.failures) > 0 ? Number(review.failures) : 0;
    }
    cells.push({ date, day, scheduled, review, state: cellState({ review, scheduled, date, todayDate }) });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return { year, month, label: monthLabel(year, month), weeks, summary };
}

function fold(value) {
  return typeof value === 'string'
    ? value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    : '';
}

function matchesQuery(fields, query) {
  const needle = fold(query).trim();
  if (!needle) return true;
  return fields.some(field => fold(field).includes(needle));
}

export function filterCaptureEntries(entries, { filter = 'all', query = '' } = {}) {
  const list = Array.isArray(entries) ? entries : [];
  const byStatus = filter === 'failures' ? list.filter(entry => entry.status === 'failure') : list;
  return byStatus.filter(entry => matchesQuery([
    entry.cameraName, entry.nvrName, entry.buildingName, entry.cameraIp, entry.cameraLocation,
  ], query));
}

export function filterReviews(reviews, { query = '', month = '', onlyFailures = false } = {}) {
  const list = Array.isArray(reviews) ? reviews : [];
  return list.filter(review => {
    if (!review || typeof review.reviewDate !== 'string') return false;
    if (month && !review.reviewDate.startsWith(month)) return false;
    if (onlyFailures && !(Number(review.failures) > 0)) return false;
    return matchesQuery([review.responsible, review.reviewDate], query);
  });
}

export function availableReviewMonths(reviews) {
  const months = new Set();
  for (const review of Array.isArray(reviews) ? reviews : []) {
    if (review && typeof review.reviewDate === 'string' && review.reviewDate.length >= 7) {
      months.add(review.reviewDate.slice(0, 7));
    }
  }
  return [...months].sort((left, right) => right.localeCompare(left));
}

const FORMULA_LEAD = /^[=+\-@\t\r]/;

function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_LEAD.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvDocument(headers, rows) {
  const lines = [headers.map(csvCell).join(','), ...rows.map(row => row.map(csvCell).join(','))];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function reviewsToCsv(reviews) {
  const rows = (Array.isArray(reviews) ? reviews : []).map(review => {
    const total = Number(review.total) || 0;
    const failures = Number(review.failures) || 0;
    return [review.reviewDate, review.responsible, review.id, total, total - failures, failures];
  });
  return csvDocument(['Fecha', 'Responsable', 'Registro', 'Cámaras', 'OK', 'Fallas'], rows);
}

export function reportToCsv(review) {
  const source = review && Array.isArray(review.entries) ? review.entries : [];
  const rows = source.map(entry => [
    review.reviewDate, review.responsible, entry.buildingName, entry.nvrName, entry.cameraName,
    entry.status === 'failure' ? 'Falla' : 'OK', entry.observation,
  ]);
  return csvDocument(['Fecha', 'Responsable', 'Edificio', 'NVR', 'Cámara', 'Estado', 'Observación'], rows);
}
const DRAFT_KEY_PREFIX = 'camera-logbook-draft:';
const NVR_FAILURE_OBSERVATION = 'NVR sin conexión';

function hasObservation(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function clampObservation(value) {
  return typeof value === 'string' ? value.slice(0, MAX_OBSERVATION) : '';
}

export function markNvrStatus(draft, nvrId, status, defaultObservation = NVR_FAILURE_OBSERVATION) {
  if (!draft || !Array.isArray(draft.entries)) return draft;
  if (status !== 'failure' && status !== 'ok') return draft;
  if (!draft.entries.some(entry => entry && entry.nvrId === nvrId)) return draft;
  const fallback = clampObservation(defaultObservation);
  const entries = draft.entries.map(entry => {
    if (!entry || entry.nvrId !== nvrId) return entry;
    if (status === 'ok') return { ...entry, status: 'ok', observation: '' };
    return {
      ...entry,
      status: 'failure',
      observation: hasObservation(entry.observation) ? entry.observation : fallback,
    };
  });
  return { ...draft, confirmed: false, entries };
}

export function draftStorageKey(date) {
  return `${DRAFT_KEY_PREFIX}${date}`;
}

function savedFailures(draft) {
  const entries = draft && Array.isArray(draft.entries) ? draft.entries : [];
  return entries
    .filter(entry => entry && entry.status === 'failure')
    .map(entry => ({ cameraId: entry.cameraId, status: 'failure', observation: entry.observation }));
}

export function saveDraftState(storage, date, draft) {
  const failures = savedFailures(draft);
  try {
    if (failures.length === 0) storage.removeItem(draftStorageKey(date));
    else storage.setItem(draftStorageKey(date), JSON.stringify(failures));
    return true;
  } catch {
    return false;
  }
}

function readSavedFailures(storage, date) {
  const raw = storage.getItem(draftStorageKey(date));
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) return null;
  const saved = new Map();
  for (const item of parsed) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    if (typeof item.cameraId !== 'string' || item.status !== 'failure') return null;
    saved.set(item.cameraId, clampObservation(item.observation));
  }
  return saved;
}

export function loadSavedDraft(storage, date, baseDraft) {
  const fallback = { draft: baseDraft, restored: false };
  if (!baseDraft || !Array.isArray(baseDraft.entries)) return fallback;
  let saved;
  try {
    saved = readSavedFailures(storage, date);
  } catch {
    return fallback;
  }
  if (!saved) return fallback;
  let restored = false;
  const entries = baseDraft.entries.map(entry => {
    if (!entry || !saved.has(entry.cameraId)) return entry;
    restored = true;
    return { ...entry, status: 'failure', observation: saved.get(entry.cameraId) };
  });
  if (!restored) return fallback;
  return { draft: { confirmed: false, entries }, restored: true };
}

export function clearSavedDraft(storage, date) {
  try {
    storage.removeItem(draftStorageKey(date));
  } catch {
    // Storage is optional: a blocked or missing localStorage must never break capture.
  }
}

function cameraCount(total) {
  return `${total} ${total === 1 ? 'cámara' : 'cámaras'}`;
}

function failureCount(total) {
  return `${total} ${total === 1 ? 'falla' : 'fallas'}`;
}

export function validationSummaryMessage(draft, date, responsible) {
  const entries = draft && Array.isArray(draft.entries) ? draft.entries : [];
  const failures = entries.filter(entry => entry && entry.status === 'failure');
  const withoutObservation = failures.filter(entry => !hasObservation(entry.observation)).length;
  const name = typeof responsible === 'string' ? responsible.trim() : '';
  const reviewDate = typeof date === 'string' && date.trim() ? date.trim() : 'fecha sin definir';
  const parts = [
    `Revisión del ${reviewDate} — ${name ? `responsable: ${name}` : 'responsable sin definir'}.`,
    `${cameraCount(entries.length)}, ${failureCount(failures.length)}.`,
  ];
  if (withoutObservation > 0) parts.push(`${failureCount(withoutObservation)} sin observación.`);
  parts.push('La revisión validada no se podrá editar después.');
  return parts.join(' ');
}

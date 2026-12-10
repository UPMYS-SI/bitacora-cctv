import { useEffect, useState } from 'react';
import { api } from './api.mjs';
import { createDraft, localDate, reviewPayload, summarize } from './domain.mjs';
import Calendar from './Calendar.jsx';
import Inventory from './Inventory.jsx';
import Report from './Report.jsx';
import Capture from './Capture.jsx';
import { formatDate } from './ux.mjs';
import {
  availableReviewMonths, buildMonthCalendar, clearSavedDraft, extractRecurrentFailures, filterReviews,
  loadSavedDraft, reportToCsv, reviewsToCsv, saveDraftState, validationSummaryMessage,
} from './control.mjs';

const responsibleKey = 'camera-logbook-responsible';
function rememberedResponsible() {
  try { return localStorage.getItem(responsibleKey) || ''; } catch { return ''; }
}

/** localStorage is optional: a blocked or missing store must never break capture. */
function optionalStorage() {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

function downloadCsv(fileName, contents) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([contents], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function App() {
  const [tab, setTab] = useState('capture');
  const [filter, setFilter] = useState('all');
  const [inventoryDirty, setInventoryDirty] = useState(false);
  const [inventoryBusy, setInventoryBusy] = useState(false);
  function navigate(key) {
    if (inventoryBusy || key === tab) return;
    if (tab === 'inventory' && inventoryDirty && !window.confirm('Hay cambios de inventario sin guardar. ¿Descartarlos y salir?')) return;
    setInventoryDirty(false); setTab(key); setError('');
  }
  const [inventory, setInventory] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [draft, setDraft] = useState(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const [date, setDate] = useState(localDate);
  const [responsible, setResponsible] = useState(rememberedResponsible);
  const [report, setReport] = useState(null);
  const [printTarget, setPrintTarget] = useState(null);
  const [recurrentFailures, setRecurrentFailures] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [duplicate, setDuplicate] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyMonth, setHistoryMonth] = useState('');
  const [historyOnlyFailures, setHistoryOnlyFailures] = useState(false);

  async function latestFailures(list) {
    const latest = list[0];
    if (!latest) { setRecurrentFailures({}); return; }
    try {
      setRecurrentFailures(extractRecurrentFailures(await api.review(latest.id)));
    } catch { setRecurrentFailures({}); }
  }

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [tree, history] = await Promise.all([api.inventory(), api.reviews()]);
      const todayStr = localDate();
      const baseDraft = createDraft(tree);
      setInventory(tree);
      setReviews(history.reviews);
      setDate(todayStr);
      setDuplicate(false);
      // A day that is already validated never restores a pending local draft.
      const alreadyValidated = history.reviews.some(review => review.reviewDate === todayStr);
      const restored = alreadyValidated
        ? { draft: baseDraft, restored: false }
        : loadSavedDraft(optionalStorage(), todayStr, baseDraft);
      setDraft(restored.draft);
      setDraftRestored(restored.restored);
      await latestFailures(history.reviews);
    } catch (failure) { setError(failure.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  // Persist pending failures and observations per review date while the draft is editable.
  useEffect(() => {
    if (!draft || loading || draft.confirmed || duplicate) return;
    saveDraftState(optionalStorage(), date, draft);
  }, [draft, date, loading, duplicate]);

  useEffect(() => {
    if (!printTarget || typeof window === 'undefined') return undefined;
    const done = () => setPrintTarget(null);
    window.addEventListener('afterprint', done, { once: true });
    const frame = requestAnimationFrame(() => window.print());
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('afterprint', done);
    };
  }, [printTarget]);

  function remember(value) {
    setResponsible(value);
    try { localStorage.setItem(responsibleKey, value); setStorageWarning(false); }
    catch { setStorageWarning(true); }
  }

  async function openReport(id) {
    setBusy(true);
    setError('');
    try { setReport(await api.review(id)); setTab('report'); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  async function printReview(id) {
    if (report?.id === id) { setPrintTarget(report); return; }
    setBusy(true);
    setError('');
    try {
      const loaded = await api.review(id);
      setReport(loaded);
      setPrintTarget(loaded);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  async function refreshHistory() {
    setBusy(true);
    setError('');
    try {
      const history = await api.reviews();
      setReviews(history.reviews);
      await latestFailures(history.reviews);
      setTab('history');
    }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  async function validate(event) {
    event.preventDefault();
    if (!responsible.trim() || !draft.entries.length || duplicate) return;
    // Validation is irreversible: confirm the summary before touching the API.
    if (typeof window !== 'undefined' && !window.confirm(validationSummaryMessage(draft, date, responsible))) return;
    setBusy(true);
    setError('');
    try {
      const saved = await api.saveReview(reviewPayload(draft, date, responsible));
      clearSavedDraft(optionalStorage(), date);
      setDraftRestored(false);
      setDraft(previous => ({ ...previous, confirmed: true }));
      setReport(saved);
      const totals = summarize(saved.entries);
      const nextReviews = [{ id: saved.id, reviewDate: saved.reviewDate,
        responsible: saved.responsible, createdAt: saved.createdAt,
        total: totals.total, failures: totals.failures },
        ...reviews.filter(item => item.id !== saved.id)];
      setReviews(nextReviews);
      void latestFailures([saved, ...reviews.filter(item => item.id !== saved.id)]);
      setTab('report');
    } catch (failure) {
      setDuplicate(failure.status === 409);
      setError(failure.status === 409
        ? `${failure.message} La captura no se guardó. Consulta el historial o recarga el inventario antes de intentar nuevamente.`
        : `${failure.message} La captura sigue pendiente; no se confirmó el guardado.`);
    } finally { setBusy(false); }
  }

  const existing = reviews.find(item => item.reviewDate === date);
  const validated = draft?.confirmed || existing || duplicate;

  /** Discards the restored local draft and starts again from the active inventory. */
  function discardDraft() {
    clearSavedDraft(optionalStorage(), date);
    setDraft(inventory ? createDraft(inventory) : null);
    setDraftRestored(false);
  }
  const activeCameras = draft?.entries?.length ?? 0;
  const months = availableReviewMonths(reviews);
  const filteredReviews = filterReviews(reviews, {
    query: historyQuery, month: historyMonth, onlyFailures: historyOnlyFailures,
  });
  const today = localDate();
  const [todayYear, todayMonth] = today.split('-').map(Number);
  const monthSummary = buildMonthCalendar(todayYear, todayMonth, reviews, today).summary;
  const validatedThisMonth = monthSummary.validatedTotal;
  const missedThisMonth = monthSummary.missedScheduled;

  const navItems = [
    {
      key: 'capture',
      label: 'Revisión del día',
      badge: duplicate
        ? <span className="nav-count nav-count-danger">Conflicto</span>
        : validated
          ? <span className="nav-count nav-count-ok">OK</span>
          : <span className="nav-count nav-count-warn">Pend.</span>,
      icon: <svg aria-hidden="true" className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
      </svg>
    },
    {
      key: 'calendar',
      label: 'Calendario',
      badge: missedThisMonth > 0
        ? <span className="nav-count nav-count-danger">{missedThisMonth} faltan</span>
        : <span className="nav-count">{validatedThisMonth}</span>,
      icon: <svg aria-hidden="true" className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M8 3v4M16 3v4M3 11h18" />
      </svg>
    },
    {
      key: 'history',
      label: 'Historial',
      badge: <span className="nav-count">{reviews.length}</span>,
      icon: <svg aria-hidden="true" className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
      </svg>
    },
    {
      key: 'inventory',
      label: 'Inventario',
      badge: <span className="nav-count">{activeCameras}</span>,
      icon: <svg aria-hidden="true" className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="6" rx="1.5" /><rect x="3" y="14" width="18" height="6" rx="1.5" /><path d="M7 7h.01M7 17h.01" />
      </svg>
    }
  ];

  return <>
    <div className="app-shell saas-layout">
      <aside className="saas-sidebar" aria-label="Navegación principal">
        <a href="#main-content" className="sidebar-brand">
          <span aria-hidden="true" className="brand-mark">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M23 7l-7 5 7 5V7z" /><rect x="1" y="5" width="15" height="14" rx="2" />
            </svg>
          </span>
          <span className="brand-title">Bitácora</span>
        </a>
        <div className="sidebar-section">
          <nav className="sidebar-nav" aria-label="Secciones">
            {navItems.map(item => (
              <button key={item.key} disabled={busy || loading || inventoryBusy} aria-current={tab === item.key ? 'page' : undefined}
                className={tab === item.key ? 'nav-active' : ''} onClick={() => navigate(item.key)}>
                <span className="nav-item-main">{item.icon}<span>{item.label}</span></span>
                {item.badge}
              </button>
            ))}
          </nav>
        </div>
        <div className="sidebar-footer">
          {existing && <button type="button" className="sidebar-print-btn" disabled={busy} onClick={() => printReview(existing.id)}>Imprimir hoy</button>}
          <span className="operator-name">{responsible.trim() || 'Sin responsable'}</span>
        </div>
      </aside>

      <div className="saas-workspace">
        <main id="main-content" className="main-content space-y-5">
          {error && <div role="alert" className="error">{error}
            {duplicate && <div className="mt-3 flex flex-wrap gap-3">
              <button className="secondary" disabled={busy} onClick={refreshHistory}>Consultar historial</button>
              <button className="secondary" disabled={busy} onClick={() => {
                if (window.confirm('Se descartará la captura pendiente para recargar el inventario. ¿Continuar?')) {
                  clearSavedDraft(optionalStorage(), date);
                  load();
                }
              }}>Recargar inventario y captura</button>
            </div>}
          </div>}
          {loading ? <p role="status" className="panel">Cargando inventario e historial…</p>
            : !inventory ? <section className="panel space-y-3"><h2>No se pudo conectar con el servidor</h2>
              <p className="muted">No se ha cargado ni guardado información local de revisiones.</p>
              <button className="primary" onClick={load}>Reintentar</button></section>
            : <>
              {tab === 'inventory' && <Inventory inventory={inventory} onDirtyChange={setInventoryDirty} onBusyChange={setInventoryBusy} onSaved={tree => {
                setInventory(tree); setDraft(createDraft(tree)); setDate(localDate()); setDuplicate(false);
                clearSavedDraft(optionalStorage(), date);
                setDraftRestored(false);
              }} />}
              {tab === 'capture' && <Capture {...{ draft, date, responsible, filter, setFilter, setDraft, remember, validate, busy, validated, existing, duplicate, storageWarning, openReport }} recurrentFailures={recurrentFailures} onPrintReview={printReview} configure={() => navigate('inventory')} draftRestored={draftRestored} onDiscardDraft={discardDraft} />}
              {tab === 'calendar' && <section className="space-y-4">
                <div className="hero">
                  <h1>Calendario L-Mi-V</h1>
                </div>
                <Calendar reviews={reviews} todayDate={today} initialDate={`${today.slice(0, 7)}-01`} onOpenReview={openReport} />
              </section>}
              {tab === 'history' && <section className="space-y-4">
                <div className="hero">
                  <h1>Historial de revisiones</h1>
                  <button className="secondary" disabled={busy} onClick={refreshHistory}>{busy ? 'Cargando…' : 'Actualizar historial'}</button>
                </div>
                {!reviews.length ? <section className="panel space-y-2 text-center py-10">
                  <h2>Todavía no hay revisiones validadas</h2>
                  <p className="muted">Cuando valides la revisión del día aparecerá registrada aquí.</p>
                </section>
                  : <>
                    <div className="history-toolbar" aria-label="Buscar y filtrar historial">
                      <div className="capture-search">
                        <label className="sr-only" htmlFor="history-search">Buscar en el historial</label>
                        <input id="history-search" type="search" autoComplete="off" value={historyQuery}
                          placeholder="Buscar por responsable o fecha…"
                          onChange={event => setHistoryQuery(event.target.value)} />
                        {historyQuery && <button type="button" className="chip chip-clear" onClick={() => setHistoryQuery('')}>Limpiar</button>}
                      </div>
                      <label className="history-month">Mes
                        <select value={historyMonth} onChange={event => setHistoryMonth(event.target.value)}>
                          <option value="">Todos los meses</option>
                          {months.map(month => <option key={month} value={month}>{month}</option>)}
                        </select>
                      </label>
                      <button type="button" className="secondary" aria-pressed={historyOnlyFailures}
                        onClick={() => setHistoryOnlyFailures(previous => !previous)}>Solo con fallas</button>
                      <button type="button" className="secondary" disabled={!filteredReviews.length}
                        onClick={() => downloadCsv('bitacora-historial.csv', reviewsToCsv(filteredReviews))}>Exportar CSV</button>
                    </div>
                    {!filteredReviews.length
                      ? <section className="panel space-y-2 text-center py-8" role="status">
                        <h2>Sin revisiones con esos filtros</h2>
                        <p className="muted">Ajusta la búsqueda, el mes o el filtro de fallas para ver resultados.</p>
                      </section>
                      : <div className="data-table-card"><table className="w-full text-left text-sm">
                        <thead><tr><th>Fecha</th><th>Responsable</th><th>Cámaras</th><th>Fallas</th><th className="text-right">Reporte</th></tr></thead>
                        <tbody>{filteredReviews.map(review => <tr key={review.id}>
                          <td className="whitespace-nowrap cell-strong">{formatDate(review.reviewDate)}</td>
                          <td className="cell-secondary">{review.responsible}</td>
                          <td className="tabular-nums cell-secondary">{review.total}</td>
                          <td>
                            <span className={`pill-count ${review.failures > 0 ? 'pill-danger' : 'pill-ok'}`}>
                              {review.failures}
                            </span>
                          </td>
                          <td className="text-right"><div className="row-actions">
                            <button className="secondary whitespace-nowrap" disabled={busy} onClick={() => openReport(review.id)}>Abrir reporte</button>
                            <button className="secondary whitespace-nowrap" disabled={busy} onClick={() => printReview(review.id)}>Imprimir</button>
                          </div></td>
                        </tr>)}</tbody>
                      </table></div>}
                  </>}
              </section>}
              {tab === 'report' && report && <div className="space-y-4">
                <div className="hero">
                  <h1>Reporte validado</h1>
                  <div className="flex flex-wrap gap-2">
                    <button className="secondary" onClick={() => navigate('history')}>Volver al historial</button>
                    <button className="secondary" onClick={() => downloadCsv(`bitacora-${report.reviewDate}.csv`, reportToCsv(report))}>Exportar CSV</button>
                    <button className="primary" onClick={() => window.print()}>Imprimir / Guardar PDF</button>
                  </div>
                </div>
                <Report review={report} />
              </div>}
            </>}
        </main>
      </div>
    </div>
    <div className="print-surface">{printTarget ? <Report review={printTarget} /> : tab === 'report' && report ? <Report review={report} /> : <p>Abre un reporte validado desde el historial para imprimir. La captura pendiente no es un reporte.</p>}</div>
  </>;
}

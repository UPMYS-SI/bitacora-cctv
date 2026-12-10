import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Download, LogIn, Printer, RefreshCw, ShieldCheck, WifiOff } from 'lucide-react';
import { api } from './api.mjs';
import { createDraft, localDate, reviewPayload, summarize } from './domain.mjs';
import Calendar from './Calendar.jsx';
import Inventory from './Inventory.jsx';
import Report from './Report.jsx';
import Capture from './Capture.jsx';
import History from './History.jsx';
import Sidebar from './components/Sidebar.jsx';
import PageHeader from './components/ui/PageHeader.jsx';
import Button from './components/ui/Button.jsx';
import Badge from './components/ui/Badge.jsx';
import EmptyState from './components/ui/EmptyState.jsx';
import ConfirmDialog from './components/ui/ConfirmDialog.jsx';
import ToastViewport from './components/ui/Toast.jsx';
import { DashboardSkeleton } from './components/ui/Skeleton.jsx';
import {
  availableReviewMonths, buildMonthCalendar, clearSavedDraft, extractRecurrentFailures, filterReviews,
  loadSavedDraft, reportToCsv, reviewsToCsv, saveDraftState, validationSummaryMessage,
} from './control.mjs';

const responsibleKey = 'camera-logbook-responsible';
const sidebarKey = 'camera-logbook-sidebar-collapsed';

/** Statuses that mean the Cloudflare Access session is gone, denied or misconfigured. */
const AUTH_BLOCK_STATUSES = [401, 403, 503];

const ACCESS_STATES = {
  401: {
    title: 'Acceso restringido',
    description: 'La sesión de Cloudflare Access es obligatoria para consultar la bitácora y puede haber expirado. Si tienes un borrador pendiente, se conserva en este dispositivo.',
  },
  403: {
    title: 'Sin autorización',
    description: 'Tu cuenta inició sesión, pero no tiene permiso para operar esta bitácora.',
  },
  503: {
    title: 'Autenticación no configurada',
    description: 'El servicio todavía no puede verificar identidades institucionales.',
  },
};

/** Full-view access state that replaces the workspace, keeping local drafts untouched. */
export function AccessScreen({ blocked, onRetry }) {
  const status = blocked?.status;
  const state = ACCESS_STATES[status] || ACCESS_STATES[503];
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F5F7FA] px-4 py-10 print:hidden">
      <div role="alert" className="w-full max-w-lg rounded-[12px] border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[#EFF6FF] text-[#2563EB]">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div className="min-w-0 space-y-1">
            <h1 className="m-0 text-lg font-semibold text-slate-900">{state.title}</h1>
            <p className="m-0 text-sm text-slate-600">{state.description}</p>
            {status !== 401 && blocked?.message && (
              <p className="m-0 text-sm text-slate-600">{blocked.message}</p>
            )}
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {status === 401 ? (
            <Button variant="primary" onClick={() => window.location.reload()}>
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Iniciar sesión con Cloudflare Access</span>
            </Button>
          ) : (
            <Button variant="primary" onClick={onRetry}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Reintentar</span>
            </Button>
          )}
          {status === 403 && (
            <a
              href="/cdn-cgi/access/logout"
              className="inline-flex h-9 items-center justify-center rounded-[8px] border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 no-underline transition-colors hover:bg-slate-50"
            >
              Cambiar de cuenta
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

function rememberedResponsible() {
  try { return localStorage.getItem(responsibleKey) || ''; } catch { return ''; }
}

function rememberedSidebarCollapsed() {
  try { return localStorage.getItem(sidebarKey) === 'true'; } catch { return false; }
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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(rememberedSidebarCollapsed);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [filter, setFilter] = useState('all');
  const [inventoryDirty, setInventoryDirty] = useState(false);
  const [inventoryBusy, setInventoryBusy] = useState(false);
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
  const [dialog, setDialog] = useState(null);
  const [authUser, setAuthUser] = useState(null);
  const [authBlocked, setAuthBlocked] = useState(null);
  const [toasts, setToasts] = useState([]);
  const toastCounter = useRef(0);
  const toastTimers = useRef(new Map());

  const dismissToast = useCallback(id => {
    const timer = toastTimers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimers.current.delete(id);
    }
    setToasts(previous => previous.filter(item => item.id !== id));
  }, []);

  const notify = useCallback((tone, title, description = '') => {
    toastCounter.current += 1;
    const id = `toast-${toastCounter.current}`;
    setToasts(previous => [...previous.slice(-2), { id, tone, title, description }]);
    if (typeof window !== 'undefined') {
      const timer = window.setTimeout(() => dismissToast(id), 4200);
      toastTimers.current.set(id, timer);
    }
  }, [dismissToast]);

  useEffect(() => () => {
    for (const timer of toastTimers.current.values()) clearTimeout(timer);
    toastTimers.current.clear();
  }, []);

  function toggleSidebar() {
    setSidebarCollapsed(previous => {
      const next = !previous;
      try { localStorage.setItem(sidebarKey, String(next)); } catch { /* optional */ }
      return next;
    });
  }

  function navigate(key) {
    if (inventoryBusy || key === tab) return;
    if (tab === 'inventory' && inventoryDirty) {
      setDialog({
        title: 'Cambios sin guardar en inventario',
        description: 'Hay modificaciones pendientes en el inventario. Si sales ahora, se descartarán sin guardarse.',
        confirmLabel: 'Descartar y salir',
        cancelLabel: 'Seguir editando',
        tone: 'danger',
        onConfirm: () => {
          setDialog(null);
          setInventoryDirty(false);
          setTab(key);
          setError('');
        },
      });
      return;
    }
    setInventoryDirty(false);
    setTab(key);
    setError('');
  }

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
      const [me, tree, history] = await Promise.all([api.me(), api.inventory(), api.reviews()]);
      const todayStr = localDate();
      const baseDraft = createDraft(tree);
      setAuthUser(me);
      setAuthBlocked(null);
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
    } catch (failure) {
      if (blockOnAuthFailure(failure)) return;
      setError(failure.message);
    } finally {
      setLoading(false);
    }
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

  /** Records an access failure without touching the operator's saved local draft. */
  function blockOnAuthFailure(failure) {
    if (!AUTH_BLOCK_STATUSES.includes(failure?.status)) return false;
    setAuthBlocked({ status: failure.status, message: failure.message });
    return true;
  }

  async function openReport(id) {
    setBusy(true);
    setError('');
    try {
      setReport(await api.review(id));
      setTab('report');
    } catch (failure) {
      if (blockOnAuthFailure(failure)) return;
      setError(failure.message);
      notify('error', 'No se pudo abrir el reporte', failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function printReview(id) {
    if (report?.id === id) { setPrintTarget(report); return; }
    setBusy(true);
    setError('');
    try {
      const loaded = await api.review(id);
      setReport(loaded);
      setPrintTarget(loaded);
    } catch (failure) {
      if (blockOnAuthFailure(failure)) return;
      setError(failure.message);
      notify('error', 'No se pudo preparar la impresión', failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function refreshHistory() {
    setBusy(true);
    setError('');
    try {
      const history = await api.reviews();
      setReviews(history.reviews);
      await latestFailures(history.reviews);
      setTab('history');
      notify('info', 'Historial actualizado');
    } catch (failure) {
      if (blockOnAuthFailure(failure)) return;
      setError(failure.message);
      notify('error', 'Error al actualizar historial', failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function commitValidation() {
    setDialog(null);
    setBusy(true);
    setError('');
    try {
      const saved = await api.saveReview(reviewPayload(draft, date, responsible));
      clearSavedDraft(optionalStorage(), date);
      setDraftRestored(false);
      setDraft(previous => ({ ...previous, confirmed: true }));
      setReport(saved);
      const totals = summarize(saved.entries);
      const nextReviews = [{
        id: saved.id,
        reviewDate: saved.reviewDate,
        responsible: saved.responsible,
        createdAt: saved.createdAt,
        total: totals.total,
        failures: totals.failures,
      }, ...reviews.filter(item => item.id !== saved.id)];
      setReviews(nextReviews);
      void latestFailures([saved, ...reviews.filter(item => item.id !== saved.id)]);
      setTab('report');
      notify('success', 'Revisión validada y guardada', `Registro inmutable del ${saved.reviewDate}.`);
    } catch (failure) {
      if (blockOnAuthFailure(failure)) return;
      setDuplicate(failure.status === 409);
      const message = failure.status === 409
        ? `${failure.message} La captura no se guardó. Consulta el historial o recarga el inventario antes de intentar nuevamente.`
        : `${failure.message} La captura sigue pendiente; no se confirmó el guardado.`;
      setError(message);
      notify('error', 'No se pudo validar la revisión', failure.message);
    } finally {
      setBusy(false);
    }
  }

  function validate(event) {
    event.preventDefault();
    if (!responsible.trim() || !draft?.entries?.length || duplicate) return;
    // Validation is irreversible: confirm the summary before touching the API.
    setDialog({
      title: 'Confirmar validación definitiva',
      description: validationSummaryMessage(draft, date, responsible),
      confirmLabel: 'Validar y guardar',
      cancelLabel: 'Seguir revisando',
      tone: 'primary',
      onConfirm: () => { void commitValidation(); },
    });
  }

  const existing = reviews.find(item => item.reviewDate === date);
  const validated = draft?.confirmed || existing || duplicate;

  /** Discards the restored local draft and starts again from the active inventory. */
  function discardDraft() {
    clearSavedDraft(optionalStorage(), date);
    setDraft(inventory ? createDraft(inventory) : null);
    setDraftRestored(false);
    notify('info', 'Borrador local descartado', 'Se restablecieron las cámaras a OK provisional.');
  }

  function requestReloadOnConflict() {
    setDialog({
      title: 'Recargar inventario y captura',
      description: 'Se descartará la captura pendiente actual para recargar el inventario y el historial desde el servidor. ¿Deseas continuar?',
      confirmLabel: 'Recargar ahora',
      cancelLabel: 'Cancelar',
      tone: 'danger',
      onConfirm: () => {
        setDialog(null);
        clearSavedDraft(optionalStorage(), date);
        void load();
      },
    });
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

  if (authBlocked) {
    return <AccessScreen blocked={authBlocked} onRetry={load} />;
  }

  return (
    <>
      <div className="app-shell saas-layout" data-sidebar-collapsed={sidebarCollapsed ? 'true' : 'false'}>
        <Sidebar
          tab={tab}
          collapsed={sidebarCollapsed}
          mobileOpen={mobileMenuOpen}
          onToggleCollapse={toggleSidebar}
          onOpenMobile={() => setMobileMenuOpen(true)}
          onCloseMobile={() => setMobileMenuOpen(false)}
          onNavigate={navigate}
          disabled={busy || loading || inventoryBusy}
          busy={busy}
          duplicate={duplicate}
          validated={Boolean(validated)}
          existing={existing}
          responsible={responsible}
          missedThisMonth={missedThisMonth}
          validatedThisMonth={validatedThisMonth}
          reviewsCount={reviews.length}
          activeCameras={activeCameras}
          onPrintToday={() => existing && printReview(existing.id)}
          authUser={authUser}
        />

        <div className="saas-workspace">
          <main id="main-content" className="main-content space-y-5">
            {error && (
              <div
                role="alert"
                className="rounded-[12px] border border-red-200 bg-red-50 p-4 text-sm text-red-800"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                  <div className="space-y-2.5">
                    <p className="m-0 font-medium">{error}</p>
                    {duplicate && (
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" size="sm" disabled={busy} onClick={refreshHistory}>
                          Consultar historial
                        </Button>
                        <Button variant="dangerOutline" size="sm" disabled={busy} onClick={requestReloadOnConflict}>
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Recargar inventario y captura</span>
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {loading ? (
              <DashboardSkeleton />
            ) : !inventory ? (
              <EmptyState
                icon={WifiOff}
                title="No se pudo conectar con el servidor"
                description="No se ha cargado ni guardado información local de revisiones."
                action={
                  <Button variant="primary" onClick={load}>
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    <span>Reintentar</span>
                  </Button>
                }
              />
            ) : (
              <>
                {tab === 'inventory' && (
                  <Inventory
                    inventory={inventory}
                    onDirtyChange={setInventoryDirty}
                    onBusyChange={setInventoryBusy}
                    onNotify={notify}
                    onAuthError={blockOnAuthFailure}
                    onSaved={tree => {
                      setInventory(tree);
                      setDraft(createDraft(tree));
                      setDate(localDate());
                      setDuplicate(false);
                      clearSavedDraft(optionalStorage(), date);
                      setDraftRestored(false);
                      notify('success', 'Inventario guardado', 'La captura del día se actualizó con el inventario vigente.');
                    }}
                  />
                )}

                {tab === 'capture' && (
                  <Capture
                    draft={draft}
                    date={date}
                    responsible={responsible}
                    filter={filter}
                    setFilter={setFilter}
                    setDraft={setDraft}
                    remember={remember}
                    validate={validate}
                    busy={busy}
                    validated={validated}
                    existing={existing}
                    duplicate={duplicate}
                    storageWarning={storageWarning}
                    openReport={openReport}
                    recurrentFailures={recurrentFailures}
                    onPrintReview={printReview}
                    configure={() => navigate('inventory')}
                    draftRestored={draftRestored}
                    onDiscardDraft={discardDraft}
                    onNotify={notify}
                  />
                )}

                {tab === 'calendar' && (
                  <Calendar
                    reviews={reviews}
                    todayDate={today}
                    initialDate={`${today.slice(0, 7)}-01`}
                    onOpenReview={openReport}
                    onPrintReview={printReview}
                    onGoToCapture={() => navigate('capture')}
                  />
                )}

                {tab === 'history' && (
                  <History
                    reviews={reviews}
                    filteredReviews={filteredReviews}
                    months={months}
                    query={historyQuery}
                    month={historyMonth}
                    onlyFailures={historyOnlyFailures}
                    busy={busy}
                    onQueryChange={setHistoryQuery}
                    onMonthChange={setHistoryMonth}
                    onToggleOnlyFailures={() => setHistoryOnlyFailures(previous => !previous)}
                    onClearFilters={() => {
                      setHistoryQuery('');
                      setHistoryMonth('');
                      setHistoryOnlyFailures(false);
                    }}
                    onRefresh={refreshHistory}
                    onExportCsv={() => {
                      downloadCsv('bitacora-historial.csv', reviewsToCsv(filteredReviews));
                      notify('info', 'CSV exportado', 'Se descargó bitacora-historial.csv.');
                    }}
                    onOpenReport={openReport}
                    onPrintReview={printReview}
                  />
                )}

                {tab === 'report' && report && (
                  <div className="space-y-4">
                    <PageHeader
                      title="Reporte validado"
                      description={`Registro diario inmutable correspondiente al ${report.reviewDate}.`}
                      badge={<Badge tone="ok" dot>Inmutable</Badge>}
                      actions={
                        <>
                          <Button variant="secondary" onClick={() => navigate('history')}>
                            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                            <span>Volver al historial</span>
                          </Button>
                          <Button
                            variant="secondary"
                            onClick={() => {
                              downloadCsv(`bitacora-${report.reviewDate}.csv`, reportToCsv(report));
                              notify('info', 'CSV exportado', `Se descargó bitacora-${report.reviewDate}.csv.`);
                            }}
                          >
                            <Download className="h-4 w-4" aria-hidden="true" />
                            <span>Exportar CSV</span>
                          </Button>
                          <Button variant="primary" onClick={() => window.print()}>
                            <Printer className="h-4 w-4" aria-hidden="true" />
                            <span>Imprimir / Guardar PDF</span>
                          </Button>
                        </>
                      }
                    />
                    <Report review={report} />
                  </div>
                )}
              </>
            )}
          </main>
        </div>
      </div>

      <ToastViewport toasts={toasts} onDismiss={dismissToast} />

      <ConfirmDialog
        open={Boolean(dialog)}
        title={dialog?.title || ''}
        description={dialog?.description || ''}
        confirmLabel={dialog?.confirmLabel}
        cancelLabel={dialog?.cancelLabel}
        tone={dialog?.tone}
        busy={busy}
        onConfirm={() => dialog?.onConfirm?.()}
        onCancel={() => setDialog(null)}
      />

      <div className="print-surface">
        {printTarget ? (
          <Report review={printTarget} />
        ) : tab === 'report' && report ? (
          <Report review={report} />
        ) : (
          <p>Abre un reporte validado desde el historial para imprimir. La captura pendiente no es un reporte.</p>
        )}
      </div>
    </>
  );
}

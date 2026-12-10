import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileText,
  MapPin,
  Printer,
  Search,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import { groupEntries, isReviewDay, summarize } from './domain.mjs';
import { formatDate, selectStatus } from './ux.mjs';
import { QUICK_FAILURE_REASONS, filterCaptureEntries, hasFailureReason, markNvrStatus, toggleFailureReason } from './control.mjs';
import PageHeader from './components/ui/PageHeader.jsx';
import Button from './components/ui/Button.jsx';
import Badge from './components/ui/Badge.jsx';
import { Card, StatCard } from './components/ui/Card.jsx';
import EmptyState from './components/ui/EmptyState.jsx';
import ConfirmDialog from './components/ui/ConfirmDialog.jsx';
import IpCopyButton from './components/ui/IpCopyButton.jsx';
import Tooltip from './components/ui/Tooltip.jsx';

const counted = (count, singular, plural) => `${count} ${count === 1 ? singular : plural}`;
const NVR_FAILURE_NOTE = 'NVR sin conexión';

function FailureNote({ entry, setDraft, focusOnMount }) {
  const input = useRef(null);
  useEffect(() => { if (focusOnMount) input.current?.focus(); }, []);
  return <div className="mt-2 space-y-2 rounded-[10px] border border-red-100 bg-red-50/50 p-2.5">
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Motivos rápidos de ${entry.cameraName}`}>
      {QUICK_FAILURE_REASONS.map(reason => <button key={reason} type="button" className="chip"
        aria-pressed={hasFailureReason(entry.observation, reason)}
        onClick={() => setDraft(previous => ({ ...previous, confirmed: false, entries: previous.entries.map(item =>
          item.cameraId === entry.cameraId ? { ...item, observation: toggleFailureReason(item.observation, reason) } : item) }))}>
        {reason}
      </button>)}
    </div>
    <div className="space-y-1">
      <label className="block text-xs font-medium text-slate-600" htmlFor={`observation-${entry.cameraId}`}>
        Observación · {entry.cameraName} <span className="font-normal text-slate-500">(opcional)</span>
      </label>
      <textarea id={`observation-${entry.cameraId}`} ref={input} rows={2} maxLength={500} value={entry.observation}
        className="ui-textarea"
        placeholder="Describe brevemente la incidencia"
        onChange={event => setDraft(previous => ({ ...previous, confirmed: false, entries: previous.entries.map(item => item.cameraId === entry.cameraId ? { ...item, observation: event.target.value } : item) }))} />
    </div>
  </div>;
}

export default function Capture({ draft, date, responsible, filter, setFilter, setDraft, remember, validate,
  busy, validated, existing, duplicate, storageWarning, openReport, configure, recurrentFailures = {}, onPrintReview,
  initialSearch = '', draftRestored = false, onDiscardDraft, onNotify }) {
  const totals = summarize(draft.entries);
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [collapsedBuildings, setCollapsedBuildings] = useState(() => new Set());
  const [bulkTarget, setBulkTarget] = useState(null);
  const groups = groupEntries(filterCaptureEntries(draft.entries, { filter, query: searchQuery }));
  const searching = Boolean(searchQuery.trim());
  const newlyFailed = useRef(null);
  useEffect(() => { newlyFailed.current = null; });
  const locked = busy || Boolean(validated);
  const canValidate = Boolean(responsible.trim()) && !locked;

  function choose(entry, status) {
    if (entry.status === status) return;
    newlyFailed.current = status === 'failure' ? entry.cameraId : null;
    setDraft(previous => selectStatus(previous, entry.cameraId, status));
  }

  function toggleBuilding(id) {
    setCollapsedBuildings(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Bulk NVR changes are destructive in scope: the dialog confirms before applying.
  function applyBulkNvr() {
    if (!bulkTarget) return;
    const cameras = counted(bulkTarget.count, 'cámara', 'cámaras');
    setDraft(previous => markNvrStatus(previous, bulkTarget.nvrId, bulkTarget.allFailed ? 'ok' : 'failure'));
    if (bulkTarget.allFailed) {
      onNotify?.('success', `NVR ${bulkTarget.nvrName} restaurado a OK provisional`,
        `${cameras} quedaron en OK provisional.`);
    } else {
      onNotify?.('info', `Falla aplicada en todo el NVR ${bulkTarget.nvrName}`,
        `${cameras} marcadas como falla provisional con la observación «${NVR_FAILURE_NOTE}».`);
    }
    setBulkTarget(null);
  }

  const statusBadge = duplicate
    ? <Badge tone="danger" icon={<AlertTriangle className="h-3 w-3" aria-hidden="true" />}>Conflicto · sin guardar</Badge>
    : validated
      ? <Badge tone="ok" icon={<ShieldCheck className="h-3 w-3" aria-hidden="true" />}>Fecha ya validada</Badge>
      : <Badge tone="warn" icon={<Clock className="h-3 w-3" aria-hidden="true" />}>Pendiente · sin confirmar</Badge>;

  return <section className="capture space-y-4">
    <PageHeader
      title="Revisión del día"
      description={`${formatDate(date)}${isReviewDay() ? ' · Día de revisión' : ' · Rutina L·Mi·V'}`}
      badge={statusBadge}
    />

    {existing ? (
      <Card className="space-y-4 p-5" aria-label="Revisión validada de esta fecha">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-green-200 bg-green-50 text-green-700">
            <ShieldCheck className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <div className="min-w-0 space-y-1">
            <h2 className="m-0 text-base font-semibold text-slate-900">Ya existe una revisión para esta fecha</h2>
            <p className="m-0 text-sm text-slate-600">
              Las revisiones validadas no se sobrescriben. Responsable: <strong className="font-semibold text-slate-900">{existing.responsible}</strong>.
            </p>
            <p className="m-0 text-xs text-slate-500">
              Registro inmutable: la captura de este día queda cerrada y solo puede consultarse o imprimirse.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" disabled={busy} onClick={() => openReport(existing.id)}>
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span>Abrir reporte diario</span>
          </Button>
          {onPrintReview && (
            <Button variant="secondary" disabled={busy} onClick={() => onPrintReview(existing.id)}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              <span>Imprimir bitácora de hoy</span>
            </Button>
          )}
        </div>
      </Card>
    ) : !totals.total ? (
      <EmptyState
        icon={Video}
        title="Aún no hay cámaras activas"
        description="Configura el inventario antes de iniciar una revisión."
        action={<Button variant="primary" onClick={configure}>
          <Video className="h-4 w-4" aria-hidden="true" />
          <span>Configurar inventario</span>
        </Button>}
      />
    ) : (
      <>
        <form onSubmit={validate} className="space-y-4">
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Resumen de toda la revisión">
            <StatCard label={totals.total === 1 ? 'Cámara' : 'Cámaras'} value={totals.total} icon={Video} tone="neutral" />
            <StatCard label="OK provisional" value={totals.ok} icon={CheckCircle2} tone={totals.ok > 0 ? 'ok' : 'neutral'} />
            <StatCard label={totals.failures === 1 ? 'Falla' : 'Fallas'} value={totals.failures} icon={AlertTriangle}
              tone={totals.failures > 0 ? 'danger' : 'neutral'} />
          </section>

          <Card className="px-4 py-3" aria-label="Estado provisional de la revisión">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="m-0 text-xs font-semibold text-slate-700">
                {`Estado provisional · ${totals.ok} OK provisional · ${counted(totals.failures, 'falla', 'fallas')}`}
              </p>
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Sin confirmar hasta validar</span>
            </div>
            <div aria-hidden="true" className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <span className="block h-full bg-green-500" style={{ flexGrow: totals.ok }} />
              <span className="block h-full bg-red-500" style={{ flexGrow: totals.failures }} />
            </div>
          </Card>

          <Card className="p-3.5" aria-label="Filtrar y buscar cámaras">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="segmented" role="group" aria-label="Filtrar cámaras">
                {[['all', `Todos · ${totals.total}`], ['failures', `Solo fallas · ${totals.failures}`]].map(([key, label]) =>
                  <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
              </div>
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div className="relative min-w-0 sm:w-72">
                  <label className="sr-only" htmlFor="capture-search">Buscar cámara</label>
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input id="capture-search" type="search" value={searchQuery} autoComplete="off"
                    className="ui-input pl-9 pr-9"
                    placeholder="Buscar cámara, IP, ubicación, NVR o edificio…" disabled={locked}
                    onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}
                    onChange={event => setSearchQuery(event.target.value)} />
                  {searching && (
                    <Tooltip content="Limpiar búsqueda" className="absolute right-2 top-1/2 -translate-y-1/2">
                      <button type="button" aria-label="Limpiar búsqueda" onClick={() => setSearchQuery('')}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer">
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </Tooltip>
                  )}
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
                  <span className="shrink-0">Responsable</span>
                  <input required maxLength={120} autoComplete="name" value={responsible} disabled={locked}
                    className="ui-input sm:w-52"
                    onChange={event => remember(event.target.value)} placeholder="Nombre y apellido" />
                </label>
              </div>
            </div>
          </Card>

          {storageWarning && <p role="status" className="rounded-[10px] border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm font-medium text-amber-900">El navegador no permite recordar tu nombre. Puedes continuar sin guardarlo localmente.</p>}
          {draftRestored && !validated && <div className="draft-restored-banner" role="status">
            <span>Se recuperó tu borrador local de hoy.</span>
            <Button variant="secondary" size="sm" onClick={() => onDiscardDraft?.()}>Descartar borrador</Button>
          </div>}
          {groups.length > 1 && <nav className="flex flex-wrap items-center gap-2" aria-label="Ir a ubicación">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ir a</span>
            </span>
            {groups.map((building, index) => <a key={building.id} href={`#location-${index}`}
              className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-[#1D4ED8]">
              {building.name}
            </a>)}
          </nav>}
          {!groups.length && !searching && <EmptyState
            role="status"
            icon={CheckCircle2}
            title="Sin fallas provisionales"
            description="No hay fallas registradas. Usa Todos para seguir revisando."
            action={<Button variant="secondary" onClick={() => setFilter('all')}>Ver todas las cámaras</Button>}
          />}
          {!groups.length && searching && <EmptyState
            role="status"
            icon={Search}
            title="No hay cámaras que coincidan con la búsqueda."
            description="Prueba con otro nombre de cámara, IP, ubicación, NVR o edificio."
            action={<Button variant="secondary" onClick={() => setSearchQuery('')}>Limpiar búsqueda</Button>}
          />}
          <fieldset disabled={locked} className="space-y-3">
            <legend className="sr-only">Estados provisionales de cámaras</legend>
            {groups.map((building, index) => {
              const buildingFailures = building.nvrs.reduce((sum, nvr) =>
                sum + nvr.entries.filter(entry => entry.status === 'failure').length, 0);
              const buildingVisible = building.nvrs.reduce((sum, nvr) => sum + nvr.entries.length, 0);
              // Search hits are never hidden: an active search always expands its buildings.
              const collapsed = !searching && collapsedBuildings.has(building.id);
              return <section id={`location-${index}`} key={building.id} className="scroll-mt-24">
                <Card className="overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-3 py-2">
                    <button type="button" className="building-toggle" aria-expanded={!collapsed}
                      aria-controls={`building-body-${index}`} onClick={() => toggleBuilding(building.id)}>
                      <span aria-hidden="true" className={`building-chevron${collapsed ? ' building-chevron-collapsed' : ''}`}>
                        <ChevronDown className="h-4 w-4" strokeWidth={2.2} />
                      </span>
                      <h2 className="m-0 text-sm font-semibold text-slate-900">{building.name}</h2>
                    </button>
                    <div className="building-badges">
                      {buildingFailures > 0 && <span className="pill-count pill-danger">{counted(buildingFailures, 'falla', 'fallas')}</span>}
                      <span className="text-xs font-medium text-slate-500">{counted(buildingVisible, 'visible', 'visibles')}</span>
                    </div>
                  </div>
                  <div id={`building-body-${index}`} hidden={collapsed}>
                    {building.nvrs.map(nvr => {
                      const nvrEntries = draft.entries.filter(entry => entry.nvrId === nvr.id);
                      const allFailed = nvrEntries.length > 0 && nvrEntries.every(entry => entry.status === 'failure');
                      return <section key={nvr.id} className="border-t border-slate-200 first:border-t-0">
                        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                          <h3 className="m-0 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{nvr.name}</h3>
                          <div className="nvr-heading-meta">
                            <span className="text-xs font-medium text-slate-500">{counted(nvr.entries.length, 'cámara visible', 'cámaras visibles')}</span>
                            <button type="button" className={`nvr-bulk-btn${allFailed ? ' nvr-bulk-restore' : ''}`}
                              aria-label={allFailed ? `Restaurar NVR ${nvr.name} a OK` : `Marcar falla en todo el NVR ${nvr.name}`}
                              onClick={() => setBulkTarget({ nvrId: nvr.id, nvrName: nvr.name, count: nvrEntries.length, allFailed })}>
                              {allFailed
                                ? <>
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Restaurar NVR a OK</span>
                                </>
                                : <>
                                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Falla en todo el NVR</span>
                                </>}
                            </button>
                          </div>
                        </div>
                        <div className="camera-grid">
                          {nvr.entries.map(entry => <div key={entry.cameraId}
                            className={`camera-item px-3 py-2.5${entry.status === 'failure' ? ' camera-item-failure' : ''}`}>
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                              <div className="min-w-0">
                                <strong className="block truncate text-sm font-semibold text-slate-900">{entry.cameraName}</strong>
                                {(entry.cameraIp || entry.cameraLocation) && <div className="camera-meta">
                                  {entry.cameraIp && <IpCopyButton ip={entry.cameraIp} />}
                                  {entry.cameraLocation && <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                                    <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span>{entry.cameraLocation}</span>
                                  </span>}
                                </div>}
                                {entry.status === 'failure' && <small className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-red-700">
                                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                  <span>Falla provisional</span>
                                </small>}
                                {recurrentFailures[entry.cameraId] && <div className="mt-2 rounded-[8px] border border-amber-200 bg-amber-50 px-2.5 py-2">
                                  <p className="m-0 text-xs font-semibold text-amber-900">
                                    {`Reincidencia · falló el ${formatDate(recurrentFailures[entry.cameraId].reviewDate)}`}
                                  </p>
                                  {recurrentFailures[entry.cameraId].observation && <p className="m-0 mt-0.5 text-xs leading-relaxed text-amber-800">
                                    {recurrentFailures[entry.cameraId].observation}
                                  </p>}
                                </div>}
                              </div>
                              <div className="segmented status-choices shrink-0" role="group" aria-label={`Estado de ${entry.cameraName}`}>
                                {[['ok', 'OK'], ['failure', 'Falla']].map(([status, label]) => <button key={status} type="button" className={status}
                                  aria-pressed={entry.status === status} onClick={() => choose(entry, status)}>
                                  {status === 'ok'
                                    ? <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                    : <X className="h-3.5 w-3.5" aria-hidden="true" />}
                                  <span>{label}</span>
                                </button>)}
                              </div>
                            </div>
                            {entry.status === 'failure' && <FailureNote entry={entry} setDraft={setDraft} focusOnMount={newlyFailed.current === entry.cameraId} />}
                          </div>)}
                        </div>
                      </section>;
                    })}
                  </div>
                </Card>
              </section>;
            })}
          </fieldset>

          <footer className="actionbar" aria-label="Validar revisión completa">
            <div className="min-w-0">
              <strong className="block text-sm font-semibold tabular-nums text-slate-900">
                {`${counted(totals.total, 'cámara', 'cámaras')} · ${counted(totals.failures, 'falla', 'fallas')}`}
              </strong>
              <p className="m-0 text-xs text-slate-500">Sin guardar · incluye todas las ubicaciones. No podrá editarse después.</p>
              {!responsible.trim() && !validated && !busy && <p className="actionbar-hint" role="status">Ingresa tu nombre en Responsable para habilitar la validación.</p>}
            </div>
            <div className="actionbar-actions">
              <Button variant="primary" type="submit" disabled={!canValidate}>
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>{busy ? 'Guardando…' : 'Validar y guardar revisión'}</span>
              </Button>
            </div>
          </footer>
        </form>

        <ConfirmDialog
          open={Boolean(bulkTarget)}
          tone={bulkTarget?.allFailed ? 'primary' : 'danger'}
          title={bulkTarget?.allFailed
            ? `Restaurar el NVR ${bulkTarget.nvrName} a OK provisional`
            : `Marcar falla en todo el NVR ${bulkTarget?.nvrName}`}
          description={bulkTarget ? (bulkTarget.allFailed
            ? `Se restaurarán ${counted(bulkTarget.count, 'cámara', 'cámaras')} del NVR ${bulkTarget.nvrName} a OK provisional y se borrarán sus observaciones. Solo afecta la revisión de hoy.`
            : `Se marcarán ${counted(bulkTarget.count, 'cámara', 'cámaras')} del NVR ${bulkTarget.nvrName} como falla provisional con la observación «${NVR_FAILURE_NOTE}». Podrás ajustar cada cámara después.`) : ''}
          confirmLabel={bulkTarget?.allFailed ? 'Restaurar NVR a OK' : 'Marcar falla en todo el NVR'}
          cancelLabel="Cancelar"
          onCancel={() => setBulkTarget(null)}
          onConfirm={applyBulkNvr}
        />
      </>
    )}
  </section>;
}

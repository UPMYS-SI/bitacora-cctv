import { useEffect, useRef, useState } from 'react';
import { groupEntries, isReviewDay, summarize } from './domain.mjs';
import { formatDate, selectStatus } from './ux.mjs';
import { QUICK_FAILURE_REASONS, filterCaptureEntries, hasFailureReason, markNvrStatus, toggleFailureReason } from './control.mjs';

const counted = (count, singular, plural) => `${count} ${count === 1 ? singular : plural}`;
const COPIED_RECOVERY_MS = 1600;

/** One-click copy affordance for a camera IP: shows the IP itself and confirms a copy. */
function IpButton({ ip }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  async function copy() {
    try {
      await navigator.clipboard?.writeText(ip);
    } catch {
      // Clipboard access is optional: the IP stays visible for manual copying.
    }
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_RECOVERY_MS);
  }

  return <button type="button" title={`Copiar IP ${ip}`}
    className={`ip-chip-btn${copied ? ' ip-chip-copied' : ''}`}
    aria-label={`Copiar IP ${ip}`} onClick={copy}>{copied ? 'Copiada' : ip}</button>;
}

function FailureNote({ entry, setDraft, focusOnMount }) {
  const input = useRef(null);
  useEffect(() => { if (focusOnMount) input.current?.focus(); }, []);
  return <div className="observation">
    <div className="quick-failures" role="group" aria-label={`Motivos rápidos de ${entry.cameraName}`}>
      {QUICK_FAILURE_REASONS.map(reason => <button key={reason} type="button" className="chip"
        aria-pressed={hasFailureReason(entry.observation, reason)}
        onClick={() => setDraft(previous => ({ ...previous, confirmed: false, entries: previous.entries.map(item =>
          item.cameraId === entry.cameraId ? { ...item, observation: toggleFailureReason(item.observation, reason) } : item) }))}>
        {reason}
      </button>)}
    </div>
    <label className="observation-label" htmlFor={`observation-${entry.cameraId}`}>
      Observación · {entry.cameraName} <span>(opcional)</span>
    </label>
    <textarea id={`observation-${entry.cameraId}`} ref={input} rows={2} maxLength={500} value={entry.observation}
      placeholder="Describe brevemente la incidencia"
      onChange={event => setDraft(previous => ({ ...previous, confirmed: false, entries: previous.entries.map(item => item.cameraId === entry.cameraId ? { ...item, observation: event.target.value } : item) }))} />
  </div>;
}

export default function Capture({ draft, date, responsible, filter, setFilter, setDraft, remember, validate,
  busy, validated, existing, duplicate, storageWarning, openReport, configure, recurrentFailures = {}, onPrintReview,
  initialSearch = '', draftRestored = false, onDiscardDraft }) {
  const totals = summarize(draft.entries);
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [collapsedBuildings, setCollapsedBuildings] = useState(() => new Set());
  const groups = groupEntries(filterCaptureEntries(draft.entries, { filter, query: searchQuery }));
  const searching = Boolean(searchQuery.trim());
  const newlyFailed = useRef(null);
  useEffect(() => { newlyFailed.current = null; });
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
  return <section className="capture space-y-4">
    <div className="hero">
      <div>
        <h1>Revisión del día</h1>
        <p className="page-meta local-date">{formatDate(date)}{isReviewDay() ? ' · Día de revisión' : ' · Rutina L·Mi·V'}</p>
      </div>
      <span className={`badge ${duplicate ? 'pending' : validated ? 'validated' : 'pending'}`}>
        {duplicate ? 'Conflicto · sin guardar' : validated ? 'Fecha ya validada' : 'Pendiente · sin confirmar'}
      </span>
    </div>
    {existing ? <section className="panel space-y-3"><h2>Ya existe una revisión para esta fecha</h2>
      <p className="muted">Las revisiones validadas no se sobrescriben. Responsable: <strong>{existing.responsible}</strong>.</p>
      <div className="flex flex-wrap gap-2">
        <button className="primary" disabled={busy} onClick={() => openReport(existing.id)}>Abrir reporte diario</button>
        {onPrintReview && <button type="button" className="secondary" disabled={busy} onClick={() => onPrintReview(existing.id)}>Imprimir bitácora de hoy</button>}
      </div>
    </section>
      : !totals.total ? <section className="panel space-y-3"><h2>Aún no hay cámaras activas</h2><p className="muted">Configura el inventario antes de iniciar una revisión.</p>
        <button className="primary" onClick={configure}>Configurar inventario</button></section>
        : <form onSubmit={validate} className="space-y-4">
          <section className="daily-stats" aria-label="Resumen de toda la revisión">
            <div className="stat-card-neutral">
              <div className="stat-header"><span>{totals.total === 1 ? 'Cámara' : 'Cámaras'}</span></div>
              <strong>{totals.total}</strong>
            </div>
            <div className="stat-card-ok">
              <div className="stat-header"><span>OK provisional</span></div>
              <strong>{totals.ok}</strong>
            </div>
            <div className={totals.failures > 0 ? 'stat-card-danger' : 'stat-card-neutral'}>
              <div className="stat-header"><span>{totals.failures === 1 ? 'Falla' : 'Fallas'}</span></div>
              <strong>{totals.failures}</strong>
            </div>
          </section>
          <div className="capture-toolbar">
            <div className="segmented" aria-label="Filtrar cámaras">
              {[['all', `Todos · ${totals.total}`], ['failures', `Solo fallas · ${totals.failures}`]].map(([key, label]) =>
                <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
            </div>
            <div className="capture-tools">
              <div className="capture-search">
                <label className="sr-only" htmlFor="capture-search">Buscar cámara</label>
                <input id="capture-search" type="search" value={searchQuery} autoComplete="off"
                  placeholder="Buscar cámara, IP, ubicación, NVR o edificio…" disabled={busy || Boolean(validated)}
                  onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}
                  onChange={event => setSearchQuery(event.target.value)} />
                {searching && <button type="button" className="chip chip-clear" onClick={() => setSearchQuery('')}>Limpiar</button>}
              </div>
              <label className="responsible">Responsable<input required maxLength={120} autoComplete="name" value={responsible}
                onChange={event => remember(event.target.value)} placeholder="Nombre y apellido" disabled={busy || Boolean(validated)} /></label>
            </div>
          </div>
          {storageWarning && <p role="status" className="pending rounded-xl p-3 text-sm">El navegador no permite recordar tu nombre. Puedes continuar sin guardarlo localmente.</p>}
          {draftRestored && !validated && <div className="draft-restored-banner" role="status">
            <span>Se recuperó tu borrador local de hoy.</span>
            <button type="button" className="secondary" onClick={() => onDiscardDraft?.()}>Descartar borrador</button>
          </div>}
          {groups.length > 1 && <nav className="location-links" aria-label="Ir a ubicación"><span className="location-links-label">Ir a</span>
            {groups.map((building, index) => <a key={building.id} href={`#location-${index}`}>{building.name}</a>)}
          </nav>}
          {!groups.length && !searching && <p className="panel" role="status">No hay fallas registradas. Usa Todos para seguir revisando.</p>}
          {!groups.length && searching && <div className="panel space-y-2" role="status">
            <p><strong>No hay cámaras que coincidan con la búsqueda.</strong></p>
            <p className="muted">Prueba con otro nombre de cámara, IP, ubicación, NVR o edificio.</p>
            <button type="button" className="secondary" onClick={() => setSearchQuery('')}>Limpiar búsqueda</button>
          </div>}
          <fieldset disabled={busy || Boolean(validated)} className="space-y-4">
            <legend className="sr-only">Estados provisionales de cámaras</legend>
            {groups.map((building, index) => {
              const buildingFailures = building.nvrs.reduce((sum, nvr) =>
                sum + nvr.entries.filter(entry => entry.status === 'failure').length, 0);
              const buildingVisible = building.nvrs.reduce((sum, nvr) => sum + nvr.entries.length, 0);
              // Search hits are never hidden: an active search always expands its buildings.
              const collapsed = !searching && collapsedBuildings.has(building.id);
              return <section id={`location-${index}`} key={building.id} className="building">
                <div className="building-heading">
                  <button type="button" className="building-toggle" aria-expanded={!collapsed}
                    aria-controls={`building-body-${index}`} onClick={() => toggleBuilding(building.id)}>
                    <span aria-hidden="true" className={`building-chevron${collapsed ? ' building-chevron-collapsed' : ''}`} />
                    <h2>{building.name}</h2>
                  </button>
                  <div className="building-badges">
                    {buildingFailures > 0 && <span className="pill-count pill-danger">{counted(buildingFailures, 'falla', 'fallas')}</span>}
                    <span className="building-count">{counted(buildingVisible, 'visible', 'visibles')}</span>
                  </div>
                </div>
                <div id={`building-body-${index}`} hidden={collapsed}>
                  {building.nvrs.map(nvr => {
                    const nvrEntries = draft.entries.filter(entry => entry.nvrId === nvr.id);
                    const allFailed = nvrEntries.length > 0 && nvrEntries.every(entry => entry.status === 'failure');
                    return <section key={nvr.id}>
                      <div className="nvr-heading">
                        <h3 className="nvr-heading-title">{nvr.name}</h3>
                        <div className="nvr-heading-meta">
                          <span>{counted(nvr.entries.length, 'cámara visible', 'cámaras visibles')}</span>
                          <button type="button" className={`nvr-bulk-btn${allFailed ? ' nvr-bulk-restore' : ''}`}
                            aria-label={allFailed ? `Restaurar NVR ${nvr.name} a OK` : `Marcar falla en todo el NVR ${nvr.name}`}
                            onClick={() => setDraft(previous => markNvrStatus(previous, nvr.id, allFailed ? 'ok' : 'failure'))}>
                            {allFailed ? 'Restaurar NVR a OK' : 'Falla en todo el NVR'}
                          </button>
                        </div>
                      </div>
                      <div className="camera-grid">
                        {nvr.entries.map(entry => <div key={entry.cameraId} className={`camera-item ${entry.status === 'failure' ? 'camera-item-failure' : ''}`}>
                          <div className="camera-row">
                            <div className="camera-name">
                              <strong>{entry.cameraName}</strong>
                              {(entry.cameraIp || entry.cameraLocation) && <div className="camera-meta">
                                {entry.cameraIp && <IpButton ip={entry.cameraIp} />}
                                {entry.cameraLocation && <span className="camera-place">{entry.cameraLocation}</span>}
                              </div>}
                              {entry.status === 'failure' && <small className="camera-state-flag">Falla provisional</small>}
                              {recurrentFailures[entry.cameraId] && <span className="recurrence-note">
                                <strong>Reincidencia · falló el {formatDate(recurrentFailures[entry.cameraId].reviewDate)}</strong>
                                {recurrentFailures[entry.cameraId].observation && <span>{recurrentFailures[entry.cameraId].observation}</span>}
                              </span>}
                            </div>
                            <div className="segmented status-choices" role="group" aria-label={`Estado de ${entry.cameraName}`}>
                              {[['ok', '✓ OK'], ['failure', 'Falla']].map(([status, label]) => <button key={status} type="button" className={status}
                                aria-pressed={entry.status === status} onClick={() => choose(entry, status)}>{label}</button>)}
                            </div>
                          </div>
                          {entry.status === 'failure' && <FailureNote entry={entry} setDraft={setDraft} focusOnMount={newlyFailed.current === entry.cameraId} />}
                        </div>)}
                      </div>
                    </section>;
                  })}
                </div>
              </section>;
            })}
          </fieldset>
          <footer className="actionbar" aria-label="Validar revisión completa"><div><strong>{counted(totals.total, 'cámara', 'cámaras')} · {counted(totals.failures, 'falla', 'fallas')}</strong>
            <p className="muted">Sin guardar · incluye todas las ubicaciones. No podrá editarse después.</p>
            {!responsible.trim() && !validated && !busy && <p className="actionbar-hint" role="status">Ingresa tu nombre en Responsable para habilitar la validación.</p>}</div>
            <button className="primary" type="submit" disabled={busy || Boolean(validated) || !responsible.trim()}>{busy ? 'Guardando…' : 'Validar y guardar revisión'}</button>
          </footer>
        </form>}
  </section>;
}

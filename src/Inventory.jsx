import { useEffect, useRef, useState } from 'react';
import { api } from './api.mjs';

const newId = () => crypto.randomUUID();
const NAME_ERROR = 'Completa el nombre de todos los edificios, NVRs y cámaras antes de guardar.';
const COPIED_RECOVERY_MS = 1600;
export { NAME_ERROR };

function counting(cameras) {
  const active = cameras.filter(camera => camera.active).length;
  return { active, inactive: cameras.length - active, total: cameras.length };
}

function fold(value) {
  return typeof value === 'string'
    ? value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    : '';
}

function matches(query, fields) {
  const needle = fold(query).trim();
  if (!needle) return true;
  return fields.some(field => fold(field).includes(needle));
}

function emptyDraft() {
  return { prefix: 'Cámara', quantity: '4' };
}

const nvrLabel = (nvr, ni) => nvr.name || `Grabador ${ni + 1}`;
const buildingLabel = (building, bi) => building.name || `Edificio ${bi + 1}`;

/** Returns the view holding the first empty name, or null when every name is complete. */
export function missingNamesView(tree) {
  for (const building of tree.buildings) {
    if (!building.name.trim()) return 'infrastructure';
    for (const nvr of building.nvrs) {
      if (!nvr.name.trim()) return 'infrastructure';
      for (const camera of nvr.cameras) {
        if (!camera.name.trim()) return 'cameras';
      }
    }
  }
  return null;
}

/** Every node whose name is still empty, in table order, so the operator can finish them. */
function unnamedNodes(tree) {
  const found = [];
  for (const building of tree.buildings) {
    if (!building.name.trim()) found.push({ id: building.id, view: 'infrastructure' });
    for (const nvr of building.nvrs) {
      if (!nvr.name.trim()) found.push({ id: nvr.id, view: 'infrastructure' });
      for (const camera of nvr.cameras) {
        if (!camera.name.trim()) found.push({ id: camera.id, view: 'cameras' });
      }
    }
  }
  return found;
}

/** Institutional one-click copy affordance: shows the IP and confirms with a brief label. */
function IpButton({ ip }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  if (!ip) return <span className="inv-empty-val">—</span>;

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

export default function Inventory({ inventory, onSaved, onDirtyChange, onBusyChange, initialView, initialEditingIds = [] }) {
  const [tree, setTree] = useState(() => structuredClone(inventory));
  const [view, setView] = useState(() => initialView
    || (inventory.buildings.some(building => building.nvrs.length) ? 'cameras' : 'infrastructure'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [buildingQuery, setBuildingQuery] = useState('');
  const [cameraQuery, setCameraQuery] = useState('');
  const [buildingFilter, setBuildingFilter] = useState('');
  const [nvrFilter, setNvrFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [targetNvr, setTargetNvr] = useState('');
  const [targetBuilding, setTargetBuilding] = useState('');
  const [draft, setDraft] = useState(emptyDraft);
  const [editingIds, setEditingIds] = useState(() => new Set(initialEditingIds));
  const [focusId, setFocusId] = useState('');
  const dirty = JSON.stringify(tree) !== JSON.stringify(inventory);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, busy]);

  // Focus (and scroll to) the row that was just created or switched into edit mode.
  useEffect(() => {
    if (!focusId || typeof document === 'undefined') return;
    const value = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(focusId) : focusId;
    const target = document.querySelector(`[data-node-focus="${value}"]`);
    if (!target) return;
    target.scrollIntoView?.({ block: 'nearest' });
    if (typeof target.focus === 'function') target.focus();
    setFocusId('');
  }, [focusId, editingIds, view]);

  function change(update) {
    setTree(previous => {
      const next = structuredClone(previous);
      update(next);
      return next;
    });
    setSaved(false);
  }

  function optionalText(node, key, value) {
    if (value === '') delete node[key];
    else node[key] = value;
  }

  function editOptional(bi, ni, ci, key, value) {
    change(next => {
      const target = ci === undefined
        ? ni === undefined ? next.buildings[bi] : next.buildings[bi].nvrs[ni]
        : next.buildings[bi].nvrs[ni].cameras[ci];
      optionalText(target, key, value);
    });
  }

  function beginEdit(id) {
    setEditingIds(previous => {
      const next = new Set(previous);
      next.add(id);
      return next;
    });
    setFocusId(id);
  }

  function finishEdit(node) {
    if (!node.name.trim()) {
      setFocusId(node.id);
      return;
    }
    setEditingIds(previous => {
      const next = new Set(previous);
      next.delete(node.id);
      return next;
    });
  }

  const isEditing = node => editingIds.has(node.id) || !node.name.trim();

  const totalNvrs = tree.buildings.reduce((sum, building) => sum + building.nvrs.length, 0);
  const allCameras = tree.buildings.flatMap(building => building.nvrs.flatMap(nvr => nvr.cameras));
  const totals = counting(allCameras);
  const nvrOptions = tree.buildings.flatMap((building, bi) => building.nvrs.map((nvr, ni) => ({ building, nvr, bi, ni })));
  const activeTargetNvr = nvrOptions.some(option => option.nvr.id === targetNvr)
    ? targetNvr
    : nvrOptions[0]?.nvr.id || '';
  const activeTargetBuilding = tree.buildings.some(building => building.id === targetBuilding)
    ? targetBuilding
    : tree.buildings[0]?.id || '';

  /** Clears only the filters that would hide a camera of this NVR after creating it. */
  function revealCamera(buildingId, nvrId) {
    setCameraQuery('');
    setStatusFilter('all');
    setBuildingFilter(previous => (previous && previous !== buildingId ? '' : previous));
    setNvrFilter(previous => (previous && previous !== nvrId ? '' : previous));
  }

  function addBuilding() {
    const id = newId();
    setBuildingQuery('');
    change(next => { next.buildings.push({ id, name: '', nvrs: [] }); });
    beginEdit(id);
  }

  function addNvr(buildingId) {
    const target = buildingId || activeTargetBuilding;
    const index = tree.buildings.findIndex(building => building.id === target);
    if (index < 0) return;
    const id = newId();
    setBuildingQuery('');
    change(next => { next.buildings[index].nvrs.push({ id, name: '', cameras: [] }); });
    beginEdit(id);
  }

  function addCamera(nvrId) {
    for (const [bi, building] of tree.buildings.entries()) {
      const ni = building.nvrs.findIndex(nvr => nvr.id === nvrId);
      if (ni < 0) continue;
      const id = newId();
      revealCamera(building.id, nvrId);
      change(next => { next.buildings[bi].nvrs[ni].cameras.push({ id, name: '', active: true }); });
      setView('cameras');
      beginEdit(id);
      return;
    }
  }

  function quickAddCameras(nvrId) {
    const prefix = draft.prefix.trim() || 'Cámara';
    const quantity = Math.min(32, Math.max(1, Number.parseInt(draft.quantity, 10) || 1));
    for (const [bi, building] of tree.buildings.entries()) {
      const ni = building.nvrs.findIndex(nvr => nvr.id === nvrId);
      if (ni < 0) continue;
      const createdIds = Array.from({ length: quantity }, () => newId());
      change(next => {
        const target = next.buildings[bi].nvrs[ni];
        for (const id of createdIds) {
          const number = String(target.cameras.length + 1).padStart(2, '0');
          target.cameras.push({ id, name: `${prefix} ${number}`, active: true });
        }
      });
      revealCamera(building.id, nvrId);
      setView('cameras');
      // Quick add already names every camera, so only the first one is scrolled into view.
      if (createdIds[0]) setFocusId(createdIds[0]);
      return;
    }
  }

  function showCameras({ buildingId = '', nvrId = '' } = {}) {
    setBuildingFilter(buildingId);
    setNvrFilter(nvrId);
    setStatusFilter('all');
    setView('cameras');
  }

  function revealMissing(current, viewName) {
    const unnamed = unnamedNodes(current);
    setView(viewName);
    setBuildingQuery('');
    if (viewName === 'cameras') {
      setCameraQuery('');
      setBuildingFilter('');
      setNvrFilter('');
      setStatusFilter('all');
    }
    setEditingIds(previous => {
      const next = new Set(previous);
      for (const node of unnamed) next.add(node.id);
      return next;
    });
    if (unnamed[0]) setFocusId(unnamed[0].id);
  }

  function discard() {
    if (typeof window !== 'undefined' && !window.confirm('¿Descartar todos los cambios sin guardar del inventario?')) return;
    setTree(structuredClone(inventory));
    setEditingIds(new Set());
    setError('');
    setSaved(false);
  }

  async function save(event) {
    event.preventDefault();
    const missing = missingNamesView(tree);
    if (missing) {
      revealMissing(tree, missing);
      setError(NAME_ERROR);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const savedTree = await api.saveInventory(tree);
      setTree(savedTree);
      onSaved(savedTree);
      setSaved(true);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const visibleBuildings = tree.buildings.filter(building => {
    const fields = [building.name, building.location,
      ...building.nvrs.flatMap(nvr => [nvr.name, nvr.ip, nvr.location])];
    return matches(buildingQuery, fields);
  });
  const flattenedNvrs = tree.buildings.flatMap((building, bi) => building.nvrs.map((nvr, ni) => ({ building, nvr, bi, ni })));
  const visibleNvrs = flattenedNvrs.filter(({ building, nvr }) =>
    matches(buildingQuery, [nvr.name, nvr.ip, nvr.location, building.name, building.location]));
  const cameraRows = flattenedNvrs.flatMap(({ building, nvr, bi, ni }) =>
    nvr.cameras.map((camera, ci) => ({ building, nvr, camera, bi, ni, ci })));
  const visibleCameras = cameraRows.filter(({ building, nvr, camera }) =>
    (buildingFilter === '' || building.id === buildingFilter)
    && (nvrFilter === '' || nvr.id === nvrFilter)
    && (statusFilter === 'all' || (statusFilter === 'active' ? camera.active : !camera.active))
    && matches(cameraQuery, [camera.name, camera.ip, camera.location, nvr.name, building.name]));
  const filtersActive = Boolean(cameraQuery.trim() || buildingFilter || nvrFilter || statusFilter !== 'all');
  const filterNvrOptions = buildingFilter === ''
    ? nvrOptions
    : nvrOptions.filter(option => option.building.id === buildingFilter);

  function clearFilters() {
    setCameraQuery('');
    setBuildingFilter('');
    setNvrFilter('');
    setStatusFilter('all');
  }

  return <form onSubmit={save} className="space-y-4">
    <div className="hero">
      <h1>Inventario</h1>
      <span className="inv-summary">
        {tree.buildings.length} edif. · {totalNvrs} NVR · {totals.active} activas · {totals.inactive} {totals.inactive === 1 ? 'inactiva' : 'inactivas'}
      </span>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    {saved && <p role="status" className="success">Inventario guardado en el servidor.</p>}
    <div className="inv-view-bar">
      <div className="segmented" aria-label="Vistas de inventario">
        <button type="button" aria-pressed={view === 'infrastructure'}
          onClick={() => setView('infrastructure')}>Edificios y NVRs · {tree.buildings.length}/{totalNvrs}</button>
        <button type="button" aria-pressed={view === 'cameras'}
          onClick={() => setView('cameras')}>Cámaras · {totals.total}</button>
      </div>
    </div>
    <fieldset disabled={busy} className="space-y-4">
      {view === 'infrastructure' && <>
        <div className="inv-toolbar">
          <div className="capture-search">
            <label className="sr-only" htmlFor="inventory-search">Buscar en edificios y NVRs</label>
            <input id="inventory-search" type="search" autoComplete="off" value={buildingQuery}
              placeholder="Buscar edificio, NVR, IP o ubicación…"
              onChange={event => setBuildingQuery(event.target.value)} />
            {buildingQuery && <button type="button" className="chip chip-clear" onClick={() => setBuildingQuery('')}>Limpiar</button>}
          </div>
          <button type="button" className="primary" onClick={addBuilding}>+ Agregar edificio</button>
        </div>
        {!tree.buildings.length && <div className="panel space-y-2 py-8 text-center">
          <h2>Configura tu primera ubicación</h2>
          <p className="muted">Agrega un edificio y luego su NVR para comenzar a registrar cámaras.</p>
        </div>}
        {Boolean(tree.buildings.length) && <section className="data-table-card">
          <div className="inv-section-head">
            <h2>Edificios</h2>
            <span className="building-count">{tree.buildings.length} {tree.buildings.length === 1 ? 'edificio' : 'edificios'}</span>
          </div>
          <table className="inv-table">
            <thead><tr>
              <th>Edificio</th><th>Ubicación</th><th>NVRs</th><th>Cámaras</th><th className="text-right">Acciones</th>
            </tr></thead>
            <tbody>
              {!visibleBuildings.length && <tr><td colSpan={5} className="inv-empty-cell">Sin edificios que coincidan con la búsqueda.</td></tr>}
              {visibleBuildings.map(building => {
                const bi = tree.buildings.indexOf(building);
                const buildingCount = counting(building.nvrs.flatMap(nvr => nvr.cameras));
                const editing = isEditing(building);
                return <tr key={building.id} className={editing ? 'inv-row-editing' : undefined}>
                  <td>
                    {editing
                      ? <input aria-label={`Nombre del edificio ${bi + 1}`} required maxLength={120} value={building.name}
                        placeholder="Ej. Edificio Administrativo" data-node-focus={building.id}
                        onChange={event => change(next => { next.buildings[bi].name = event.target.value; })} />
                      : <strong className="inv-read-cell">{building.name}</strong>}
                  </td>
                  <td>
                    {editing
                      ? <input aria-label={`Ubicación del edificio ${bi + 1}`} maxLength={120} value={building.location || ''}
                        placeholder="Ej. Campus norte"
                        onChange={event => editOptional(bi, undefined, undefined, 'location', event.target.value)} />
                      : building.location
                        ? <span className="inv-read-cell">{building.location}</span>
                        : <span className="inv-empty-val">—</span>}
                  </td>
                  <td className="tabular-nums">{building.nvrs.length} {building.nvrs.length === 1 ? 'NVR' : 'NVRs'}</td>
                  <td className="tabular-nums whitespace-nowrap">{buildingCount.active}/{buildingCount.total} activas</td>
                  <td>
                    <div className="row-actions">
                      {editing
                        ? <button type="button" className="secondary inv-action" onClick={() => finishEdit(building)}>Listo</button>
                        : <button type="button" className="secondary inv-action" aria-label={`Editar edificio ${building.name}`}
                          onClick={() => beginEdit(building.id)}>Editar</button>}
                      <button type="button" className="secondary inv-action" onClick={() => addNvr(building.id)}>+ NVR</button>
                      <button type="button" className="secondary inv-action" onClick={() => showCameras({ buildingId: building.id })}>Ver cámaras</button>
                      <button type="button" className="danger-link" onClick={() => {
                        if (building.nvrs.length && !window.confirm(`¿Eliminar ${building.name || 'el edificio'} con ${building.nvrs.length} NVR y ${buildingCount.total} cámaras?`)) return;
                        change(next => { next.buildings.splice(bi, 1); });
                      }}>Eliminar edificio</button>
                    </div>
                  </td>
                </tr>;
              })}
            </tbody>
          </table>
        </section>}
        <section className="data-table-card">
          <div className="inv-section-head">
            <h2>NVRs / Grabadores</h2>
            <div className="inv-section-tools">
              {Boolean(tree.buildings.length) && <label className="inv-select-field">Edificio destino
                <select aria-label="Edificio destino para nuevos NVRs" value={activeTargetBuilding}
                  onChange={event => setTargetBuilding(event.target.value)}>
                  {tree.buildings.map((building, index) => <option key={building.id} value={building.id}>{building.name || `Edificio ${index + 1}`}</option>)}
                </select>
              </label>}
              <button type="button" className="secondary inv-action" disabled={!tree.buildings.length}
                onClick={() => addNvr()}>+ Agregar NVR</button>
            </div>
          </div>
          {!totalNvrs
            ? <p className="inv-empty">Sin NVRs registrados. Agrega un NVR a un edificio para continuar.</p>
            : <table className="inv-table">
              <thead><tr>
                <th>Edificio</th><th>NVR / Grabador</th><th>IP</th><th>Ubicación</th><th>Cámaras</th><th className="text-right">Acciones</th>
              </tr></thead>
              <tbody>
                {!visibleNvrs.length && <tr><td colSpan={6} className="inv-empty-cell">Sin NVRs que coincidan con la búsqueda.</td></tr>}
                {visibleNvrs.map(({ building, nvr, bi, ni }) => {
                  const nvrCount = counting(nvr.cameras);
                  const editing = isEditing(nvr);
                  return <tr key={nvr.id} className={editing ? 'inv-row-editing' : undefined}>
                    <td className="muted inv-cell-text">{buildingLabel(building, bi)}</td>
                    <td>
                      {editing
                        ? <input aria-label={`Nombre del NVR ${nvrLabel(nvr, ni)}`} required maxLength={120}
                          value={nvr.name} placeholder="Ej. NVR-Recepción" data-node-focus={nvr.id}
                          onChange={event => change(next => { next.buildings[bi].nvrs[ni].name = event.target.value; })} />
                        : <strong className="inv-read-cell">{nvrLabel(nvr, ni)}</strong>}
                    </td>
                    <td>
                      {editing
                        ? <input className="input-mono" aria-label={`IP del NVR ${nvrLabel(nvr, ni)}`}
                          maxLength={64} value={nvr.ip || ''} placeholder="192.168.1.10"
                          onChange={event => editOptional(bi, ni, undefined, 'ip', event.target.value)} />
                        : <IpButton ip={nvr.ip} />}
                    </td>
                    <td>
                      {editing
                        ? <input aria-label={`Ubicación del NVR ${nvrLabel(nvr, ni)}`}
                          maxLength={120} value={nvr.location || ''} placeholder="Rack / Site"
                          onChange={event => editOptional(bi, ni, undefined, 'location', event.target.value)} />
                        : nvr.location
                          ? <span className="inv-read-cell">{nvr.location}</span>
                          : <span className="inv-empty-val">—</span>}
                    </td>
                    <td className="tabular-nums whitespace-nowrap">{nvrCount.active}/{nvrCount.total} activas</td>
                    <td>
                      <div className="row-actions">
                        {editing
                          ? <button type="button" className="secondary inv-action" onClick={() => finishEdit(nvr)}>Listo</button>
                          : <button type="button" className="secondary inv-action" aria-label={`Editar NVR ${nvrLabel(nvr, ni)}`}
                            onClick={() => beginEdit(nvr.id)}>Editar</button>}
                        <button type="button" className="secondary inv-action"
                          onClick={() => showCameras({ buildingId: building.id, nvrId: nvr.id })}>Ver cámaras</button>
                        <button type="button" className="danger-link" onClick={() => {
                          if (nvr.cameras.length && !window.confirm(`¿Eliminar ${nvr.name || 'el NVR'} con ${nvr.cameras.length} cámaras?`)) return;
                          change(next => { next.buildings[bi].nvrs.splice(ni, 1); });
                        }}>Eliminar NVR</button>
                      </div>
                    </td>
                  </tr>;
                })}
              </tbody>
            </table>}
        </section>
      </>}
      {view === 'cameras' && <>
        {!totalNvrs
          ? <div className="panel space-y-3 py-8 text-center">
            <h2>Aún no hay NVRs configurados</h2>
            <p className="muted">Agrega un edificio y su NVR antes de registrar cámaras.</p>
            <button type="button" className="secondary" onClick={() => setView('infrastructure')}>Ir a Edificios y NVRs</button>
          </div>
          : <>
            <div className="inv-toolbar">
              <div className="capture-search">
                <label className="sr-only" htmlFor="inventory-camera-search">Buscar cámaras</label>
                <input id="inventory-camera-search" type="search" autoComplete="off" value={cameraQuery}
                  placeholder="Buscar cámara, IP, ubicación, NVR o edificio…"
                  onChange={event => setCameraQuery(event.target.value)} />
                {cameraQuery && <button type="button" className="chip chip-clear" onClick={() => setCameraQuery('')}>Limpiar</button>}
              </div>
              <div className="inv-filters">
                <label className="inv-select-field">Edificio
                  <select value={buildingFilter} onChange={event => { setBuildingFilter(event.target.value); setNvrFilter(''); }}>
                    <option value="">Todos los edificios</option>
                    {tree.buildings.map((building, index) => <option key={building.id} value={building.id}>{building.name || `Edificio ${index + 1}`}</option>)}
                  </select>
                </label>
                <label className="inv-select-field">NVR
                  <select value={nvrFilter} onChange={event => setNvrFilter(event.target.value)}>
                    <option value="">Todos los NVRs</option>
                    {filterNvrOptions.map(({ building, nvr, bi, ni }) => <option key={nvr.id} value={nvr.id}>
                      {nvrLabel(nvr, ni)}{buildingFilter === '' ? ` · ${buildingLabel(building, bi)}` : ''}
                    </option>)}
                  </select>
                </label>
                <label className="inv-select-field">Estado
                  <select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
                    <option value="all">Todas</option>
                    <option value="active">Activas</option>
                    <option value="inactive">Inactivas</option>
                  </select>
                </label>
              </div>
            </div>
            <div className="inv-create-bar" aria-label="Agregar cámaras">
              <label className="inv-select-field">NVR destino
                <select aria-label="NVR destino para nuevas cámaras" value={activeTargetNvr}
                  onChange={event => setTargetNvr(event.target.value)}>
                  {nvrOptions.map(({ building, nvr, bi, ni }) => <option key={nvr.id} value={nvr.id}>
                    {nvrLabel(nvr, ni)} · {buildingLabel(building, bi)}
                  </option>)}
                </select>
              </label>
              <button type="button" className="secondary" onClick={() => addCamera(activeTargetNvr)}>+ Agregar cámara</button>
              <label className="inv-quick-prefix">Prefijo
                <input aria-label="Prefijo de las cámaras nuevas" maxLength={60} value={draft.prefix}
                  placeholder="Cámara" onChange={event => setDraft(previous => ({ ...previous, prefix: event.target.value }))} />
              </label>
              <label className="inv-quick-quantity">Cantidad
                <input type="number" min="1" max="32" aria-label="Cantidad de cámaras a crear" value={draft.quantity}
                  onChange={event => setDraft(previous => ({ ...previous, quantity: event.target.value }))} />
              </label>
              <button type="button" className="secondary" onClick={() => quickAddCameras(activeTargetNvr)}>+ Alta rápida</button>
            </div>
            <section className="data-table-card">
              <div className="inv-section-head">
                <h2>Cámaras</h2>
                <span className="building-count">{visibleCameras.length} de {totals.total}</span>
              </div>
              {!visibleCameras.length
                ? totals.total === 0 && !filtersActive
                  ? <div className="inv-empty-filter">
                    <p><strong>Aún no hay cámaras registradas.</strong></p>
                    <p className="muted">Usa el bloque de arriba para agregar cámaras al NVR seleccionado.</p>
                  </div>
                  : <div className="inv-empty-filter">
                    <p><strong>No hay cámaras que coincidan con los filtros.</strong></p>
                    <p className="muted">Ajusta la búsqueda o selecciona otro edificio, NVR o estado.</p>
                    <button type="button" className="secondary" onClick={clearFilters} disabled={!filtersActive}>Limpiar filtros</button>
                  </div>
                : <table className="inv-table">
                  <thead><tr>
                    <th>Cámara</th><th>Edificio / NVR</th><th>IP</th><th>Ubicación</th><th>Estado</th><th className="text-right">Acciones</th>
                  </tr></thead>
                  <tbody>
                    {visibleCameras.map(({ building, nvr, camera, bi, ni, ci }) => {
                      const editing = isEditing(camera);
                      const cameraLabel = camera.name || `${ci + 1} de ${nvrLabel(nvr, ni)}`;
                      return <tr key={camera.id} className={editing ? 'inv-row-editing' : undefined}
                        data-node-focus={editing ? undefined : camera.id} tabIndex={editing ? undefined : -1}>
                        <td>
                          {editing
                            ? <input aria-label={`Nombre de cámara ${cameraLabel}`}
                              required maxLength={120} value={camera.name} placeholder="Ej. Acceso principal"
                              data-node-focus={camera.id}
                              onChange={event => change(next => { next.buildings[bi].nvrs[ni].cameras[ci].name = event.target.value; })} />
                            : <strong className="inv-read-cell">{camera.name}</strong>}
                        </td>
                        <td className="inv-cell-text">
                          <span className="inv-node-name">{nvrLabel(nvr, ni)}</span>
                          <span className="inv-node-parent">{buildingLabel(building, bi)}</span>
                        </td>
                        <td>
                          {editing
                            ? <input className="input-mono" aria-label={`IP de cámara ${cameraLabel}`}
                              maxLength={64} value={camera.ip || ''} placeholder="192.168.1.20"
                              onChange={event => editOptional(bi, ni, ci, 'ip', event.target.value)} />
                            : <IpButton ip={camera.ip} />}
                        </td>
                        <td>
                          {editing
                            ? <input aria-label={`Ubicación de cámara ${cameraLabel}`}
                              maxLength={120} value={camera.location || ''} placeholder="Ej. Acceso principal"
                              onChange={event => editOptional(bi, ni, ci, 'location', event.target.value)} />
                            : camera.location
                              ? <span className="inv-read-cell">{camera.location}</span>
                              : <span className="inv-empty-val">—</span>}
                        </td>
                        <td>
                          <label className={`active-toggle ${camera.active ? '' : 'active-toggle-off'}`}>
                            <input type="checkbox" checked={camera.active}
                              aria-label={`Activa ${cameraLabel}`}
                              onChange={event => change(next => { next.buildings[bi].nvrs[ni].cameras[ci].active = event.target.checked; })} />
                            {camera.active ? 'Activa' : 'Inactiva'}
                          </label>
                        </td>
                        <td>
                          <div className="row-actions">
                            {editing
                              ? <button type="button" className="secondary inv-action" onClick={() => finishEdit(camera)}>Listo</button>
                              : <button type="button" className="secondary inv-action" aria-label={`Editar cámara ${camera.name}`}
                                onClick={() => beginEdit(camera.id)}>Editar</button>}
                            <button type="button" className="danger-link danger-link-block"
                              aria-label={`Eliminar cámara ${cameraLabel}`}
                              onClick={() => change(next => { next.buildings[bi].nvrs[ni].cameras.splice(ci, 1); })}>Eliminar</button>
                          </div>
                        </td>
                      </tr>;
                    })}
                  </tbody>
                </table>}
            </section>
          </>}
      </>}
    </fieldset>
    <footer className="actionbar" aria-label="Guardar cambios del inventario">
      <div><strong>{dirty ? 'Cambios sin guardar' : 'Sin cambios pendientes'}</strong><p className="muted">Guardar reinicia la captura; conserva el historial.</p></div>
      <div className="actionbar-actions">
        <button type="button" className="secondary" disabled={busy || !dirty} onClick={discard}>Descartar cambios</button>
        <button className="primary" type="submit" disabled={busy || !dirty}>{busy ? 'Guardando…' : 'Guardar inventario'}</button>
      </div>
    </footer>
  </form>;
}

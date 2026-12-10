import { useEffect, useState } from 'react';
import {
  Building2,
  Camera,
  Copy,
  Cctv,
  Eye,
  Pencil,
  Power,
  PowerOff,
  Search,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import { api } from './api.mjs';
import PageHeader from './components/ui/PageHeader.jsx';
import Button from './components/ui/Button.jsx';
import Badge from './components/ui/Badge.jsx';
import { Card } from './components/ui/Card.jsx';
import DropdownMenu from './components/ui/DropdownMenu.jsx';
import Sheet from './components/ui/Sheet.jsx';
import ConfirmDialog from './components/ui/ConfirmDialog.jsx';
import IpCopyButton from './components/ui/IpCopyButton.jsx';
import EmptyState from './components/ui/EmptyState.jsx';

const newId = () => crypto.randomUUID();
const NAME_ERROR = 'Completa el nombre de todos los edificios, NVRs y cámaras antes de guardar.';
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

/** First node whose name is still empty, so the editor can open it directly. */
function firstUnnamedNode(tree) {
  for (const building of tree.buildings) {
    if (!building.name.trim()) return { type: 'building', building };
    for (const nvr of building.nvrs) {
      if (!nvr.name.trim()) return { type: 'nvr', building, nvr };
      for (const camera of nvr.cameras) {
        if (!camera.name.trim()) return { type: 'camera', building, nvr, camera };
      }
    }
  }
  return null;
}

function findNvr(tree, nvrId) {
  for (const building of tree.buildings) {
    const nvr = building.nvrs.find(item => item.id === nvrId);
    if (nvr) return { building, nvr };
  }
  return null;
}

const SHEET_META = {
  'create-building': {
    title: 'Agregar edificio',
    description: 'Define el nombre y la ubicación del edificio.',
    submit: 'Agregar edificio',
  },
  'edit-building': {
    title: 'Editar edificio',
    description: 'Actualiza el nombre y la ubicación del edificio.',
    submit: 'Guardar cambios',
  },
  'create-nvr': {
    title: 'Agregar NVR',
    description: 'Registra el grabador y su dirección de red.',
    submit: 'Agregar NVR',
  },
  'edit-nvr': {
    title: 'Editar NVR',
    description: 'Actualiza el grabador, su edificio y su dirección de red.',
    submit: 'Guardar cambios',
  },
  'create-camera': {
    title: 'Agregar cámara',
    description: 'Registra la cámara en un grabador del inventario.',
    submit: 'Agregar cámara',
  },
  'edit-camera': {
    title: 'Editar cámara',
    description: 'Actualiza los datos de la cámara seleccionada.',
    submit: 'Guardar cambios',
  },
};

const SHEET_NAME_ERROR = {
  building: 'Ingresa el nombre del edificio para continuar.',
  nvr: 'Ingresa el nombre del NVR para continuar.',
  camera: 'Ingresa el nombre de la cámara para continuar.',
};

const FIELD_CLASS = 'ui-input';

function SheetField({ id, label, optional = false, children }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-semibold text-slate-700">
        {label}
        {optional && <span className="ml-1 font-normal text-slate-500">(opcional)</span>}
      </label>
      {children}
    </div>
  );
}

/** Compact, accessible on/off control used directly on each camera row. */
function CameraStatusSwitch({ camera, label, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={camera.active}
      aria-label={`${camera.active ? 'Desactivar' : 'Activar'} cámara ${label}`}
      onClick={() => onChange(!camera.active)}
      className="inline-flex cursor-pointer items-center gap-2 text-left"
    >
      <span
        aria-hidden="true"
        className={`inline-flex h-4 w-8 shrink-0 items-center rounded-full border transition-colors ${
          camera.active ? 'border-[#2563EB] bg-[#2563EB]' : 'border-slate-300 bg-slate-200'
        }`}
      >
        <span
          className={`inline-block h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${
            camera.active ? 'translate-x-4' : 'translate-x-0.5'
          }`}
        />
      </span>
      <span className={`text-xs font-medium ${camera.active ? 'text-green-700' : 'text-slate-500'}`}>
        {camera.active ? 'Activa' : 'Inactiva'}
      </span>
    </button>
  );
}

export default function Inventory({ inventory, onSaved, onDirtyChange, onBusyChange, onNotify, onAuthError, initialView }) {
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
  const [draft, setDraft] = useState(emptyDraft);
  const [sheet, setSheet] = useState(null);
  const [sheetError, setSheetError] = useState('');
  const [confirm, setConfirm] = useState(null);
  const dirty = JSON.stringify(tree) !== JSON.stringify(inventory);

  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, busy]);

  function change(update) {
    setTree(previous => {
      const next = structuredClone(previous);
      update(next);
      return next;
    });
    setSaved(false);
  }

  // Optional text fields are omitted from the API payload when left blank.
  function optionalText(node, key, value) {
    if (value === '') delete node[key];
    else node[key] = value;
  }

  const totalNvrs = tree.buildings.reduce((sum, building) => sum + building.nvrs.length, 0);
  const allCameras = tree.buildings.flatMap(building => building.nvrs.flatMap(nvr => nvr.cameras));
  const totals = counting(allCameras);
  const nvrOptions = tree.buildings.flatMap((building, bi) => building.nvrs.map((nvr, ni) => ({ building, nvr, bi, ni })));
  const activeTargetNvr = nvrOptions.some(option => option.nvr.id === targetNvr)
    ? targetNvr
    : nvrOptions[0]?.nvr.id || '';

  /** Clears only the filters that would hide a camera of this NVR after creating it. */
  function revealCamera(buildingId, nvrId) {
    setCameraQuery('');
    setStatusFilter('all');
    setBuildingFilter(previous => (previous && previous !== buildingId ? '' : previous));
    setNvrFilter(previous => (previous && previous !== nvrId ? '' : previous));
  }

  function showCameras({ buildingId = '', nvrId = '' } = {}) {
    setBuildingFilter(buildingId);
    setNvrFilter(nvrId);
    setStatusFilter('all');
    setView('cameras');
  }

  function clearFilters() {
    setCameraQuery('');
    setBuildingFilter('');
    setNvrFilter('');
    setStatusFilter('all');
  }

  function closeSheet() {
    setSheet(null);
    setSheetError('');
  }

  function updateSheetField(key, value) {
    setSheetError('');
    setSheet(previous => (previous
      ? { ...previous, form: { ...previous.form, [key]: value } }
      : previous));
  }

  function openCreateBuilding() {
    setSheetError('');
    setSheet({ mode: 'create-building', form: { name: '', location: '' } });
  }

  function openEditBuilding(building) {
    setSheetError('');
    setSheet({
      mode: 'edit-building',
      targetId: building.id,
      form: { name: building.name, location: building.location || '' },
    });
  }

  function openCreateNvr(buildingId) {
    const fallback = buildingId || tree.buildings[0]?.id || '';
    setSheetError('');
    setSheet({ mode: 'create-nvr', form: { buildingId: fallback, name: '', ip: '', location: '' } });
  }

  function openEditNvr(building, nvr) {
    setSheetError('');
    setSheet({
      mode: 'edit-nvr',
      targetId: nvr.id,
      buildingId: building.id,
      form: { buildingId: building.id, name: nvr.name, ip: nvr.ip || '', location: nvr.location || '' },
    });
  }

  function openCreateCamera(nvrId) {
    const fallback = nvrId || activeTargetNvr;
    setSheetError('');
    setSheet({
      mode: 'create-camera',
      form: { nvrId: fallback, name: '', ip: '', location: '', active: true },
    });
  }

  function openEditCamera(building, nvr, camera) {
    setSheetError('');
    setSheet({
      mode: 'edit-camera',
      targetId: camera.id,
      buildingId: building.id,
      nvrId: nvr.id,
      form: { name: camera.name, ip: camera.ip || '', location: camera.location || '', active: camera.active },
    });
  }

  /** Sheet changes stay local in the tree; server persistence happens on the form submit. */
  function submitSheet() {
    if (!sheet) return;
    const { mode, form } = sheet;
    const group = mode.slice(mode.indexOf('-') + 1);
    const name = form.name.trim();
    if (!name) {
      setSheetError(SHEET_NAME_ERROR[group] || 'Completa el nombre para continuar.');
      return;
    }
    const location = (form.location || '').trim();
    const ip = (form.ip || '').trim();

    if (mode === 'create-building') {
      const id = newId();
      change(next => {
        const building = { id, name, nvrs: [] };
        optionalText(building, 'location', location);
        next.buildings.push(building);
      });
      setBuildingQuery('');
    } else if (mode === 'edit-building') {
      change(next => {
        const building = next.buildings.find(item => item.id === sheet.targetId);
        if (!building) return;
        building.name = name;
        optionalText(building, 'location', location);
      });
    } else if (mode === 'create-nvr') {
      const buildingId = tree.buildings.some(item => item.id === form.buildingId)
        ? form.buildingId
        : tree.buildings[0]?.id || '';
      if (!buildingId) {
        setSheetError('Agrega un edificio antes de registrar un NVR.');
        return;
      }
      const id = newId();
      change(next => {
        const building = next.buildings.find(item => item.id === buildingId);
        if (!building) return;
        const nvr = { id, name, cameras: [] };
        optionalText(nvr, 'ip', ip);
        optionalText(nvr, 'location', location);
        building.nvrs.push(nvr);
      });
      setBuildingQuery('');
    } else if (mode === 'edit-nvr') {
      change(next => {
        const source = next.buildings.find(item => item.id === sheet.buildingId);
        const index = source ? source.nvrs.findIndex(item => item.id === sheet.targetId) : -1;
        if (!source || index < 0) return;
        const nvr = source.nvrs[index];
        nvr.name = name;
        optionalText(nvr, 'ip', ip);
        optionalText(nvr, 'location', location);
        const destination = next.buildings.find(item => item.id === form.buildingId);
        if (destination && destination.id !== source.id) {
          source.nvrs.splice(index, 1);
          destination.nvrs.push(nvr);
        }
      });
    } else if (mode === 'create-camera') {
      const nvrId = nvrOptions.some(option => option.nvr.id === form.nvrId)
        ? form.nvrId
        : nvrOptions[0]?.nvr.id || '';
      const target = nvrId ? findNvr(tree, nvrId) : null;
      if (!nvrId || !target) {
        setSheetError('Agrega un NVR antes de registrar cámaras.');
        return;
      }
      const id = newId();
      change(next => {
        const match = findNvr(next, nvrId);
        if (!match) return;
        const camera = { id, name, active: Boolean(form.active) };
        optionalText(camera, 'ip', ip);
        optionalText(camera, 'location', location);
        match.nvr.cameras.push(camera);
      });
      revealCamera(target.building.id, target.nvr.id);
      setView('cameras');
      setTargetNvr(nvrId);
    } else if (mode === 'edit-camera') {
      change(next => {
        const target = findNvr(next, sheet.nvrId);
        const camera = target ? target.nvr.cameras.find(item => item.id === sheet.targetId) : null;
        if (!camera) return;
        camera.name = name;
        camera.active = Boolean(form.active);
        optionalText(camera, 'ip', ip);
        optionalText(camera, 'location', location);
      });
    }

    closeSheet();
    if (sheetCreate) {
      onNotify?.('info', 'Registro agregado', 'Usa Guardar inventario en la barra inferior para persistirlo.');
    }
  }

  function onSheetKeyDown(event) {
    if (event.key !== 'Enter') return;
    const tag = event.target?.tagName;
    if (tag === 'BUTTON' || tag === 'TEXTAREA' || event.target?.type === 'checkbox') return;
    event.preventDefault();
    submitSheet();
  }

  function quickAddCameras(nvrId) {
    const prefix = draft.prefix.trim() || 'Cámara';
    const quantity = Math.min(32, Math.max(1, Number.parseInt(draft.quantity, 10) || 1));
    for (const building of tree.buildings) {
      const ni = building.nvrs.findIndex(nvr => nvr.id === nvrId);
      if (ni < 0) continue;
      const createdIds = Array.from({ length: quantity }, () => newId());
      change(next => {
        const target = next.buildings
          .find(item => item.id === building.id)
          ?.nvrs.find(nvr => nvr.id === nvrId);
        if (!target) return;
        for (const id of createdIds) {
          const number = String(target.cameras.length + 1).padStart(2, '0');
          target.cameras.push({ id, name: `${prefix} ${number}`, active: true });
        }
      });
      revealCamera(building.id, nvrId);
      setView('cameras');
      return;
    }
  }

  function setCameraActive(cameraId, active) {
    change(next => {
      for (const building of next.buildings) {
        for (const nvr of building.nvrs) {
          const camera = nvr.cameras.find(item => item.id === cameraId);
          if (camera) {
            camera.active = active;
            return;
          }
        }
      }
    });
  }

  function removeBuilding(buildingId) {
    change(next => {
      const index = next.buildings.findIndex(building => building.id === buildingId);
      if (index >= 0) next.buildings.splice(index, 1);
    });
    setBuildingFilter(previous => (previous === buildingId ? '' : previous));
  }

  function removeNvr(buildingId, nvrId) {
    change(next => {
      const building = next.buildings.find(item => item.id === buildingId);
      const index = building ? building.nvrs.findIndex(nvr => nvr.id === nvrId) : -1;
      if (index >= 0) building.nvrs.splice(index, 1);
    });
    setNvrFilter(previous => (previous === nvrId ? '' : previous));
  }

  function removeCamera(cameraId) {
    change(next => {
      for (const building of next.buildings) {
        for (const nvr of building.nvrs) {
          const index = nvr.cameras.findIndex(camera => camera.id === cameraId);
          if (index >= 0) {
            nvr.cameras.splice(index, 1);
            return;
          }
        }
      }
    });
  }

  function requestDeleteBuilding(buildingId) {
    const building = tree.buildings.find(item => item.id === buildingId);
    if (!building) return;
    const cameras = building.nvrs.reduce((sum, nvr) => sum + nvr.cameras.length, 0);
    if (!building.nvrs.length && !cameras) {
      removeBuilding(buildingId);
      return;
    }
    const index = tree.buildings.indexOf(building);
    setConfirm({
      title: 'Eliminar edificio',
      description: `Se eliminará ${buildingLabel(building, index)} con ${building.nvrs.length} ${building.nvrs.length === 1 ? 'NVR' : 'NVRs'} y ${cameras} ${cameras === 1 ? 'cámara' : 'cámaras'}. El cambio se aplica al guardar el inventario.`,
      confirmLabel: 'Eliminar edificio',
      tone: 'danger',
      onConfirm: () => removeBuilding(buildingId),
    });
  }

  function requestDeleteNvr(buildingId, nvr) {
    if (!nvr.cameras.length) {
      removeNvr(buildingId, nvr.id);
      return;
    }
    const building = tree.buildings.find(item => item.id === buildingId);
    const ni = building ? building.nvrs.indexOf(nvr) : -1;
    setConfirm({
      title: 'Eliminar NVR',
      description: `Se eliminará ${nvrLabel(nvr, ni < 0 ? 0 : ni)} con ${nvr.cameras.length} ${nvr.cameras.length === 1 ? 'cámara' : 'cámaras'}. El cambio se aplica al guardar el inventario.`,
      confirmLabel: 'Eliminar NVR',
      tone: 'danger',
      onConfirm: () => removeNvr(buildingId, nvr.id),
    });
  }

  async function copyIp(ip) {
    try {
      await navigator.clipboard?.writeText(ip);
    } catch {
      // Clipboard access is optional: the IP stays visible for manual copying.
    }
    onNotify?.('info', 'IP copiada', `La dirección ${ip} se copió al portapapeles.`);
  }

  function discard() {
    setTree(structuredClone(inventory));
    setError('');
    setSaved(false);
  }

  function requestDiscard() {
    setConfirm({
      title: 'Descartar cambios',
      description: 'Se descartarán los cambios sin guardar y el inventario volverá al último estado confirmado por el servidor.',
      confirmLabel: 'Descartar cambios',
      tone: 'danger',
      onConfirm: discard,
    });
  }

  async function save(event) {
    event.preventDefault();
    const missing = missingNamesView(tree);
    if (missing) {
      setError(NAME_ERROR);
      const unnamed = firstUnnamedNode(tree);
      if (unnamed) {
        setView(unnamed.type === 'camera' ? 'cameras' : 'infrastructure');
        if (unnamed.type === 'building') openEditBuilding(unnamed.building);
        else if (unnamed.type === 'nvr') openEditNvr(unnamed.building, unnamed.nvr);
        else openEditCamera(unnamed.building, unnamed.nvr, unnamed.camera);
      }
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
      if (onAuthError?.(failure)) return;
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
  const visibleNvrs = nvrOptions.filter(({ building, nvr }) =>
    matches(buildingQuery, [nvr.name, nvr.ip, nvr.location, building.name, building.location]));
  const cameraRows = nvrOptions.flatMap(({ building, nvr, bi, ni }) =>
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

  const sheetMode = sheet?.mode || '';
  const sheetForm = sheet?.form || {};
  const sheetMeta = SHEET_META[sheetMode] || { title: '', description: '', submit: 'Guardar' };
  const sheetGroup = sheetMode.slice(sheetMode.indexOf('-') + 1);
  const sheetCreate = sheetMode.startsWith('create-');
  const sheetBuildingValue = tree.buildings.some(building => building.id === sheetForm.buildingId)
    ? sheetForm.buildingId
    : tree.buildings[0]?.id || '';
  const sheetNvrValue = nvrOptions.some(option => option.nvr.id === sheetForm.nvrId)
    ? sheetForm.nvrId
    : nvrOptions[0]?.nvr.id || '';
  const sheetNvrContext = sheet?.nvrId ? findNvr(tree, sheet.nvrId) : null;
  const sheetContextLabel = sheetNvrContext
    ? `${nvrLabel(sheetNvrContext.nvr, sheetNvrContext.building.nvrs.indexOf(sheetNvrContext.nvr))} · ${buildingLabel(sheetNvrContext.building, tree.buildings.indexOf(sheetNvrContext.building))}`
    : '';

  const sheetFooter = sheet ? (
    <>
      <Button variant="secondary" onClick={closeSheet}>Cancelar</Button>
      <Button variant="primary" onClick={submitSheet}>{sheetMeta.submit}</Button>
    </>
  ) : null;

  return (
    <>
      <form onSubmit={save} className="space-y-4">
        <PageHeader
          title="Inventario de videovigilancia"
          description="Administra edificios, grabadores NVR y cámaras activas del sistema."
          badge={
            <Badge tone="neutral">
              {tree.buildings.length} edif. · {totalNvrs} NVR · {totals.active} {totals.active === 1 ? 'activa' : 'activas'} · {totals.inactive} {totals.inactive === 1 ? 'inactiva' : 'inactivas'}
            </Badge>
          }
          actions={view === 'infrastructure'
            ? (
              <Button variant="primary" disabled={busy} onClick={openCreateBuilding}>
                <Building2 className="h-4 w-4" aria-hidden="true" />
                <span>+ Agregar edificio</span>
              </Button>
            )
            : totalNvrs
              ? (
                <Button variant="primary" disabled={busy} onClick={() => openCreateCamera(activeTargetNvr)}>
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  <span>+ Agregar cámara</span>
                </Button>
              )
              : null}
        />

        {error && (
          <p role="alert" className="m-0 rounded-[8px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700">
            {error}
          </p>
        )}
        {saved && (
          <p role="status" className="m-0 rounded-[8px] border border-green-200 bg-green-50 px-3.5 py-2.5 text-sm font-medium text-green-800">
            Inventario guardado en el servidor.
          </p>
        )}

        <div className="segmented" role="group" aria-label="Vistas de inventario">
          <button type="button" aria-pressed={view === 'infrastructure'}
            onClick={() => setView('infrastructure')}>
            Edificios y NVRs · {tree.buildings.length}/{totalNvrs}
          </button>
          <button type="button" aria-pressed={view === 'cameras'}
            onClick={() => setView('cameras')}>
            Cámaras · {totals.total}
          </button>
        </div>

        <fieldset disabled={busy} className="m-0 min-w-0 space-y-4 border-0 p-0">
          {view === 'infrastructure' && (
            <>
              <Card className="p-3.5" aria-label="Buscar en edificios y NVRs">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative min-w-0 flex-1 sm:max-w-md">
                    <label className="sr-only" htmlFor="inventory-search">Buscar en edificios y NVRs</label>
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <input id="inventory-search" type="search" autoComplete="off" value={buildingQuery}
                      placeholder="Buscar edificio, NVR, IP o ubicación…"
                      onChange={event => setBuildingQuery(event.target.value)}
                      className="ui-input pl-9 pr-20" />
                    {buildingQuery && (
                      <button type="button" onClick={() => setBuildingQuery('')}
                        className="absolute right-2 top-1/2 inline-flex -translate-y-1/2 cursor-pointer items-center gap-1 rounded-[6px] px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900">
                        <X className="h-3 w-3" aria-hidden="true" />
                        <span>Limpiar</span>
                      </button>
                    )}
                  </div>
                  <Button variant="primary" onClick={openCreateBuilding}>
                    <Building2 className="h-4 w-4" aria-hidden="true" />
                    <span>+ Agregar edificio</span>
                  </Button>
                </div>
              </Card>

              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                  <h2 className="m-0 text-sm font-semibold text-slate-900">Edificios</h2>
                  <span className="text-xs font-medium tabular-nums text-slate-500">
                    {tree.buildings.length} {tree.buildings.length === 1 ? 'edificio' : 'edificios'}
                  </span>
                </div>
                {!tree.buildings.length ? (
                  <EmptyState
                    className="rounded-none border-0"
                    icon={Building2}
                    title="Configura tu primera ubicación"
                    description="Agrega un edificio y luego su NVR para comenzar a registrar cámaras."
                    action={
                      <Button variant="primary" onClick={openCreateBuilding}>
                        <Building2 className="h-4 w-4" aria-hidden="true" />
                        <span>+ Agregar edificio</span>
                      </Button>
                    }
                  />
                ) : !visibleBuildings.length ? (
                  <EmptyState
                    className="rounded-none border-0"
                    icon={Search}
                    title="Sin edificios que coincidan con la búsqueda"
                    description="Ajusta el término de búsqueda para consultar otros edificios y grabadores."
                    action={<Button variant="secondary" onClick={() => setBuildingQuery('')}>Limpiar búsqueda</Button>}
                  />
                ) : (
                  <div className="data-table-scroll">
                    <table className="inv-table">
                      <thead>
                        <tr>
                          <th scope="col">Edificio</th>
                          <th scope="col">Ubicación</th>
                          <th scope="col">NVRs</th>
                          <th scope="col">Cámaras</th>
                          <th scope="col" className="text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleBuildings.map(building => {
                          const bi = tree.buildings.indexOf(building);
                          const buildingCount = counting(building.nvrs.flatMap(nvr => nvr.cameras));
                          const label = buildingLabel(building, bi);
                          return (
                            <tr key={building.id}>
                              <td className="whitespace-nowrap">
                                <strong className="inv-read-cell">{label}</strong>
                              </td>
                              <td>
                                {building.location
                                  ? <span className="inv-read-cell">{building.location}</span>
                                  : <span className="inv-empty-val">—</span>}
                              </td>
                              <td className="whitespace-nowrap tabular-nums">
                                {building.nvrs.length} {building.nvrs.length === 1 ? 'NVR' : 'NVRs'}
                              </td>
                              <td className="whitespace-nowrap tabular-nums">
                                {buildingCount.active}/{buildingCount.total} activas
                              </td>
                              <td className="text-right whitespace-nowrap">
                                <DropdownMenu
                                  label={`Acciones para edificio ${label}`}
                                  items={[
                                    { key: 'edit', label: 'Editar edificio', icon: Pencil, onSelect: () => openEditBuilding(building) },
                                    { key: 'add-nvr', label: 'Agregar NVR', icon: Server, onSelect: () => openCreateNvr(building.id) },
                                    { key: 'view', label: 'Ver cámaras', icon: Eye, onSelect: () => showCameras({ buildingId: building.id }) },
                                    { type: 'separator' },
                                    { key: 'delete', label: 'Eliminar edificio', icon: Trash2, danger: true, onSelect: () => requestDeleteBuilding(building.id) },
                                  ]}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <h2 className="m-0 text-sm font-semibold text-slate-900">NVRs / Grabadores</h2>
                    <span className="text-xs font-medium tabular-nums text-slate-500">{totalNvrs}</span>
                  </div>
                  <Button variant="secondary" size="sm" disabled={!tree.buildings.length} onClick={() => openCreateNvr('')}>
                    <Server className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>+ Agregar NVR</span>
                  </Button>
                </div>
                {!totalNvrs ? (
                  <EmptyState
                    className="rounded-none border-0"
                    icon={Server}
                    title="Sin NVRs registrados"
                    description="Agrega un NVR a un edificio para continuar."
                    action={
                      <Button variant="secondary" disabled={!tree.buildings.length} onClick={() => openCreateNvr('')}>
                        <Server className="h-4 w-4" aria-hidden="true" />
                        <span>+ Agregar NVR</span>
                      </Button>
                    }
                  />
                ) : !visibleNvrs.length ? (
                  <EmptyState
                    className="rounded-none border-0"
                    icon={Search}
                    title="Sin NVRs que coincidan con la búsqueda"
                    description="Ajusta el término de búsqueda para consultar otros grabadores."
                    action={<Button variant="secondary" onClick={() => setBuildingQuery('')}>Limpiar búsqueda</Button>}
                  />
                ) : (
                  <div className="data-table-scroll">
                    <table className="inv-table">
                      <thead>
                        <tr>
                          <th scope="col">Edificio</th>
                          <th scope="col">NVR / Grabador</th>
                          <th scope="col">IP</th>
                          <th scope="col">Ubicación</th>
                          <th scope="col">Cámaras</th>
                          <th scope="col" className="text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleNvrs.map(({ building, nvr, bi, ni }) => {
                          const nvrCount = counting(nvr.cameras);
                          const label = nvrLabel(nvr, ni);
                          return (
                            <tr key={nvr.id}>
                              <td className="whitespace-nowrap">
                                <span className="inv-read-cell">{buildingLabel(building, bi)}</span>
                              </td>
                              <td className="whitespace-nowrap">
                                <strong className="inv-read-cell">{label}</strong>
                              </td>
                              <td>
                                <IpCopyButton ip={nvr.ip} emptyFallback={<span className="inv-empty-val">—</span>} />
                              </td>
                              <td>
                                {nvr.location
                                  ? <span className="inv-read-cell">{nvr.location}</span>
                                  : <span className="inv-empty-val">—</span>}
                              </td>
                              <td className="whitespace-nowrap tabular-nums">
                                {nvrCount.active}/{nvrCount.total} activas
                              </td>
                              <td className="text-right whitespace-nowrap">
                                <DropdownMenu
                                  label={`Acciones para NVR ${label}`}
                                  items={[
                                    { key: 'edit', label: 'Editar NVR', icon: Pencil, onSelect: () => openEditNvr(building, nvr) },
                                    { key: 'view', label: 'Ver cámaras', icon: Eye, onSelect: () => showCameras({ buildingId: building.id, nvrId: nvr.id }) },
                                    { type: 'separator' },
                                    { key: 'delete', label: 'Eliminar NVR', icon: Trash2, danger: true, onSelect: () => requestDeleteNvr(building.id, nvr) },
                                  ]}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </>
          )}

          {view === 'cameras' && (
            !totalNvrs ? (
              <EmptyState
                icon={Server}
                title="Aún no hay NVRs configurados"
                description="Agrega un edificio y su NVR antes de registrar cámaras."
                action={
                  <Button variant="secondary" onClick={() => setView('infrastructure')}>
                    <Building2 className="h-4 w-4" aria-hidden="true" />
                    <span>Ir a Edificios y NVRs</span>
                  </Button>
                }
              />
            ) : (
              <>
                <Card className="p-3.5" aria-label="Buscar y filtrar cámaras">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                    <div className="relative min-w-0 flex-1 lg:max-w-md">
                      <label className="sr-only" htmlFor="inventory-camera-search">Buscar cámaras</label>
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                      <input id="inventory-camera-search" type="search" autoComplete="off" value={cameraQuery}
                        placeholder="Buscar cámara, IP, ubicación, NVR o edificio…"
                        onChange={event => setCameraQuery(event.target.value)}
                        className="ui-input pl-9 pr-20" />
                      {cameraQuery && (
                        <button type="button" onClick={() => setCameraQuery('')}
                          className="absolute right-2 top-1/2 inline-flex -translate-y-1/2 cursor-pointer items-center gap-1 rounded-[6px] px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900">
                          <X className="h-3 w-3" aria-hidden="true" />
                          <span>Limpiar</span>
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-end gap-2.5">
                      <div className="min-w-40">
                        <label htmlFor="inventory-building-filter" className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Edificio
                        </label>
                        <select id="inventory-building-filter" className="ui-select"
                          value={buildingFilter}
                          onChange={event => { setBuildingFilter(event.target.value); setNvrFilter(''); }}>
                          <option value="">Todos los edificios</option>
                          {tree.buildings.map((building, index) => (
                            <option key={building.id} value={building.id}>{buildingLabel(building, index)}</option>
                          ))}
                        </select>
                      </div>
                      <div className="min-w-40">
                        <label htmlFor="inventory-nvr-filter" className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          NVR
                        </label>
                        <select id="inventory-nvr-filter" className="ui-select"
                          value={nvrFilter}
                          onChange={event => setNvrFilter(event.target.value)}>
                          <option value="">Todos los NVRs</option>
                          {filterNvrOptions.map(({ building, nvr, bi, ni }) => (
                            <option key={nvr.id} value={nvr.id}>
                              {nvrLabel(nvr, ni)}{buildingFilter === '' ? ` · ${buildingLabel(building, bi)}` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="min-w-32">
                        <label htmlFor="inventory-status-filter" className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Estado
                        </label>
                        <select id="inventory-status-filter" className="ui-select"
                          value={statusFilter}
                          onChange={event => setStatusFilter(event.target.value)}>
                          <option value="all">Todas</option>
                          <option value="active">Activas</option>
                          <option value="inactive">Inactivas</option>
                        </select>
                      </div>
                      <Button variant="ghost" size="sm" disabled={!filtersActive} onClick={clearFilters}>
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Limpiar filtros</span>
                      </Button>
                    </div>
                  </div>
                </Card>

                <Card className="p-3.5" aria-label="Agregar cámaras">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                    <div className="flex flex-wrap items-end gap-2.5">
                      <div className="min-w-56">
                        <label htmlFor="inventory-target-nvr" className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          NVR destino
                        </label>
                        <select id="inventory-target-nvr" className="ui-select"
                          aria-label="NVR destino para nuevas cámaras"
                          value={activeTargetNvr}
                          onChange={event => setTargetNvr(event.target.value)}>
                          {nvrOptions.map(({ building, nvr, bi, ni }) => (
                            <option key={nvr.id} value={nvr.id}>
                              {nvrLabel(nvr, ni)} · {buildingLabel(building, bi)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="min-w-36">
                        <label htmlFor="inventory-quick-prefix" className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Prefijo
                        </label>
                        <input id="inventory-quick-prefix" className="ui-input" maxLength={60}
                          aria-label="Prefijo de las cámaras nuevas"
                          value={draft.prefix} placeholder="Cámara"
                          onChange={event => setDraft(previous => ({ ...previous, prefix: event.target.value }))} />
                      </div>
                      <div className="min-w-28">
                        <label htmlFor="inventory-quick-quantity" className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Cantidad
                        </label>
                        <input id="inventory-quick-quantity" className="ui-input" type="number" min="1" max="32"
                          aria-label="Cantidad de cámaras a crear"
                          value={draft.quantity}
                          onChange={event => setDraft(previous => ({ ...previous, quantity: event.target.value }))} />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="secondary" onClick={() => quickAddCameras(activeTargetNvr)}>
                        <Cctv className="h-4 w-4" aria-hidden="true" />
                        <span>+ Alta rápida</span>
                      </Button>
                      <Button variant="primary" onClick={() => openCreateCamera(activeTargetNvr)}>
                        <Camera className="h-4 w-4" aria-hidden="true" />
                        <span>+ Agregar cámara</span>
                      </Button>
                    </div>
                  </div>
                </Card>

                <Card className="overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                    <h2 className="m-0 text-sm font-semibold text-slate-900">Cámaras</h2>
                    <span className="text-xs font-medium tabular-nums text-slate-500">
                      {visibleCameras.length} de {totals.total}
                    </span>
                  </div>
                  {!visibleCameras.length ? (
                    totals.total === 0 && !filtersActive ? (
                      <EmptyState
                        className="rounded-none border-0"
                        icon={Cctv}
                        title="Aún no hay cámaras registradas"
                        description="Usa el bloque de alta rápida para agregar cámaras al NVR seleccionado."
                        action={
                          <Button variant="primary" onClick={() => openCreateCamera(activeTargetNvr)}>
                            <Camera className="h-4 w-4" aria-hidden="true" />
                            <span>+ Agregar cámara</span>
                          </Button>
                        }
                      />
                    ) : (
                      <EmptyState
                        className="rounded-none border-0"
                        icon={Search}
                        title="No hay cámaras que coincidan con los filtros"
                        description="Ajusta la búsqueda o selecciona otro edificio, NVR o estado."
                        action={
                          <Button variant="secondary" disabled={!filtersActive} onClick={clearFilters}>
                            Limpiar filtros
                          </Button>
                        }
                      />
                    )
                  ) : (
                    <div className="data-table-scroll">
                      <table className="inv-table">
                        <thead>
                          <tr>
                            <th scope="col">Cámara</th>
                            <th scope="col">Edificio / NVR</th>
                            <th scope="col">IP</th>
                            <th scope="col">Ubicación</th>
                            <th scope="col">Estado</th>
                            <th scope="col" className="text-right">Acciones</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleCameras.map(({ building, nvr, camera, bi, ni, ci }) => {
                            const cameraLabel = camera.name || `${ci + 1} de ${nvrLabel(nvr, ni)}`;
                            return (
                              <tr key={camera.id}>
                                <td className="whitespace-nowrap">
                                  <strong className="inv-read-cell">{cameraLabel}</strong>
                                </td>
                                <td>
                                  <div className="text-xs font-medium text-slate-800">{nvrLabel(nvr, ni)}</div>
                                  <div className="text-xs text-slate-500">{buildingLabel(building, bi)}</div>
                                </td>
                                <td>
                                  <IpCopyButton ip={camera.ip} emptyFallback={<span className="inv-empty-val">—</span>} />
                                </td>
                                <td>
                                  {camera.location
                                    ? <span className="inv-read-cell">{camera.location}</span>
                                    : <span className="inv-empty-val">—</span>}
                                </td>
                                <td className="whitespace-nowrap">
                                  <CameraStatusSwitch
                                    camera={camera}
                                    label={cameraLabel}
                                    onChange={active => setCameraActive(camera.id, active)}
                                  />
                                </td>
                                <td className="text-right whitespace-nowrap">
                                  <DropdownMenu
                                    label={`Acciones para cámara ${cameraLabel}`}
                                    items={[
                                      { key: 'edit', label: 'Editar cámara', icon: Pencil, onSelect: () => openEditCamera(building, nvr, camera) },
                                      ...(camera.ip
                                        ? [{ key: 'copy', label: 'Copiar IP', icon: Copy, onSelect: () => copyIp(camera.ip) }]
                                        : []),
                                      {
                                        key: 'toggle',
                                        label: camera.active ? 'Desactivar' : 'Activar',
                                        icon: camera.active ? PowerOff : Power,
                                        onSelect: () => setCameraActive(camera.id, !camera.active),
                                      },
                                      { type: 'separator' },
                                      { key: 'delete', label: 'Eliminar cámara', icon: Trash2, danger: true, onSelect: () => removeCamera(camera.id) },
                                    ]}
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </>
            )
          )}
        </fieldset>

        <footer className="actionbar" aria-label="Guardar cambios del inventario">
          <div className="min-w-0">
            <strong className={dirty ? 'text-sm font-semibold text-amber-800' : 'text-sm font-semibold text-slate-900'}>
              {dirty ? 'Cambios sin guardar' : 'Sin cambios pendientes'}
            </strong>
            <p className="m-0 mt-0.5 text-xs text-slate-600">Guardar reinicia la captura; conserva el historial.</p>
          </div>
          <div className="actionbar-actions">
            <Button variant="secondary" disabled={busy || !dirty} onClick={requestDiscard}>
              Descartar cambios
            </Button>
            <Button type="submit" variant="primary" disabled={busy || !dirty}>
              {busy ? 'Guardando…' : 'Guardar inventario'}
            </Button>
          </div>
        </footer>
      </form>

      <Sheet
        open={Boolean(sheet)}
        onClose={closeSheet}
        title={sheetMeta.title}
        description={sheetMeta.description}
        footer={sheetFooter}
      >
        {sheet && (
          <div className="space-y-4" onKeyDown={onSheetKeyDown}>
            {sheetError && (
              <p role="alert" className="m-0 rounded-[8px] border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
                {sheetError}
              </p>
            )}

            {sheetGroup === 'building' && (
              <>
                <SheetField id="sheet-name" label="Nombre">
                  <input id="sheet-name" data-sheet-autofocus required maxLength={120}
                    className={FIELD_CLASS} value={sheetForm.name || ''}
                    placeholder="Ej. Edificio Administrativo"
                    onChange={event => updateSheetField('name', event.target.value)} />
                </SheetField>
                <SheetField id="sheet-location" label="Ubicación" optional>
                  <input id="sheet-location" maxLength={120} className={FIELD_CLASS}
                    value={sheetForm.location || ''} placeholder="Ej. Campus norte"
                    onChange={event => updateSheetField('location', event.target.value)} />
                </SheetField>
              </>
            )}

            {sheetGroup === 'nvr' && (
              <>
                <SheetField id="sheet-building" label="Edificio destino">
                  <select id="sheet-building" className="ui-select"
                    value={sheetBuildingValue}
                    onChange={event => updateSheetField('buildingId', event.target.value)}>
                    {tree.buildings.map((building, index) => (
                      <option key={building.id} value={building.id}>{buildingLabel(building, index)}</option>
                    ))}
                  </select>
                </SheetField>
                <SheetField id="sheet-name" label="Nombre del NVR">
                  <input id="sheet-name" data-sheet-autofocus required maxLength={120}
                    className={FIELD_CLASS} value={sheetForm.name || ''}
                    placeholder="Ej. NVR-Recepción"
                    onChange={event => updateSheetField('name', event.target.value)} />
                </SheetField>
                <SheetField id="sheet-ip" label="Dirección IP" optional>
                  <input id="sheet-ip" maxLength={64} className="ui-input input-mono"
                    value={sheetForm.ip || ''} placeholder="192.168.1.10"
                    onChange={event => updateSheetField('ip', event.target.value)} />
                </SheetField>
                <SheetField id="sheet-location" label="Ubicación" optional>
                  <input id="sheet-location" maxLength={120} className={FIELD_CLASS}
                    value={sheetForm.location || ''} placeholder="Rack / Site"
                    onChange={event => updateSheetField('location', event.target.value)} />
                </SheetField>
              </>
            )}

            {sheetGroup === 'camera' && (
              <>
                {sheetCreate ? (
                  <SheetField id="sheet-nvr" label="NVR destino">
                    <select id="sheet-nvr" className="ui-select"
                      value={sheetNvrValue}
                      onChange={event => updateSheetField('nvrId', event.target.value)}>
                      {nvrOptions.map(({ building, nvr, bi, ni }) => (
                        <option key={nvr.id} value={nvr.id}>
                          {nvrLabel(nvr, ni)} · {buildingLabel(building, bi)}
                        </option>
                      ))}
                    </select>
                  </SheetField>
                ) : (
                  <p className="m-0 rounded-[8px] border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">NVR asignado:</span>{' '}
                    {sheetContextLabel || 'Sin grabador asociado'}
                  </p>
                )}
                <SheetField id="sheet-name" label="Nombre de cámara">
                  <input id="sheet-name" data-sheet-autofocus required maxLength={120}
                    className={FIELD_CLASS} value={sheetForm.name || ''}
                    placeholder="Ej. Acceso principal"
                    onChange={event => updateSheetField('name', event.target.value)} />
                </SheetField>
                <SheetField id="sheet-ip" label="Dirección IP" optional>
                  <input id="sheet-ip" maxLength={64} className="ui-input input-mono"
                    value={sheetForm.ip || ''} placeholder="192.168.1.20"
                    onChange={event => updateSheetField('ip', event.target.value)} />
                </SheetField>
                <SheetField id="sheet-location" label="Ubicación" optional>
                  <input id="sheet-location" maxLength={120} className={FIELD_CLASS}
                    value={sheetForm.location || ''} placeholder="Ej. Acceso principal"
                    onChange={event => updateSheetField('location', event.target.value)} />
                </SheetField>
                <label htmlFor="sheet-active"
                  className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                  <input id="sheet-active" type="checkbox" className="h-4 w-4 accent-[#2563EB]"
                    checked={Boolean(sheetForm.active)}
                    onChange={event => updateSheetField('active', event.target.checked)} />
                  <span>Cámara activa</span>
                </label>
              </>
            )}
          </div>
        )}
      </Sheet>

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title || ''}
        description={confirm?.description || ''}
        confirmLabel={confirm?.confirmLabel || 'Confirmar'}
        cancelLabel="Cancelar"
        tone={confirm?.tone || 'danger'}
        busy={busy}
        onConfirm={() => {
          const action = confirm?.onConfirm;
          setConfirm(null);
          action?.();
        }}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}

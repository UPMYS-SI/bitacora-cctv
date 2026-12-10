import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';
import { createDraft, reviewPayload } from '../src/domain.mjs';

const tree = { buildings: [{ id: 'b', name: 'Norte', nvrs: [{ id: 'n', name: 'Recepción', cameras: [{ id: 'a', name: 'Acceso', active: true }, { id: 'c', name: 'Patio', active: true }] }] }] };
test('daily UX: direct choices, global filtered payload and accessible sticky actions', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const { selectStatus, visibleEntries, formatDate } = await server.ssrLoadModule('/src/ux.mjs');
    const { default: Capture } = await server.ssrLoadModule('/src/Capture.jsx');
    const initial = createDraft(tree);
    assert.equal(initial.confirmed, false);
    assert.equal(selectStatus(initial, 'a', 'ok'), initial);
    let draft = selectStatus(initial, 'a', 'failure');
    draft.entries[0].observation = 'Sin imagen';
    assert.equal(selectStatus(draft, 'a', 'failure'), draft);
    assert.equal(draft.entries[0].observation, 'Sin imagen');
    assert.equal(selectStatus(draft, 'a', 'ok').entries[0].observation, '');
    assert.deepEqual(visibleEntries(draft.entries, 'failures').map(e => e.cameraId), ['a']);
    assert.equal(visibleEntries(draft.entries, 'all').length, 2);
    assert.equal(reviewPayload(draft, '2026-11-11', 'Ana').entries.length, 2);
    assert.match(formatDate('2026-11-11'), /miércoles.*11.*noviembre.*2026/);
    const html = renderToStaticMarkup(React.createElement(Capture, { draft, date: '2026-11-11', responsible: 'Ana', filter: 'failures', setFilter() {}, setDraft() {}, remember() {}, validate() {} }));
    assert.equal((html.match(/<form/g) || []).length, 1);
    assert.match(html, /aria-pressed="true"/);
    assert.match(html, /actionbar/);
    assert.match(html, /2 cámaras/);
    assert.match(html, /todas las ubicaciones/);
    assert.match(html, /Pendiente/);
    assert.doesNotMatch(html, /Patio|\d+%/);
    assert.doesNotMatch(html, /href="#location-/);
    assert.match(html, /1 falla</);
    assert.match(html, /1 visible</);
    assert.match(html, /1 cámara visible</);
    assert.doesNotMatch(html, /1 fallas|1 visibles|1 cámaras visibles/);
    const multiDraft = { ...draft, entries: [...draft.entries, { ...draft.entries[0], cameraId: 'other', buildingId: 'other', buildingName: 'Sur' }] };
    const multi = renderToStaticMarkup(React.createElement(Capture, { draft: multiDraft, date: '2026-11-11', responsible: '', filter: 'all', setFilter() {}, setDraft() {}, remember() {}, validate() {} }));
    assert.match(multi, /href="#location-/);
    const all = renderToStaticMarkup(React.createElement(Capture, { draft: initial, date: '2026-11-11', responsible: '', filter: 'all', setFilter() {}, setDraft() {}, remember() {}, validate() {} }));
    assert.match(all, /Patio/);
    assert.match(all, /OK provisional/);
    const { default: Inventory } = await server.ssrLoadModule('/src/Inventory.jsx');
    const inventory = renderToStaticMarkup(React.createElement(Inventory, { inventory: tree, onSaved() {} }));
    assert.match(inventory, /actionbar/);
    assert.match(inventory, /Sin cambios pendientes/);
    const { default: Report } = await server.ssrLoadModule('/src/Report.jsx');
    const reportEntries = draft.entries.map((entry, idx) => idx === 0
      ? { ...entry, cameraIp: '192.168.1.20', cameraLocation: 'Acceso principal' }
      : entry);
    const report = renderToStaticMarkup(React.createElement(Report, { review: { responsible: 'Ana', reviewDate: '2026-11-11', createdAt: '2026-11-11T12:00:00Z', entries: reportEntries } }));
    assert.match(report, /Firma del responsable/);
    assert.match(report, /Nombre y firma de supervisión/);
    assert.match(report, /Patio/);
    assert.match(report, /192\.168\.1\.20 · Acceso principal/);
    assert.match(report, /Acceso \(192\.168\.1\.20\):/);
    const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
    for (const selector of ['.ip-chip-btn', '.ip-chip-copied', '.inv-row-editing', '.inv-read-cell',
      '.inv-empty-val', '.actionbar-actions', '.building-toggle', '.building-chevron', '.building-badges',
      '.nvr-heading-meta', '.nvr-bulk-btn', '.draft-restored-banner', '.actionbar-hint',
      'button.secondary[aria-pressed="true"]']) {
      assert.ok(css.includes(selector), `missing styles for ${selector}`);
    }
    assert.match(css, /env\(safe-area-inset-bottom\)/);
    assert.match(css, /:focus-visible/);
    assert.match(css, /@page \{ size: A4 portrait; margin: 14mm; \}/);
    assert.match(css, /\.app-shell \{ display: none !important; \}/);
    assert.match(css, /\.print-surface \{ display: block !important; \}/);
  } finally { await server.close(); }
});

const monthlyReviews = [
  { id: 'r05', reviewDate: '2026-01-05', responsible: 'Ana', total: 4, failures: 0 },
  { id: 'r06', reviewDate: '2026-01-06', responsible: 'Ana', total: 4, failures: 1 },
  { id: 'r07', reviewDate: '2026-01-07', responsible: 'Ana', total: 4, failures: 2 },
  { id: 'r10', reviewDate: '2026-01-10', responsible: 'Ana', total: 4, failures: 0 },
];

const managedTree = { buildings: [{ id: 'b', name: 'Norte', nvrs: [{ id: 'n', name: 'Recepción', cameras: [
  { id: 'a', name: 'Acceso', active: true },
  { id: 'c', name: 'Patio', active: true },
  { id: 'd', name: 'Bodega', active: false },
] }] }] };

test('monthly calendar shows Mon-Wed-Fri compliance, missed days and report shortcuts', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const { default: Calendar } = await server.ssrLoadModule('/src/Calendar.jsx');
    const html = renderToStaticMarkup(React.createElement(Calendar, {
      reviews: monthlyReviews, todayDate: '2026-01-15', initialDate: '2026-01-01', onOpenReview() {},
    }));
    assert.match(html, /Mes anterior/);
    assert.match(html, /Mes actual/);
    assert.match(html, /Mes siguiente/);
    assert.match(html, /Enero de 2026/);
    assert.match(html, /Programadas cumplidas/);
    assert.match(html, /2 de 6/);
    assert.match(html, /Faltantes L·Mi·V/);
    assert.match(html, /Extraordinarias/);
    assert.match(html, /Incidencias del mes/);
    assert.doesNotMatch(html, /%/);
    assert.match(html, /<th[^>]*>Lun<\/th>/);
    assert.match(html, /<th[^>]*>Dom<\/th>/);
    assert.match(html, /aria-label="Abrir reporte del lunes, 5 de enero de 2026"/);
    assert.match(html, /aria-label="Abrir reporte del sábado, 10 de enero de 2026"/);
    assert.match(html, /Faltante/);
    assert.match(html, /Hoy pendiente/);
    assert.match(html, /Validado OK/);
    assert.match(html, /Con fallas/);
    assert.equal((html.match(/<button/g) || []).length, 7);
    const february = renderToStaticMarkup(React.createElement(Calendar, {
      reviews: monthlyReviews, todayDate: '2026-01-15', initialDate: '2026-02-01', onOpenReview() {},
    }));
    assert.match(february, /0 de 0/);
    assert.doesNotMatch(february, /aria-label="Abrir reporte/);
  } finally { await server.close(); }
});

test('capture shows recurrence alerts and 1-click failure chips without breaking global counts', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const { selectStatus } = await server.ssrLoadModule('/src/ux.mjs');
    const { default: Capture } = await server.ssrLoadModule('/src/Capture.jsx');
    const failed = selectStatus(createDraft(managedTree), 'a', 'failure');
    failed.entries[0].observation = 'Sin señal';
    const props = { date: '2026-11-11', responsible: 'Ana', setFilter() {}, setDraft() {}, remember() {}, validate() {} };
    const html = renderToStaticMarkup(React.createElement(Capture, {
      ...props, draft: failed, filter: 'all',
      recurrentFailures: { a: { reviewDate: '2026-11-09', observation: 'Sin señal · Obstruida' } },
    }));
    assert.match(html, /Reincidencia · falló el lunes, 9 de noviembre de 2026/);
    assert.match(html, /Sin señal · Obstruida/);
    assert.match(html, /type="search"/);
    assert.match(html, /Buscar cámara, IP, ubicación, NVR o edificio…/);
    assert.match(html, /aria-pressed="true">Sin señal</);
    assert.match(html, /aria-pressed="false">Obstruida</);
    assert.match(html, /Sin visión nocturna/);
    assert.doesNotMatch(html, /%/);
    assert.equal((html.match(/<form/g) || []).length, 1);
    const searched = renderToStaticMarkup(React.createElement(Capture, { ...props, draft: failed, filter: 'all', initialSearch: 'zzz' }));
    assert.match(searched, /No hay cámaras que coincidan con la búsqueda/);
    assert.match(searched, /Limpiar búsqueda/);
    assert.doesNotMatch(searched, /Patio|Acceso/);
    assert.match(searched, /2 cámaras · 1 falla/);
    const noFailures = renderToStaticMarkup(React.createElement(Capture, { ...props, draft: createDraft(managedTree), filter: 'failures', setFilter() {} }));
    assert.match(noFailures, /No hay fallas registradas\. Usa Todos para seguir revisando\./);
    const existing = renderToStaticMarkup(React.createElement(Capture, {
      ...props, draft: createDraft(managedTree), filter: 'all', onPrintReview() {},
      existing: { id: 'r1', reviewDate: '2026-11-11', responsible: 'Ana' },
    }));
    assert.match(existing, /Imprimir bitácora de hoy/);
    assert.doesNotMatch(existing, /<form/);
  } finally { await server.close(); }
});

const inventoryTree = {
  buildings: [{ id: 'b', name: 'Norte', location: 'Campus norte', nvrs: [{ id: 'n', name: 'Recepción', ip: '192.168.1.10', location: 'Rack A', cameras: [
    { id: 'a', name: 'Acceso', active: true, ip: '192.168.1.20', location: 'Acceso principal' },
    { id: 'c', name: 'Patio', active: true, ip: '192.168.1.21' },
    { id: 'd', name: 'Bodega', active: false },
  ] }] }],
};

const noNvrTree = { buildings: [{ id: 'b2', name: 'Sur', nvrs: [] }] };

test('inventory preserves single form submit, dirty guard and sticky save affordances', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const { default: Inventory } = await server.ssrLoadModule('/src/Inventory.jsx');
    for (const [label, view] of [['cameras', 'cameras'], ['infrastructure', 'infrastructure']]) {
      const html = renderToStaticMarkup(React.createElement(Inventory, { inventory: inventoryTree, initialView: view, onSaved() {} }));
      assert.equal((html.match(/<form/g) || []).length, 1, label);
      assert.match(html, /class="actionbar" aria-label="Guardar cambios del inventario"/);
      assert.match(html, /Sin cambios pendientes/);
      assert.match(html, /type="submit" disabled="">Guardar inventario</);
      assert.match(html, /disabled="">Descartar cambios</);
      assert.match(html, /class="actionbar-actions"/);
      assert.doesNotMatch(html, /Cambios sin guardar/);
    }
    const source = await readFile(new URL('../src/Inventory.jsx', import.meta.url), 'utf8');
    assert.match(source, /beforeunload/);
    assert.match(source, /onDirtyChange/);
    assert.match(source, /onBusyChange/);
    assert.match(source, /initialEditingIds/);
    assert.match(source, /data-node-focus/);
    assert.match(source, /window\.confirm\('¿Descartar todos los cambios sin guardar del inventario\?'\)/);
    const { missingNamesView } = await server.ssrLoadModule('/src/Inventory.jsx');
    assert.equal(missingNamesView(inventoryTree), null);
    assert.equal(missingNamesView({ buildings: [{ id: 'b', name: 'Norte', nvrs: [{ id: 'n', name: '', cameras: [] }] }] }), 'infrastructure');
    assert.equal(missingNamesView({ buildings: [{ id: 'b', name: '', nvrs: [] }] }), 'infrastructure');
    assert.equal(missingNamesView({ buildings: [{ id: 'b', name: 'Norte', nvrs: [{ id: 'n', name: 'NVR', cameras: [{ id: 'c', name: '   ', active: true }] }] }] }), 'cameras');
  } finally { await server.close(); }
});

test('inventory renders tabular cameras and infrastructure views with IP and location fields', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const { default: Inventory } = await server.ssrLoadModule('/src/Inventory.jsx');
    const cameras = renderToStaticMarkup(React.createElement(Inventory, { inventory: inventoryTree, initialView: 'cameras', onSaved() {} }));
    assert.equal((cameras.match(/<form/g) || []).length, 1);
    assert.match(cameras, /actionbar/);
    assert.match(cameras, /Sin cambios pendientes/);
    assert.match(cameras, /Descartar cambios/);
    assert.match(cameras, /aria-label="Vistas de inventario"/);
    assert.match(cameras, /aria-pressed="true">Cámaras · 3</);
    assert.match(cameras, /aria-pressed="false">Edificios y NVRs · 1\/1</);
    assert.match(cameras, /2 activas · 1 inactiva/);
    assert.match(cameras, /<table class="inv-table"/);
    assert.match(cameras, /<th[^>]*>Cámara<\/th>/);
    assert.match(cameras, /<th[^>]*>Edificio \/ NVR<\/th>/);
    assert.match(cameras, /<th[^>]*>IP<\/th>/);
    assert.match(cameras, /<th[^>]*>Ubicación<\/th>/);
    assert.match(cameras, /<th[^>]*>Estado<\/th>/);
    // Clean read mode: names, locations and IPs render as text, never as inputs.
    assert.match(cameras, /<strong class="inv-read-cell">Acceso<\/strong>/);
    assert.match(cameras, /Acceso principal/);
    assert.match(cameras, /aria-label="Copiar IP 192\.168\.1\.20"/);
    assert.match(cameras, /class="ip-chip-btn"/);
    assert.match(cameras, />Editar</);
    assert.match(cameras, /aria-label="Editar cámara Acceso"/);
    assert.match(cameras, /aria-label="Eliminar cámara Patio"/);
    assert.match(cameras, /aria-label="Eliminar cámara Bodega"/);
    assert.doesNotMatch(cameras, /aria-label="Nombre de cámara/);
    assert.doesNotMatch(cameras, /aria-label="IP de cámara/);
    assert.doesNotMatch(cameras, /aria-label="Ubicación de cámara/);
    assert.doesNotMatch(cameras, /class="input-mono"/);
    assert.match(cameras, /Buscar cámara, IP, ubicación, NVR o edificio…/);
    assert.match(cameras, /Todos los edificios/);
    assert.match(cameras, /Todos los NVRs/);
    assert.match(cameras, /aria-label="NVR destino para nuevas cámaras"/);
    assert.match(cameras, /aria-label="Cantidad de cámaras a crear"/);
    assert.match(cameras, /\+ Alta rápida/);
    assert.match(cameras, /\+ Agregar cámara/);
    assert.match(cameras, /class="inv-create-bar"/);
    assert.match(cameras, /class="inv-toolbar"/);
    assert.doesNotMatch(cameras, /Ver cámaras/);

    const editingCameras = renderToStaticMarkup(React.createElement(Inventory, {
      inventory: inventoryTree, initialView: 'cameras', initialEditingIds: ['a'], onSaved() {},
    }));
    assert.match(editingCameras, /class="inv-row-editing"/);
    assert.match(editingCameras, /aria-label="Nombre de cámara Acceso"/);
    assert.match(editingCameras, /aria-label="IP de cámara Acceso"/);
    assert.match(editingCameras, /aria-label="Ubicación de cámara Acceso"/);
    assert.match(editingCameras, /class="input-mono"/);
    assert.match(editingCameras, /data-node-focus="a"/);
    assert.match(editingCameras, />Listo</);
    assert.doesNotMatch(editingCameras, /aria-label="Editar cámara Acceso"/);
    // Rows that are not being edited keep their read mode rendering.
    assert.match(editingCameras, /aria-label="Editar cámara Patio"/);
    assert.match(editingCameras, /aria-label="Nombre de cámara Acceso" required/);

    const infrastructure = renderToStaticMarkup(React.createElement(Inventory, { inventory: inventoryTree, initialView: 'infrastructure', onSaved() {} }));
    assert.equal((infrastructure.match(/<form/g) || []).length, 1);
    assert.match(infrastructure, /Sin cambios pendientes/);
    assert.equal((infrastructure.match(/<table class="inv-table"/g) || []).length, 2);
    assert.match(infrastructure, /aria-pressed="true">Edificios y NVRs · 1\/1</);
    assert.match(infrastructure, /aria-pressed="false">Cámaras · 3</);
    assert.match(infrastructure, /<th[^>]*>Edificio<\/th>/);
    assert.match(infrastructure, /<th[^>]*>NVR \/ Grabador<\/th>/);
    assert.match(infrastructure, /<th[^>]*>NVRs<\/th>/);
    assert.match(infrastructure, /<th[^>]*>IP<\/th>/);
    assert.match(infrastructure, /<th[^>]*>Ubicación<\/th>/);
    assert.match(infrastructure, /2\/3 activas/);
    assert.match(infrastructure, /<strong class="inv-read-cell">Norte<\/strong>/);
    assert.match(infrastructure, /Campus norte/);
    assert.match(infrastructure, /<strong class="inv-read-cell">Recepción<\/strong>/);
    assert.match(infrastructure, /192\.168\.1\.10/);
    assert.match(infrastructure, /aria-label="Copiar IP 192\.168\.1\.10"/);
    assert.match(infrastructure, /Rack A/);
    assert.match(infrastructure, /aria-label="Editar edificio Norte"/);
    assert.match(infrastructure, /aria-label="Editar NVR Recepción"/);
    assert.doesNotMatch(infrastructure, /aria-label="Nombre del edificio/);
    assert.doesNotMatch(infrastructure, /aria-label="Nombre del NVR/);
    assert.doesNotMatch(infrastructure, /aria-label="IP del NVR/);
    assert.doesNotMatch(infrastructure, /class="input-mono"/);
    assert.match(infrastructure, /\+ NVR/);
    assert.match(infrastructure, /\+ Agregar edificio/);
    assert.match(infrastructure, /\+ Agregar NVR/);
    assert.match(infrastructure, /Ver cámaras/);
    assert.match(infrastructure, /Eliminar edificio/);
    assert.match(infrastructure, /Eliminar NVR/);
    assert.match(infrastructure, /Buscar edificio, NVR, IP o ubicación…/);
    assert.match(infrastructure, /class="inv-section-head"/);
    assert.match(infrastructure, /aria-label="Edificio destino para nuevos NVRs"/);

    const editingInfrastructure = renderToStaticMarkup(React.createElement(Inventory, {
      inventory: inventoryTree, initialView: 'infrastructure', initialEditingIds: ['b', 'n'], onSaved() {},
    }));
    assert.match(editingInfrastructure, /class="inv-row-editing"/);
    assert.match(editingInfrastructure, /aria-label="Nombre del edificio 1"/);
    assert.match(editingInfrastructure, /aria-label="Ubicación del edificio 1"/);
    assert.match(editingInfrastructure, /aria-label="Nombre del NVR Recepción"/);
    assert.match(editingInfrastructure, /aria-label="IP del NVR Recepción"/);
    assert.match(editingInfrastructure, /aria-label="Ubicación del NVR Recepción"/);
    assert.match(editingInfrastructure, /class="input-mono"/);
    assert.match(editingInfrastructure, /data-node-focus="n"/);
    assert.match(editingInfrastructure, />Listo</);
    assert.doesNotMatch(editingInfrastructure, /aria-label="Editar NVR Recepción"/);

    const blankRow = renderToStaticMarkup(React.createElement(Inventory, {
      inventory: { buildings: [{ id: 'b3', name: '', nvrs: [] }] }, initialView: 'infrastructure', onSaved() {},
    }));
    assert.match(blankRow, /aria-label="Nombre del edificio 1"/);

    const defaultView = renderToStaticMarkup(React.createElement(Inventory, { inventory: inventoryTree, onSaved() {} }));
    assert.match(defaultView, /aria-pressed="true">Cámaras · 3</);
    assert.match(defaultView, /aria-label="NVR destino para nuevas cámaras"/);
    assert.match(defaultView, /aria-label="Editar cámara Acceso"/);
    const emptyDefault = renderToStaticMarkup(React.createElement(Inventory, { inventory: noNvrTree, onSaved() {} }));
    assert.match(emptyDefault, /aria-pressed="true">Edificios y NVRs · 1\/0</);
    assert.match(emptyDefault, /Sin NVRs registrados/);

    const noNvrCameras = renderToStaticMarkup(React.createElement(Inventory, { inventory: noNvrTree, initialView: 'cameras', onSaved() {} }));
    assert.match(noNvrCameras, /Aún no hay NVRs configurados/);
    assert.match(noNvrCameras, /Ir a Edificios y NVRs/);

    const { default: Capture } = await server.ssrLoadModule('/src/Capture.jsx');
    const { markNvrStatus } = await server.ssrLoadModule('/src/control.mjs');
    const captureProps = {
      date: '2026-11-11', responsible: 'Ana', filter: 'all',
      setFilter() {}, setDraft() {}, remember() {}, validate() {},
    };
    const capture = renderToStaticMarkup(React.createElement(Capture, {
      ...captureProps, draft: createDraft(inventoryTree),
    }));
    assert.match(capture, /class="camera-meta"/);
    assert.match(capture, /class="ip-chip-btn"/);
    assert.match(capture, /aria-label="Copiar IP 192\.168\.1\.20"/);
    assert.match(capture, /Acceso principal/);
    assert.match(capture, /class="building-toggle"/);
    assert.match(capture, /aria-expanded="true"/);
    assert.match(capture, /class="building-chevron"/);
    assert.match(capture, /class="building-badges"/);
    assert.match(capture, /class="nvr-bulk-btn"/);
    assert.match(capture, /Falla en todo el NVR/);
    assert.match(capture, /aria-label="Marcar falla en todo el NVR Recepción"/);
    assert.match(capture, /class="nvr-heading-meta"/);
    assert.match(capture, /Buscar cámara, IP, ubicación, NVR o edificio…/);
    assert.doesNotMatch(capture, /Ingresa tu nombre en Responsable/);
    assert.doesNotMatch(capture, /Se recuperó tu borrador local de hoy/);
    assert.doesNotMatch(capture, /%/);
    assert.equal((capture.match(/<form/g) || []).length, 1);

    const anonymous = renderToStaticMarkup(React.createElement(Capture, {
      ...captureProps, responsible: '', draft: createDraft(inventoryTree),
    }));
    assert.match(anonymous, /class="actionbar-hint"/);
    assert.match(anonymous, /Ingresa tu nombre en Responsable para habilitar la validación\./);

    const restored = renderToStaticMarkup(React.createElement(Capture, {
      ...captureProps, draft: createDraft(inventoryTree), draftRestored: true, onDiscardDraft() {},
    }));
    assert.match(restored, /class="draft-restored-banner"/);
    assert.match(restored, /Se recuperó tu borrador local de hoy\./);
    assert.match(restored, /Descartar borrador/);

    const allFailed = markNvrStatus(createDraft(inventoryTree), 'n', 'failure');
    const bulkRestore = renderToStaticMarkup(React.createElement(Capture, {
      ...captureProps, draft: allFailed,
    }));
    assert.match(bulkRestore, /Restaurar NVR a OK/);
    assert.match(bulkRestore, /aria-label="Restaurar NVR Recepción a OK"/);
    assert.match(bulkRestore, /class="nvr-bulk-btn nvr-bulk-restore"/);
    assert.match(bulkRestore, /class="pill-count pill-danger">2 fallas</);
    assert.match(bulkRestore, /2 cámaras · 2 fallas/);
  } finally { await server.close(); }
});

test('app shell exposes the calendar route and wires history filters, CSV export and direct printing', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const { default: App } = await server.ssrLoadModule('/src/App.jsx');
    const shell = renderToStaticMarkup(React.createElement(App));
    assert.match(shell, /Calendario/);
    assert.match(shell, /aria-current="page"/);
    assert.match(shell, /Revisión del día/);
    const appSource = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
    assert.match(appSource, /extractRecurrentFailures/);
    assert.match(appSource, /<Calendar/);
    assert.match(appSource, /availableReviewMonths/);
    assert.match(appSource, /filterReviews/);
    assert.match(appSource, /reviewsToCsv/);
    assert.match(appSource, /reportToCsv/);
    assert.match(appSource, /bitacora-historial\.csv/);
    assert.match(appSource, /bitacora-\$\{report\.reviewDate\}\.csv/);
    assert.match(appSource, /Buscar por responsable o fecha…/);
    assert.match(appSource, /Todos los meses/);
    assert.match(appSource, /Solo con fallas/);
    assert.match(appSource, /Exportar CSV/);
    assert.match(appSource, /Imprimir hoy/);
    assert.match(appSource, /afterprint/);
    assert.match(appSource, /printTarget/);
    assert.match(appSource, /onPrintReview/);
    assert.match(appSource, /loadSavedDraft/);
    assert.match(appSource, /saveDraftState/);
    assert.match(appSource, /clearSavedDraft/);
    assert.match(appSource, /validationSummaryMessage/);
    assert.match(appSource, /draftRestored/);
    assert.match(appSource, /onDiscardDraft/);
    assert.match(appSource, /window\.confirm\(validationSummaryMessage/);
    assert.doesNotMatch(appSource, /\d+%/);
  } finally { await server.close(); }
});

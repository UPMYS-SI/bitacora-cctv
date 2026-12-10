import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';
import { createDraft, reviewPayload } from '../src/domain.mjs';

/** Boots a Vite SSR server so .jsx modules can be rendered without a browser. */
async function withServer(body) {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    return await body(path => server.ssrLoadModule(path));
  } finally {
    await server.close();
  }
}

const render = element => renderToStaticMarkup(element);
const formCount = html => (html.match(/<form/g) || []).length;
const sourceFile = name => readFile(new URL(`../src/${name}`, import.meta.url), 'utf8');

const tree = { buildings: [{ id: 'b', name: 'Norte', nvrs: [{ id: 'n', name: 'Recepción', cameras: [{ id: 'a', name: 'Acceso', active: true }, { id: 'c', name: 'Patio', active: true }] }] }] };

test('daily UX: direct choices, global filtered payload, provisional status and accessible sticky actions', async () => {
  await withServer(async load => {
    const { selectStatus, visibleEntries, formatDate } = await load('/src/ux.mjs');
    const { default: Capture } = await load('/src/Capture.jsx');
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

    const props = { date: '2026-11-11', responsible: 'Ana', setDraft() {}, remember() {}, validate() {} };
    const html = render(React.createElement(Capture, { ...props, draft, filter: 'failures', setFilter() {} }));
    assert.equal(formCount(html), 1);
    assert.match(html, /aria-label="Resumen de toda la revisión"/);
    assert.match(html, /aria-label="Estado provisional de la revisión"/);
    assert.match(html, /Estado provisional · 1 OK provisional · 1 falla/);
    assert.match(html, /Sin confirmar hasta validar/);
    assert.match(html, /role="group" aria-label="Filtrar cámaras"/);
    assert.match(html, /aria-pressed="true"/);
    assert.match(html, /class="actionbar" aria-label="Validar revisión completa"/);
    assert.match(html, /2 cámaras · 1 falla/);
    assert.match(html, /Validar y guardar revisión/);
    assert.match(html, /todas las ubicaciones/);
    assert.match(html, /Pendiente/);
    assert.doesNotMatch(html, /Patio|\d+%/);
    assert.doesNotMatch(html, /href="#location-/);
    assert.match(html, /1 falla</);
    assert.match(html, /1 visible</);
    assert.match(html, /1 cámara visible</);
    assert.doesNotMatch(html, /1 fallas|1 visibles|1 cámaras visibles/);
    const multiDraft = { ...draft, entries: [...draft.entries, { ...draft.entries[0], cameraId: 'other', buildingId: 'other', buildingName: 'Sur' }] };
    const multi = render(React.createElement(Capture, { ...props, draft: multiDraft, responsible: '', filter: 'all', setFilter() {} }));
    assert.match(multi, /href="#location-/);
    const all = render(React.createElement(Capture, { ...props, draft: initial, responsible: '', filter: 'all', setFilter() {} }));
    assert.match(all, /Patio/);
    assert.match(all, /OK provisional/);
    assert.match(all, /Estado provisional · 2 OK provisional · 0 fallas/);

    const { default: Inventory } = await load('/src/Inventory.jsx');
    const inventory = render(React.createElement(Inventory, { inventory: tree, onSaved() {} }));
    assert.match(inventory, /class="actionbar" aria-label="Guardar cambios del inventario"/);
    assert.match(inventory, /Sin cambios pendientes/);

    const { default: Report } = await load('/src/Report.jsx');
    const reportEntries = draft.entries.map((entry, idx) => idx === 0
      ? { ...entry, cameraIp: '192.168.1.20', cameraLocation: 'Acceso principal' }
      : entry);
    const report = render(React.createElement(Report, { review: { responsible: 'Ana', reviewDate: '2026-11-11', createdAt: '2026-11-11T12:00:00Z', entries: reportEntries } }));
    assert.match(report, /Firma del responsable/);
    assert.match(report, /Nombre y firma de supervisión/);
    assert.match(report, /Patio/);
    assert.match(report, /192\.168\.1\.20 · Acceso principal/);
    assert.match(report, /Acceso \(192\.168\.1\.20\):/);

    const css = await sourceFile('styles.css');
    for (const selector of ['.ip-chip-btn', '.ip-chip-copied', '.inv-read-cell', '.inv-empty-val',
      '.actionbar', '.actionbar-actions', '.actionbar-hint', '.building-toggle', '.building-chevron',
      '.building-badges', '.nvr-heading-meta', '.nvr-bulk-btn', '.draft-restored-banner',
      '.data-table-scroll', '.inv-table', '.calendar-grid', '.saas-sidebar', '.app-shell',
      '.report-camera-meta', '.ui-card', '.ui-tooltip-bubble']) {
      assert.ok(css.includes(selector), `missing styles for ${selector}`);
    }
    // Sticky headers for the tabular views; long tables scroll inside their card.
    assert.match(css, /\.inv-table thead th \{[^}]*position: sticky;/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(css, /env\(safe-area-inset-bottom\)/);
    assert.match(css, /:focus-visible/);
    // A4 portrait, 14 mm margins: print shows the report only.
    assert.match(css, /@page \{ size: A4 portrait; margin: 14mm; \}/);
    assert.match(css, /\.app-shell \{ display: none !important; \}/);
    assert.match(css, /\.print-surface \{ display: block !important; \}/);
  });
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

test('monthly calendar shows Mon-Wed-Fri compliance, legend, selectable days and selected-date detail', async () => {
  await withServer(async load => {
    const { default: Calendar } = await load('/src/Calendar.jsx');
    const html = render(React.createElement(Calendar, {
      reviews: monthlyReviews, todayDate: '2026-01-15', initialDate: '2026-01-01',
      onOpenReview() {}, onPrintReview() {}, onGoToCapture() {},
    }));
    assert.match(html, /aria-label="Calendario de revisiones"/);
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
    // Visual legend explains every state the grid can show.
    assert.match(html, /aria-label="Leyenda de estados"/);
    for (const legend of ['Completada OK', 'Con fallas', 'Extraordinaria', 'Faltante', 'Hoy pendiente', 'Programada']) {
      assert.ok(html.includes(legend), `missing legend entry ${legend}`);
    }
    // Each day is a selectable button that announces its own state.
    assert.equal((html.match(/aria-pressed="/g) || []).length, 31);
    assert.equal((html.match(/aria-pressed="true"/g) || []).length, 1);
    assert.match(html, /aria-pressed="true" aria-label="jueves, 15 de enero de 2026 — revisión de hoy pendiente de validación"/);
    assert.match(html, /aria-label="lunes, 5 de enero de 2026 — revisión programada validada sin fallas"/);
    assert.match(html, /aria-label="miércoles, 7 de enero de 2026 — revisión programada validada con 2 fallas"/);
    assert.match(html, /aria-label="viernes, 2 de enero de 2026 — revisión programada faltante"/);
    assert.match(html, /Validado OK/);
    assert.match(html, /Con fallas · 2/);
    // Selected-date detail panel with report and print shortcuts.
    const reviewed = render(React.createElement(Calendar, {
      reviews: monthlyReviews, todayDate: '2026-02-15', initialDate: '2026-01-01',
      onOpenReview() {}, onPrintReview() {}, onGoToCapture() {},
    }));
    assert.match(reviewed, /aria-pressed="true" aria-label="sábado, 10 de enero de 2026 — revisión extraordinaria validada fuera de lunes, miércoles y viernes"/);
    assert.match(reviewed, /aria-label="Detalle de la fecha seleccionada"/);
    assert.match(reviewed, /Detalle de la fecha/);
    assert.match(reviewed, /Sábado, 10 de enero de 2026/);
    assert.match(reviewed, /2026-01-10/);
    assert.match(reviewed, /Responsable<\/dt><dd[^>]*>Ana</);
    assert.match(reviewed, /Abrir reporte completo/);
    assert.match(reviewed, /Imprimir reporte/);
    const february = render(React.createElement(Calendar, {
      reviews: monthlyReviews, todayDate: '2026-01-15', initialDate: '2026-02-01', onOpenReview() {},
    }));
    assert.match(february, /0 de 0/);
    assert.doesNotMatch(february, /Abrir reporte completo/);
    assert.match(february, /Sin selección/);
    assert.match(february, /Selecciona una fecha en el calendario para consultar su estado y detalle de revisión\./);
  });
});

test('capture shows recurrence alerts, provisional bar, NVR bulk confirmation and 1-click failure chips', async () => {
  await withServer(async load => {
    const { selectStatus } = await load('/src/ux.mjs');
    const { default: Capture } = await load('/src/Capture.jsx');
    const failed = selectStatus(createDraft(managedTree), 'a', 'failure');
    failed.entries[0].observation = 'Sin señal';
    const props = { date: '2026-11-11', responsible: 'Ana', setFilter() {}, setDraft() {}, remember() {}, validate() {} };
    const html = render(React.createElement(Capture, {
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
    assert.match(html, /role="group" aria-label="Motivos rápidos de Acceso"/);
    assert.match(html, /Estado provisional · 1 OK provisional · 1 falla/);
    assert.match(html, /Sin confirmar hasta validar/);
    assert.doesNotMatch(html, /%/);
    assert.equal(formCount(html), 1);
    const searched = render(React.createElement(Capture, { ...props, draft: failed, filter: 'all', initialSearch: 'zzz' }));
    assert.match(searched, /No hay cámaras que coincidan con la búsqueda/);
    assert.match(searched, /Limpiar búsqueda/);
    assert.doesNotMatch(searched, /Patio|Acceso/);
    // Global counts stay unfiltered by the search box.
    assert.match(searched, /2 cámaras · 1 falla/);
    const noFailures = render(React.createElement(Capture, { ...props, draft: createDraft(managedTree), filter: 'failures', setFilter() {} }));
    assert.match(noFailures, /No hay fallas registradas\. Usa Todos para seguir revisando\./);
    const existing = render(React.createElement(Capture, {
      ...props, draft: createDraft(managedTree), filter: 'all', onPrintReview() {},
      existing: { id: 'r1', reviewDate: '2026-11-11', responsible: 'Ana' },
    }));
    assert.match(existing, /aria-label="Revisión validada de esta fecha"/);
    assert.match(existing, /Abrir reporte diario/);
    assert.match(existing, /Imprimir bitácora de hoy/);
    assert.doesNotMatch(existing, /<form/);
    assert.doesNotMatch(existing, /Validar y guardar revisión/);

    // Bulk NVR actions ask for confirmation through the accessible dialog instead of window.confirm().
    const captureSource = await sourceFile('Capture.jsx');
    assert.match(captureSource, /<ConfirmDialog/);
    assert.match(captureSource, /setBulkTarget/);
    assert.match(captureSource, /Marcar falla en todo el NVR/);
    assert.match(captureSource, /Restaurar NVR a OK/);
    assert.doesNotMatch(captureSource, /window\.confirm/);
    const { default: ConfirmDialog } = await load('/src/components/ui/ConfirmDialog.jsx');
    const bulkDialog = render(React.createElement(ConfirmDialog, {
      open: true,
      title: 'Marcar falla en todo el NVR Recepción',
      description: 'Se marcarán 3 cámaras del NVR Recepción como falla provisional.',
      confirmLabel: 'Marcar falla en todo el NVR',
      cancelLabel: 'Cancelar',
      tone: 'danger',
    }));
    assert.match(bulkDialog, /role="alertdialog"/);
    assert.match(bulkDialog, /aria-modal="true"/);
    assert.match(bulkDialog, /aria-labelledby="[^"]+"/);
    assert.match(bulkDialog, /aria-describedby="[^"]+"/);
    assert.match(bulkDialog, /Marcar falla en todo el NVR<\/button>/);
    assert.match(bulkDialog, /Cancelar<\/button>/);
  });
});

const inventoryTree = {
  buildings: [{ id: 'b', name: 'Norte', location: 'Campus norte', nvrs: [{ id: 'n', name: 'Recepción', ip: '192.168.1.10', location: 'Rack A', cameras: [
    { id: 'a', name: 'Acceso', active: true, ip: '192.168.1.20', location: 'Acceso principal' },
    { id: 'c', name: 'Patio', active: true, ip: '192.168.1.21' },
    { id: 'd', name: 'Bodega', active: false },
  ] }] }],
};

const noNvrTree = { buildings: [{ id: 'b2', name: 'Sur', nvrs: [] }] };

test('inventory preserves single form submit, dirty guard, drawer editing and sticky save affordances', async () => {
  await withServer(async load => {
    const { default: Inventory, missingNamesView } = await load('/src/Inventory.jsx');
    for (const view of ['cameras', 'infrastructure']) {
      const html = render(React.createElement(Inventory, { inventory: inventoryTree, initialView: view, onSaved() {} }));
      assert.equal(formCount(html), 1, view);
      assert.match(html, /class="actionbar" aria-label="Guardar cambios del inventario"/);
      assert.match(html, /Sin cambios pendientes/);
      assert.match(html, /type="submit"[^>]*disabled="">Guardar inventario</);
      assert.match(html, /disabled="">Descartar cambios</);
      assert.match(html, /class="actionbar-actions"/);
      assert.doesNotMatch(html, /Cambios sin guardar/);
      // The drawer only mounts on demand; nothing modal leaks into the static form.
      assert.doesNotMatch(html, /role="dialog"/);
      assert.doesNotMatch(html, /role="alertdialog"/);
      assert.doesNotMatch(html, /\d+%/);
    }

    const source = await sourceFile('Inventory.jsx');
    assert.match(source, /beforeunload/);
    assert.match(source, /onDirtyChange/);
    assert.match(source, /onBusyChange/);
    assert.match(source, /<Sheet/);
    assert.match(source, /<ConfirmDialog/);
    assert.doesNotMatch(source, /window\.confirm/);
    // Create/edit drawer and confirmations live outside the single inventory <form>.
    const formEnd = source.indexOf('</form>');
    assert.ok(formEnd > 0, 'inventory must render a form');
    assert.ok(formEnd < source.indexOf('<Sheet'), 'Sheet drawer must be rendered outside the inventory form');
    assert.ok(formEnd < source.indexOf('<ConfirmDialog'), 'ConfirmDialog must be rendered outside the inventory form');
    assert.match(source, /Se descartarán los cambios sin guardar y el inventario volverá al último estado confirmado por el servidor\./);
    assert.match(source, /El cambio se aplica al guardar el inventario\./);
    assert.match(source, /Eliminar edificio/);
    assert.match(source, /Eliminar NVR/);
    assert.match(source, /Eliminar cámara/);

    assert.equal(missingNamesView(inventoryTree), null);
    assert.equal(missingNamesView({ buildings: [{ id: 'b', name: 'Norte', nvrs: [{ id: 'n', name: '', cameras: [] }] }] }), 'infrastructure');
    assert.equal(missingNamesView({ buildings: [{ id: 'b', name: '', nvrs: [] }] }), 'infrastructure');
    assert.equal(missingNamesView({ buildings: [{ id: 'b', name: 'Norte', nvrs: [{ id: 'n', name: 'NVR', cameras: [{ id: 'c', name: '   ', active: true }] }] }] }), 'cameras');
  });
});

test('inventory renders tabular cameras and infrastructure views with IP, location and contextual menus', async () => {
  await withServer(async load => {
    const { default: Inventory } = await load('/src/Inventory.jsx');
    const cameras = render(React.createElement(Inventory, { inventory: inventoryTree, initialView: 'cameras', onSaved() {} }));
    assert.equal(formCount(cameras), 1);
    assert.match(cameras, /class="actionbar" aria-label="Guardar cambios del inventario"/);
    assert.match(cameras, /Sin cambios pendientes/);
    assert.match(cameras, /Descartar cambios/);
    assert.match(cameras, /aria-label="Vistas de inventario"/);
    assert.match(cameras, /aria-pressed="true">Cámaras · 3</);
    assert.match(cameras, /aria-pressed="false">Edificios y NVRs · 1\/1</);
    assert.match(cameras, /1 NVR · 2 activas · 1 inactiva/);
    assert.match(cameras, /<table class="inv-table"/);
    assert.match(cameras, /class="data-table-scroll"/);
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
    // Contextual row actions are collapsed into an accessible dropdown menu.
    assert.equal((cameras.match(/aria-haspopup="menu"/g) || []).length, 3);
    assert.match(cameras, /aria-expanded="false"/);
    assert.match(cameras, /aria-label="Acciones para cámara Acceso"/);
    assert.match(cameras, /aria-label="Acciones para cámara Patio"/);
    assert.match(cameras, /aria-label="Acciones para cámara Bodega"/);
    assert.doesNotMatch(cameras, /role="menu"/);
    // Active switch toggle per row.
    assert.match(cameras, /role="switch" aria-checked="true" aria-label="Desactivar cámara Acceso"/);
    assert.match(cameras, /role="switch" aria-checked="false" aria-label="Activar cámara Bodega"/);
    assert.doesNotMatch(cameras, /aria-label="Nombre de cámara/);
    assert.doesNotMatch(cameras, /aria-label="IP de cámara/);
    assert.doesNotMatch(cameras, /aria-label="Ubicación de cámara/);
    assert.doesNotMatch(cameras, /class="input-mono"/);
    assert.match(cameras, /Buscar cámara, IP, ubicación, NVR o edificio…/);
    assert.match(cameras, /Todos los edificios/);
    assert.match(cameras, /Todos los NVRs/);
    assert.match(cameras, /aria-label="NVR destino para nuevas cámaras"/);
    assert.match(cameras, /aria-label="Prefijo de las cámaras nuevas"/);
    assert.match(cameras, /aria-label="Cantidad de cámaras a crear"/);
    assert.match(cameras, /\+ Alta rápida/);
    assert.match(cameras, /\+ Agregar cámara/);
    assert.doesNotMatch(cameras, /Ver cámaras/);

    const infrastructure = render(React.createElement(Inventory, { inventory: inventoryTree, initialView: 'infrastructure', onSaved() {} }));
    assert.equal(formCount(infrastructure), 1);
    assert.match(infrastructure, /Sin cambios pendientes/);
    assert.equal((infrastructure.match(/<table class="inv-table"/g) || []).length, 2);
    assert.equal((infrastructure.match(/class="data-table-scroll"/g) || []).length, 2);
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
    assert.equal((infrastructure.match(/aria-haspopup="menu"/g) || []).length, 2);
    assert.match(infrastructure, /aria-label="Acciones para edificio Norte"/);
    assert.match(infrastructure, /aria-label="Acciones para NVR Recepción"/);
    assert.doesNotMatch(infrastructure, /aria-label="Nombre del edificio/);
    assert.doesNotMatch(infrastructure, /aria-label="Nombre del NVR/);
    assert.doesNotMatch(infrastructure, /aria-label="IP del NVR/);
    assert.doesNotMatch(infrastructure, /class="input-mono"/);
    assert.match(infrastructure, /\+ Agregar edificio/);
    assert.match(infrastructure, /\+ Agregar NVR/);
    assert.match(infrastructure, /Buscar edificio, NVR, IP o ubicación…/);

    const blankRow = render(React.createElement(Inventory, {
      inventory: { buildings: [{ id: 'b3', name: '', nvrs: [] }] }, initialView: 'infrastructure', onSaved() {},
    }));
    assert.match(blankRow, /class="inv-read-cell">Edificio 1</);

    const defaultView = render(React.createElement(Inventory, { inventory: inventoryTree, onSaved() {} }));
    assert.match(defaultView, /aria-pressed="true">Cámaras · 3</);
    assert.match(defaultView, /aria-label="NVR destino para nuevas cámaras"/);
    assert.match(defaultView, /aria-label="Acciones para cámara Acceso"/);
    const emptyDefault = render(React.createElement(Inventory, { inventory: noNvrTree, onSaved() {} }));
    assert.match(emptyDefault, /aria-pressed="true">Edificios y NVRs · 1\/0</);
    assert.match(emptyDefault, /Sin NVRs registrados/);

    const noNvrCameras = render(React.createElement(Inventory, { inventory: noNvrTree, initialView: 'cameras', onSaved() {} }));
    assert.match(noNvrCameras, /Aún no hay NVRs configurados/);
    assert.match(noNvrCameras, /Ir a Edificios y NVRs/);

    const { default: Capture } = await load('/src/Capture.jsx');
    const { markNvrStatus } = await load('/src/control.mjs');
    const captureProps = {
      date: '2026-11-11', responsible: 'Ana', filter: 'all',
      setFilter() {}, setDraft() {}, remember() {}, validate() {},
    };
    const capture = render(React.createElement(Capture, {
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
    assert.equal(formCount(capture), 1);

    const anonymous = render(React.createElement(Capture, {
      ...captureProps, responsible: '', draft: createDraft(inventoryTree),
    }));
    assert.match(anonymous, /class="actionbar-hint"/);
    assert.match(anonymous, /Ingresa tu nombre en Responsable para habilitar la validación\./);

    const restored = render(React.createElement(Capture, {
      ...captureProps, draft: createDraft(inventoryTree), draftRestored: true, onDiscardDraft() {},
    }));
    assert.match(restored, /class="draft-restored-banner"/);
    assert.match(restored, /Se recuperó tu borrador local de hoy\./);
    assert.match(restored, /Descartar borrador/);

    const allFailed = markNvrStatus(createDraft(inventoryTree), 'n', 'failure');
    const bulkRestore = render(React.createElement(Capture, {
      ...captureProps, draft: allFailed,
    }));
    assert.match(bulkRestore, /Restaurar NVR a OK/);
    assert.match(bulkRestore, /aria-label="Restaurar NVR Recepción a OK"/);
    assert.match(bulkRestore, /class="nvr-bulk-btn nvr-bulk-restore"/);
    assert.match(bulkRestore, /class="pill-count pill-danger">2 fallas</);
    assert.match(bulkRestore, /2 cámaras · 2 fallas/);
  });
});

test('app shell exposes collapsible sidebar, mobile navigation, loading skeleton and print surface', async () => {
  await withServer(async load => {
    const { default: App } = await load('/src/App.jsx');
    const shell = render(React.createElement(App));
    assert.match(shell, /class="app-shell saas-layout"/);
    assert.match(shell, /aria-label="Navegación principal"/);
    assert.match(shell, /aria-label="Contraer barra lateral"/);
    assert.match(shell, /aria-expanded="true"/);
    assert.match(shell, /aria-label="Abrir navegación"/);
    assert.match(shell, /aria-current="page"/);
    assert.match(shell, /Revisión del día/);
    assert.match(shell, /Calendario/);
    // Skeleton loading state replaces the dashboard while data is in flight.
    assert.match(shell, /aria-label="Cargando bitácora"/);
    assert.match(shell, /Cargando inventario e historial…/);
    assert.match(shell, /class="print-surface"/);
    // Overlays and notifications only mount on demand.
    assert.doesNotMatch(shell, /role="dialog"/);
    assert.doesNotMatch(shell, /role="alertdialog"/);
    assert.doesNotMatch(shell, /aria-label="Notificaciones"/);
    assert.doesNotMatch(shell, /\d+%/);

    const appSource = await sourceFile('App.jsx');
    assert.match(appSource, /extractRecurrentFailures/);
    assert.match(appSource, /<Calendar/);
    assert.match(appSource, /<History/);
    assert.match(appSource, /<DashboardSkeleton/);
    assert.match(appSource, /<ToastViewport/);
    assert.match(appSource, /<ConfirmDialog/);
    assert.match(appSource, /availableReviewMonths/);
    assert.match(appSource, /filterReviews/);
    assert.match(appSource, /reviewsToCsv/);
    assert.match(appSource, /reportToCsv/);
    assert.match(appSource, /downloadCsv\('bitacora-historial\.csv'/);
    assert.match(appSource, /downloadCsv\(`bitacora-\$\{report\.reviewDate\}\.csv`/);
    assert.match(appSource, /afterprint/);
    assert.match(appSource, /printTarget/);
    assert.match(appSource, /onPrintReview/);
    assert.match(appSource, /<Report review=\{printTarget\} \/>/);
    assert.match(appSource, /loadSavedDraft/);
    assert.match(appSource, /saveDraftState/);
    assert.match(appSource, /clearSavedDraft/);
    assert.match(appSource, /validationSummaryMessage\(draft, date, responsible\)/);
    assert.match(appSource, /draftRestored/);
    assert.match(appSource, /onDiscardDraft/);
    assert.match(appSource, /sidebarCollapsed/);
    assert.match(appSource, /mobileMenuOpen/);
    assert.match(appSource, /onDirtyChange/);
    assert.match(appSource, /onBusyChange/);
    assert.match(appSource, /onNotify/);
    assert.doesNotMatch(appSource, /window\.confirm\(/);
    assert.doesNotMatch(appSource, /\d+%/);
  });
});

test('design system primitives keep accessible dialog, drawer, menu, toast and skeleton contracts', async () => {
  await withServer(async load => {
    const { default: ConfirmDialog } = await load('/src/components/ui/ConfirmDialog.jsx');
    const validation = render(React.createElement(ConfirmDialog, {
      open: true,
      title: 'Confirmar validación definitiva',
      description: 'Revisión del miércoles, 11 de noviembre de 2026 · 2 cámaras · 1 falla.',
      confirmLabel: 'Validar y guardar',
      cancelLabel: 'Seguir revisando',
      tone: 'primary',
    }));
    assert.match(validation, /role="alertdialog"/);
    assert.match(validation, /aria-modal="true"/);
    assert.match(validation, /aria-labelledby="[^"]+"/);
    assert.match(validation, /aria-describedby="[^"]+"/);
    assert.match(validation, /Confirmar validación definitiva/);
    assert.match(validation, /Validar y guardar<\/button>/);
    assert.match(validation, /Seguir revisando<\/button>/);
    assert.equal(render(React.createElement(ConfirmDialog, { open: false, title: 'x', description: 'y' })), '');

    const { default: Sheet } = await load('/src/components/ui/Sheet.jsx');
    const drawer = render(React.createElement(Sheet, {
      open: true, onClose() {}, title: 'Editar cámara', description: 'Actualiza los datos de la cámara seleccionada.',
      footer: React.createElement('button', { type: 'button' }, 'Guardar cambios'),
    }, React.createElement('input', { id: 'sheet-name', 'data-sheet-autofocus': true })));
    assert.match(drawer, /role="dialog"/);
    assert.match(drawer, /aria-modal="true"/);
    assert.match(drawer, /aria-labelledby="[^"]+"/);
    assert.match(drawer, /aria-describedby="[^"]+"/);
    assert.match(drawer, /Editar cámara/);
    assert.match(drawer, /aria-label="Cerrar panel"/);
    assert.match(drawer, /Guardar cambios/);
    assert.doesNotMatch(drawer, /<form/);
    assert.equal(render(React.createElement(Sheet, { open: false, onClose() {}, title: 'x' })), '');

    const { default: DropdownMenu } = await load('/src/components/ui/DropdownMenu.jsx');
    const menuTrigger = render(React.createElement(DropdownMenu, {
      label: 'Acciones para cámara Acceso',
      items: [{ key: 'edit', label: 'Editar cámara', onSelect() {} }],
    }));
    assert.match(menuTrigger, /aria-label="Acciones para cámara Acceso"/);
    assert.match(menuTrigger, /aria-haspopup="menu"/);
    assert.match(menuTrigger, /aria-expanded="false"/);
    assert.doesNotMatch(menuTrigger, /role="menu"/);
    const menuSource = await sourceFile('components/ui/DropdownMenu.jsx');
    assert.match(menuSource, /role="menu"/);
    assert.match(menuSource, /role="menuitem"/);
    assert.match(menuSource, /'Escape'/);
    assert.match(menuSource, /'ArrowDown'/);
    assert.match(menuSource, /'ArrowUp'/);
    assert.match(menuSource, /'Home'/);
    assert.match(menuSource, /'End'/);

    const { default: ToastViewport, default: Toast } = await load('/src/components/ui/Toast.jsx');
    assert.equal(render(React.createElement(Toast, { toasts: [] })), '');
    const success = render(React.createElement(ToastViewport, {
      toasts: [{ id: 't1', tone: 'success', title: 'Revisión validada y guardada', description: 'Registro inmutable del 2026-10-26.' }],
      onDismiss() {},
    }));
    assert.match(success, /aria-label="Notificaciones"/);
    assert.match(success, /role="status"/);
    assert.match(success, /aria-live="polite"/);
    assert.match(success, /Revisión validada y guardada/);
    assert.match(success, /Registro inmutable del 2026-10-26\./);
    assert.match(success, /aria-label="Cerrar notificación"/);
    const failure = render(React.createElement(ToastViewport, {
      toasts: [{ id: 't2', tone: 'error', title: 'No se pudo validar la revisión' }],
      onDismiss() {},
    }));
    assert.match(failure, /role="alert"/);
    assert.match(failure, /aria-live="assertive"/);

    const { DashboardSkeleton } = await load('/src/components/ui/Skeleton.jsx');
    const skeleton = render(React.createElement(DashboardSkeleton));
    assert.match(skeleton, /role="status"/);
    assert.match(skeleton, /aria-label="Cargando bitácora"/);
    assert.match(skeleton, /animate-pulse/);
  });
});

const historyReviews = [
  { id: 'r10', reviewDate: '2026-01-10', responsible: 'Ana', total: 4, failures: 0 },
  { id: 'r07', reviewDate: '2026-01-07', responsible: 'Luis', total: 4, failures: 2 },
];

test('history renders summary indicators, filters, search, empty states, print and CSV actions', async () => {
  await withServer(async load => {
    const { default: History } = await load('/src/History.jsx');
    const props = {
      reviews: historyReviews, filteredReviews: historyReviews, months: ['2026-01'],
      query: '', month: '', onlyFailures: false, busy: false,
      onQueryChange() {}, onMonthChange() {}, onToggleOnlyFailures() {}, onClearFilters() {},
      onRefresh() {}, onExportCsv() {}, onOpenReport() {}, onPrintReview() {},
    };
    const html = render(React.createElement(History, props));
    assert.match(html, /aria-label="Historial de revisiones"/);
    assert.match(html, /Historial de revisiones/);
    assert.match(html, /2 registros/);
    assert.match(html, /aria-label="Resumen del historial filtrado"/);
    assert.match(html, /Revisiones validadas/);
    assert.match(html, /Revisiones con incidencias/);
    assert.match(html, /Incidencias acumuladas/);
    assert.match(html, /aria-label="Buscar y filtrar historial"/);
    assert.match(html, /type="search"/);
    assert.match(html, /Buscar por responsable o fecha…/);
    assert.match(html, /Todos los meses/);
    assert.match(html, /aria-label="Filtrar por mes"/);
    assert.match(html, /Solo con fallas/);
    assert.match(html, /Exportar CSV/);
    assert.match(html, /Actualizar historial/);
    assert.match(html, /Registros validados/);
    assert.match(html, /class="data-table-scroll"/);
    assert.match(html, /<table class="inv-table"/);
    assert.match(html, /Abrir reporte/);
    assert.match(html, /aria-label="Imprimir reporte del sábado, 10 de enero de 2026"/);
    assert.match(html, /Sin fallas/);
    assert.match(html, /2 fallas/);
    assert.doesNotMatch(html, /Limpiar filtros/);
    assert.doesNotMatch(html, /\d+%/);

    const filtered = render(React.createElement(History, { ...props, query: 'ana', onlyFailures: true }));
    assert.match(filtered, /Revisiones filtradas/);
    assert.match(filtered, /aria-pressed="true"/);
    assert.match(filtered, /Limpiar filtros/);
    assert.match(filtered, /aria-label="Limpiar búsqueda"/);

    const emptyHistory = render(React.createElement(History, { ...props, reviews: [], filteredReviews: [] }));
    assert.match(emptyHistory, /Todavía no hay revisiones validadas/);
    assert.doesNotMatch(emptyHistory, /aria-label="Buscar y filtrar historial"/);

    const emptyFiltered = render(React.createElement(History, { ...props, filteredReviews: [] }));
    assert.match(emptyFiltered, /role="status"/);
    assert.match(emptyFiltered, /Sin revisiones con esos filtros/);
    assert.match(emptyFiltered, /Limpiar filtros/);
    assert.match(emptyFiltered, /aria-pressed="false"/);
  });
});

test('regression probes: print isolation, tooltip clipping, modal focus stability, storage warning, busy lock and singular calendar label', async () => {
  await withServer(async load => {
    // S3: Collapsed sidebar nav must not clip right-side absolute tooltips with overflow-y-auto.
    const { default: Sidebar } = await load('/src/components/Sidebar.jsx');
    const collapsed = render(React.createElement(Sidebar, {
      tab: 'capture', collapsed: true, mobileOpen: false,
      onToggleCollapse() {}, onOpenMobile() {}, onCloseMobile() {}, onNavigate() {},
      disabled: false, busy: false, duplicate: false, validated: false, existing: null,
      responsible: 'Ana', missedThisMonth: 1, validatedThisMonth: 3, reviewsCount: 5, activeCameras: 10,
      onPrintToday() {},
    }));
    const navClass = collapsed.match(/<nav aria-label="Secciones" class="([^"]+)"/)?.[1] || '';
    const tooltipSrc = await sourceFile('components/ui/Tooltip.jsx');
    if (!tooltipSrc.includes('createPortal')) {
      assert.doesNotMatch(navClass, /\boverflow-y-auto\b/, 'collapsed nav clips absolute right-side tooltips');
    }

    // S1/S7: Overlays outside .app-shell (ToastViewport, ConfirmDialog, Sheet, DropdownMenu) must be hidden in print media.
    const css = await sourceFile('styles.css');
    const printBlock = css.slice(css.indexOf('@media print'));
    const toastSrc = await sourceFile('components/ui/Toast.jsx');
    const dialogSrc = await sourceFile('components/ui/ConfirmDialog.jsx');
    const sheetSrc = await sourceFile('components/ui/Sheet.jsx');
    const menuSrc = await sourceFile('components/ui/DropdownMenu.jsx');
    assert.ok(
      /print:hidden/.test(toastSrc) || /toast|Notificaciones|#root > :not\(\.print-surface\)/.test(printBlock),
      'ToastViewport must be hidden during print',
    );
    assert.ok(
      /print:hidden/.test(dialogSrc) || /alertdialog|#root > :not\(\.print-surface\)/.test(printBlock),
      'ConfirmDialog must be hidden during print',
    );
    assert.match(sheetSrc, /print:hidden/, 'Sheet must be hidden during print');
    assert.match(menuSrc, /print:hidden/, 'DropdownMenu must be hidden during print');

    // S2/S6: Sheet and ConfirmDialog focus effects must not depend on unmemoized close/cancel callbacks.
    const sheetFocusEffect = sheetSrc.match(/useEffect\([\s\S]*?data-sheet-autofocus[\s\S]*?\},\s*\[([^\]]*)\]\)/);
    assert.ok(sheetFocusEffect, 'Sheet focus effect found');
    assert.doesNotMatch(sheetFocusEffect[1], /\bonClose\b/, 'Sheet focus effect must not re-run on onClose reference changes');
    const dialogFocusEffect = dialogSrc.match(/useEffect\([\s\S]*?confirmRef[\s\S]*?\},\s*\[([^\]]*)\]\)/);
    assert.ok(dialogFocusEffect, 'ConfirmDialog focus effect found');
    assert.doesNotMatch(dialogFocusEffect[1], /\bonCancel\b/, 'ConfirmDialog focus effect must not re-run on onCancel reference changes');

    // S4: Capture storageWarning must not rely on an undefined .pending class.
    const { default: Capture } = await load('/src/Capture.jsx');
    const warnHtml = render(React.createElement(Capture, {
      draft: createDraft(tree), date: '2026-11-11', responsible: 'Ana', filter: 'all',
      setFilter() {}, setDraft() {}, remember() {}, validate() {}, storageWarning: true,
    }));
    assert.doesNotMatch(warnHtml, /class="[^"]*\bpending\b/, 'Capture storageWarning must not rely on removed .pending class');
    assert.match(warnHtml, /bg-amber-50/);

    // S5: Calendar aria-label uses singular "1 falla".
    const { default: Calendar } = await load('/src/Calendar.jsx');
    const oneFail = render(React.createElement(Calendar, {
      reviews: [{ id: 'r05', reviewDate: '2026-01-05', responsible: 'Ana', total: 4, failures: 1 }],
      todayDate: '2026-01-15', initialDate: '2026-01-01', onOpenReview() {},
    }));
    assert.match(oneFail, /con 1 falla"/);
    assert.doesNotMatch(oneFail, /con 1 fallas/);

    // S6: Inventory PageHeader add buttons outside <fieldset disabled={busy}> must disable while busy.
    const invSrc = await sourceFile('Inventory.jsx');
    const headerRegion = invSrc.slice(invSrc.indexOf('<PageHeader'), invSrc.indexOf('<fieldset disabled={busy}'));
    assert.match(headerRegion, /disabled=\{busy\}/, 'Inventory PageHeader add actions must disable while saving');
  });
});

test('regression probes: IpCopyButton clipboard/unmount guards, Tooltip DOM stability for DropdownMenu Escape focus, and Sheet autofocus priority', async () => {
  await withServer(async load => {
    // R3-001: Tooltip must keep the same wrapper element when disabled toggles so DropdownMenu Escape focus is not dropped by remounting the trigger.
    const { default: Tooltip } = await load('/src/components/ui/Tooltip.jsx');
    const enabledHtml = render(React.createElement(
      Tooltip,
      { content: 'Más acciones', disabled: false },
      React.createElement('button', { type: 'button' }, 'Abrir'),
    ));
    const disabledHtml = render(React.createElement(
      Tooltip,
      { content: 'Más acciones', disabled: true },
      React.createElement('button', { type: 'button' }, 'Abrir'),
    ));
    assert.match(enabledHtml, /^<span class="ui-tooltip-wrap" aria-describedby="[^"]+">/, 'enabled Tooltip wraps children with aria-describedby');
    assert.match(enabledHtml, /role="tooltip"/, 'enabled Tooltip renders tooltip bubble');
    assert.match(disabledHtml, /^<span class="ui-tooltip-wrap">/, 'disabled Tooltip keeps stable wrapper span without aria-describedby');
    assert.doesNotMatch(disabledHtml, /role="tooltip"/, 'disabled Tooltip omits tooltip bubble');
    assert.doesNotMatch(disabledHtml, /aria-describedby=/, 'disabled Tooltip omits aria-describedby');

    // R2-001 & R3-002: IpCopyButton must verify clipboard API, bail on write failure, and guard async completion against unmount.
    const ipSrc = await sourceFile('components/ui/IpCopyButton.jsx');
    assert.match(ipSrc, /typeof navigator\.clipboard\?\.writeText !== 'function'/, 'IpCopyButton checks clipboard writeText availability before copying');
    assert.match(ipSrc, /catch\s*\{[\s\S]*?return;/, 'IpCopyButton returns without false Copiada feedback when clipboard write fails');
    assert.match(ipSrc, /mounted\.current\s*=\s*false/, 'IpCopyButton marks unmount in cleanup');
    assert.match(ipSrc, /if\s*\(!mounted\.current\)\s*return;/, 'IpCopyButton guards post-await state and callback against unmount');

    // R3-003: Sheet must prioritize [data-sheet-autofocus] ahead of earlier inputs/selects rather than relying on DOM order in a single selector.
    const sheetSrc = await sourceFile('components/ui/Sheet.jsx');
    assert.doesNotMatch(sheetSrc, /querySelector\('\[data-sheet-autofocus\],\s*input:/, 'Sheet must not combine autofocus and fallback inputs in one DOM-order querySelector');
    assert.match(sheetSrc, /querySelector\('\[data-sheet-autofocus\](?::not\(:disabled\))?'\)\s*\|\|\s*panelRef\.current\?\.querySelector\('/, 'Sheet queries [data-sheet-autofocus] first before falling back to generic controls');
  });
});

const sidebarProps = {
  tab: 'capture', mobileOpen: false, onToggleCollapse() {}, onOpenMobile() {}, onCloseMobile() {},
  onNavigate() {}, disabled: false, busy: false, duplicate: false, validated: false, existing: null,
  responsible: 'Ana', missedThisMonth: 0, validatedThisMonth: 3, reviewsCount: 5, activeCameras: 10,
  onPrintToday() {},
};

const accessIdentity = {
  authenticated: true, mode: 'cloudflare-access', email: 'operador@institucion.gob', logoutUrl: '/cdn-cgi/access/logout',
};

test('sidebar shows the authenticated account, access mode and logout affordances', async () => {
  await withServer(async load => {
    const { default: Sidebar } = await load('/src/components/Sidebar.jsx');

    const expanded = render(React.createElement(Sidebar, { ...sidebarProps, collapsed: false, authUser: accessIdentity }));
    assert.match(expanded, /Cuenta/);
    assert.match(expanded, /operador@institucion\.gob/);
    assert.match(expanded, /title="operador@institucion\.gob"/);
    assert.match(expanded, /Cloudflare Access/);
    assert.match(expanded, /<a href="\/cdn-cgi\/access\/logout"/);
    assert.match(expanded, /Cerrar sesión/);
    assert.doesNotMatch(expanded, /\d+%/);

    const localMode = render(React.createElement(Sidebar, {
      ...sidebarProps, collapsed: false,
      authUser: { authenticated: true, mode: 'local-dev', email: null, logoutUrl: null },
    }));
    assert.match(localMode, /Sesión activa/);
    assert.match(localMode, /Modo local/);
    assert.doesNotMatch(localMode, /Cerrar sesión/);
    assert.doesNotMatch(localMode, /cdn-cgi\/access\/logout/);

    const collapsed = render(React.createElement(Sidebar, { ...sidebarProps, collapsed: true, authUser: accessIdentity }));
    assert.match(collapsed, /<a href="\/cdn-cgi\/access\/logout" aria-label="Cerrar sesión" class="[^"]*"><svg/);
    assert.match(collapsed, /class="ui-tooltip-wrap w-full"/);
    assert.match(collapsed, /role="tooltip"/);
    assert.doesNotMatch(collapsed, /Cuenta|operador@institucion\.gob/);
    assert.doesNotMatch(collapsed, /\d+%/);

    const collapsedLocal = render(React.createElement(Sidebar, {
      ...sidebarProps, collapsed: true,
      authUser: { authenticated: true, mode: 'local-dev', email: null, logoutUrl: null },
    }));
    assert.doesNotMatch(collapsedLocal, /href="\/cdn-cgi\/access\/logout"/);
    assert.match(collapsedLocal, /role="tooltip"/);
    assert.match(collapsedLocal, /Sesión activa/);

    // Omitting authUser keeps the previous sidebar contract untouched.
    const anonymous = render(React.createElement(Sidebar, { ...sidebarProps, collapsed: false }));
    assert.doesNotMatch(anonymous, /Cerrar sesión|Cloudflare Access|Modo local|Sesión activa/);
  });
});

test('access screen recovers expired, forbidden and misconfigured sessions without discarding drafts', async () => {
  await withServer(async load => {
    const { AccessScreen } = await load('/src/App.jsx');

    const restricted = render(React.createElement(AccessScreen, {
      blocked: { status: 401, message: 'Sesión expirada.' }, onRetry() {},
    }));
    assert.match(restricted, /role="alert"/);
    assert.match(restricted, /Acceso restringido/);
    assert.match(restricted, /Cloudflare Access/);
    assert.match(restricted, /borrador/i);
    assert.match(restricted, /Iniciar sesión con Cloudflare Access/);
    assert.match(restricted, /print:hidden/);
    assert.doesNotMatch(restricted, /\d+%/);

    const forbidden = render(React.createElement(AccessScreen, {
      blocked: { status: 403, message: 'Correo no autorizado para esta bitácora.' }, onRetry() {},
    }));
    assert.match(forbidden, /role="alert"/);
    assert.match(forbidden, /Sin autorización/);
    assert.match(forbidden, /Correo no autorizado para esta bitácora\./);
    assert.match(forbidden, /Reintentar/);
    assert.match(forbidden, /href="\/cdn-cgi\/access\/logout"/);
    assert.match(forbidden, /Cambiar de cuenta/);

    const unconfigured = render(React.createElement(AccessScreen, {
      blocked: { status: 503, message: 'Cloudflare Access no está configurado.' }, onRetry() {},
    }));
    assert.match(unconfigured, /role="alert"/);
    assert.match(unconfigured, /Autenticación no configurada/);
    assert.match(unconfigured, /Cloudflare Access no está configurado\./);
    assert.match(unconfigured, /Reintentar/);
    assert.doesNotMatch(unconfigured, /cdn-cgi\/access\/logout/);

    const appSource = await sourceFile('App.jsx');
    assert.match(appSource, /Promise\.all\(\[api\.me\(\), api\.inventory\(\), api\.reviews\(\)\]\)/);
    assert.match(appSource, /authUser/);
    assert.match(appSource, /authBlocked/);
    assert.match(appSource, /\[401, 403, 503\]/);
    assert.match(appSource, /authUser=\{authUser\}/);
    assert.match(appSource, /window\.location\.reload\(\)/);
    const authHelper = appSource.slice(
      appSource.indexOf('function blockOnAuthFailure'),
      appSource.indexOf('function ', appSource.indexOf('function blockOnAuthFailure') + 'function blockOnAuthFailure'.length),
    );
    assert.ok(authHelper.length > 0, 'App must isolate auth failure handling in one helper');
    // An expired mid-shift session must never discard the operator's pending draft.
    assert.doesNotMatch(authHelper, /clearSavedDraft|localStorage\.removeItem|localStorage\.clear/);
    assert.doesNotMatch(appSource, /\d+%/);
  });
});

test('regression probe: mobile sidebar drawer shows account and logout even when desktop sidebar is collapsed', async () => {
  await withServer(async load => {
    const { default: Sidebar } = await load('/src/components/Sidebar.jsx');
    const mobileAccess = render(React.createElement(Sidebar, {
      ...sidebarProps, collapsed: true, mobileOpen: true, authUser: accessIdentity,
    }));
    assert.match(mobileAccess, /role="dialog"[^>]*aria-label="Navegación principal móvil"[\s\S]*operador@institucion\.gob[\s\S]*href="\/cdn-cgi\/access\/logout"[\s\S]*Cerrar sesión/);
    assert.doesNotMatch(mobileAccess, /\d+%/);

    const mobileLocal = render(React.createElement(Sidebar, {
      ...sidebarProps, collapsed: true, mobileOpen: true,
      authUser: { authenticated: true, mode: 'local-dev', email: 'desarrollo@local', logoutUrl: null },
    }));
    assert.match(mobileLocal, /role="dialog"[\s\S]*desarrollo@local[\s\S]*Modo local/);
    assert.doesNotMatch(mobileLocal, /\/cdn-cgi\/access\/logout/);
  });
});


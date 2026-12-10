# Interfaz de la bitácora

La aplicación opera en cuatro secciones principales desde el menú lateral: **Revisión del día**, **Calendario**, **Historial** e **Inventario**, más la vista de **Reporte validado** lista para impresión A4.

## Revisión del día

1. En **Revisión del día**, ingresa el nombre del **Responsable**. El navegador lo recuerda en `localStorage` por comodidad (no es autenticación). Si el almacenamiento está bloqueado, se muestra un aviso y puedes continuar.
2. Todas las cámaras activas inician en **OK provisional**, pero la revisión permanece **Pendiente · sin confirmar** hasta que la valides.
3. Marca **OK** o **Falla** en cada cámara. Al marcar **Falla**, el foco pasa a la observación y aparecen botones de motivos rápidos (`Sin señal`, `Borrosa`, `Obstruida`, `Sin visión nocturna`, `Fuera de ángulo`, `Intermitente`). Volver a **OK** limpia la observación de esa cámara.
4. Si un grabador completo falla, usa **Falla en todo el NVR** (o **Restaurar NVR a OK**) en el encabezado del NVR.
5. Al pulsar **Validar y guardar revisión**, se solicita confirmación con el resumen final antes de enviar la captura irreversible al servidor.

### Agilidad y controles operativos

- **Búsqueda y filtros**: **Todos / Solo fallas** y el buscador por cámara, IP, ubicación, NVR o edificio filtran únicamente lo visible; los conteos y la validación siempre incluyen todas las cámaras activas.
- **Edificios colapsables y accesos rápidos**: cada edificio se puede contraer o expandir (una búsqueda activa expande automáticamente los resultados) y muestra un indicador de fallas. Los enlaces **Ir a** saltan entre edificios cuando hay más de uno visible.
- **Alertas de reincidencia**: si una cámara falló en la última revisión guardada, muestra la fecha y observación previa como referencia.
- **Borrador local por fecha**: las fallas y observaciones en curso se guardan localmente en el navegador mientras el día siga pendiente y se recuperan si recargas la página, con opción de **Descartar borrador**. El borrador no sustituye a D1 y se limpia al validar o guardar el inventario.
- **Copiar IP**: cada chip de IP se copia al portapapeles con un clic.

## Calendario L·Mi·V

Muestra el mes de lunes a domingo con cuatro indicadores: **Programadas cumplidas**, **Faltantes L·Mi·V**, **Extraordinarias** e **Incidencias del mes**. Cada día con revisión validada abre directamente su reporte.

## Historial y exportación

- Permite buscar por responsable o fecha, filtrar por mes y activar **Solo con fallas**.
- Cada fila ofrece **Abrir reporte** e **Imprimir** en un clic.
- **Exportar CSV** descarga el historial filtrado (o el detalle por cámara desde un reporte) en formato CSV compatible con Excel (UTF-8 con BOM).

## Inventario tabular

- Alterna entre **Edificios y NVRs** y **Cámaras** dentro de un mismo formulario con barra fija de guardado (**Descartar cambios** y **Guardar inventario**).
- Las tablas muestran filas limpias en modo lectura (con IP copiable en un clic) y pasan a edición en línea por fila mediante **Editar** / **Listo**.
- Incluye filtros por búsqueda, edificio, NVR y estado, además de **+ Alta rápida** para crear lotes de 1 a 32 cámaras en un NVR.
- Las cámaras marcadas como **Inactiva** dejan de aparecer en nuevas revisiones sin alterar los snapshots históricos.
- Al salir de Inventario o recargar el navegador con cambios sin guardar se solicita confirmación.

## Impresión A4 y errores

- **Imprimir / Guardar PDF** (o **Imprimir hoy** en el pie del menú lateral cuando ya existe revisión del día) utiliza `window.print()` y `@media print` en formato **A4 vertical monocromático** con márgenes de 14 mm, encabezados de tabla repetidos, IP/ubicación por cámara, resumen de incidencias y dos líneas de firma.
- La captura pendiente nunca se imprime como reporte oficial.
- Un error de red o servidor mantiene la captura pendiente sin simular guardado. Un `409` bloquea el reenvío y ofrece consultar el historial o recargar inventario y captura tras confirmar.

## Integración y pruebas

La entrada es `src/main.jsx` montada sobre `#root`, con Tailwind v4 procesado por Vite (`vite.config.js`). La UI consume rutas relativas del mismo origen:

| Operación | Petición |
| --- | --- |
| Cargar inventario | `GET /api/inventory` → `{ buildings: [...] }` |
| Guardar inventario | `PUT /api/inventory` → árbol normalizado |
| Listar historial | `GET /api/reviews` → `{ reviews: [...] }` |
| Abrir reporte | `GET /api/reviews/:id` → snapshot completo |
| Validar revisión | `POST /api/reviews` → revisión guardada (`201`) |

Verificación automatizada del frontend:

```sh
npm test
```

Incluye pruebas unitarias de dominio (`tests/ui-domain.test.mjs`), lógica operativa (`tests/control.test.mjs`), adaptador HTTP (`tests/ui-api.test.mjs`) y renderizado SSR/contratos CSS (`tests/ux.test.mjs`).

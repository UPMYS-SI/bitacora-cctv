# Interfaz de la bitácora

La aplicación mantiene cuatro secciones en el menú lateral —**Revisión del día**, **Calendario**, **Historial** e **Inventario**— más la vista de **Reporte validado** lista para impresión A4. El rediseño cambia solo la capa visual: el dominio, la API, la base D1 y las reglas de negocio siguen intactos, la interfaz permanece en español y los contratos de accesibilidad (WCAG 2.2 AA) y de impresión se conservan.

## Sistema visual

| Elemento | Definición |
| --- | --- |
| Tokens | Tailwind CSS v4 con variables en `src/styles.css`: lienzo `#F5F7FA`, superficies blancas, sidebar `#101E38`, primario `#2563EB`, bordes suaves y radios de 8–12 px |
| Tipografía | Inter para texto e interfaz; monoespaciada para IP y fechas ISO |
| Iconografía | Lucide React; sin gradientes, sombras excesivas ni glassmorphism |
| Componentes | Primitivas accesibles reutilizables en `src/components/ui/`: `Button`, `Badge`, `Card`/`StatCard`, `Tooltip`, `DropdownMenu`, `Sheet`, `ConfirmDialog`, `Skeleton`, `Toast`, `IpCopyButton`, `EmptyState`, `PageHeader` |
| Navegación | Barra lateral colapsable (estado recordado en `localStorage`) con tooltips y punto de estado por sección |
| Responsive | En móvil y tablet la barra se sustituye por un encabezado fijo con **Abrir navegación**, que abre un cajón lateral cerrable con Escape o tocando el fondo |
| Carga y avisos | Skeletons durante la carga, toasts (`aria-live`, `role="status"`/`role="alert"`) para éxito y error, y `ConfirmDialog` (`role="alertdialog"`) en lugar de `window.confirm()` |

Las acciones destructivas o irreversibles (validar una revisión, fallar un NVR completo, descartar inventario, eliminar edificios/NVRs con cámaras) piden confirmación explícita en un diálogo accesible con título, descripción y foco en el botón de confirmación.

## Cuenta y sesión

El acceso está protegido por **Cloudflare Access**: la API responde solo con un JWT válido y la interfaz consulta la identidad actual en `GET /api/auth/me`.

- **Indicador de cuenta autenticada**: el pie de la barra lateral muestra el correo verificado por el servidor, separado del campo declarado **Responsable**. Si el token no incluye correo, se usa el nombre de usuario (`common_name`/`sub`); si tampoco existe, se muestra **Sesión activa** sin bloquear la captura.
- **Cerrar sesión**: enlace a `/cdn-cgi/access/logout`, que termina la sesión de Access. En estado expandido se muestra como enlace con la etiqueta **Cerrar sesión**; en estado colapsado, como botón de icono con tooltip y nombre accesible equivalente. En el modo local loopback (`logoutUrl` nulo) el control no aparece.
- Las peticiones al mismo origen usan `credentials: 'same-origin'` para conservar la cookie de Access. El encabezado `Cf-Access-Jwt-Assertion` lo agrega Cloudflare: la interfaz nunca lo construye, lo lee ni lo almacena.

### Sesión bloqueada, expirada o no autorizada

Cuando la API responde `401`, `403` o `503`, la interfaz sustituye la superficie de trabajo por una pantalla de acceso que explica el motivo con el mensaje neutro del servidor y ofrece una acción de recuperación:

| HTTP | Situación | Recuperación |
| --- | --- | --- |
| `401` | Sesión ausente, inválida o expirada | Volver a iniciar sesión con Cloudflare Access y reintentar la carga |
| `403` | Cuenta autenticada sin autorización para esta aplicación | Cerrar sesión con `/cdn-cgi/access/logout` e ingresar con una cuenta autorizada |
| `503` | Autenticación sin configurar en el servidor o llaves de Access ilegibles | Reintentar la solicitud; si persiste, avisar a quien administra el despliegue |

- La pantalla es neutra: nunca sugiere que la captura se haya guardado, no muestra el formulario como si la sesión siguiera activa y no expone detalles internos.
- **Los borradores locales se conservan**: la captura en curso permanece en `localStorage` por fecha, de modo que al recuperar la sesión se restauran fallas, observaciones y responsable pendientes, y **Descartar borrador** sigue disponible.
- Los avisos usan `role="alert"`, ningún dato de sesión se guarda en `localStorage` y el nombre declarado del responsable sigue siendo una comodidad, no autenticación.

## Revisión del día

1. Ingresa el nombre del **Responsable**. El navegador lo recuerda en `localStorage` por comodidad (no es autenticación); si el almacenamiento está bloqueado se muestra un aviso y puedes continuar.
2. Todas las cámaras activas inician en **OK provisional**. Una barra de estado resume el avance (`Estado provisional · N OK provisional · N fallas`) y recuerda **Sin confirmar hasta validar**, sin porcentajes inventados.
3. Marca **OK** o **Falla** en cada cámara. Al marcar **Falla**, el foco pasa a la observación y aparecen motivos rápidos (`Sin señal`, `Borrosa`, `Obstruida`, `Sin visión nocturna`, `Fuera de ángulo`, `Intermitente`) como chips con `aria-pressed`. Volver a **OK** limpia la observación de esa cámara.
4. Las fallas de un grabador completo se aplican con **Falla en todo el NVR** (o **Restaurar NVR a OK**) desde el encabezado del NVR; el diálogo indica cuántas cámaras se verán afectadas antes de aplicar el cambio.
5. Al pulsar **Validar y guardar revisión**, un diálogo muestra el resumen final antes de enviar la captura irreversible al servidor.
6. Si la fecha ya está validada, la sección muestra la revisión existente sin formulario, con **Abrir reporte diario** e **Imprimir bitácora de hoy**.

### Agilidad y controles operativos

- **Búsqueda y filtros**: **Todos / Solo fallas** y el buscador por cámara, IP, ubicación, NVR o edificio filtran únicamente lo visible; los conteos y la validación siempre incluyen todas las cámaras activas.
- **Edificios colapsables y accesos rápidos**: cada edificio se contrae o expande (una búsqueda activa expande sus resultados) y muestra fallas y cámaras visibles. Los enlaces **Ir a** saltan entre edificios cuando hay más de uno visible.
- **Alertas de reincidencia**: si una cámara falló en la última revisión guardada, se muestra la fecha y la observación anterior como referencia.
- **Borrador local por fecha**: las fallas y observaciones en curso se guardan en el navegador mientras el día siga pendiente y se recuperan al recargar, con opción de **Descartar borrador**. El borrador no sustituye a D1 y se limpia al validar o al guardar el inventario.
- **Copiar IP**: cada chip de IP se copia al portapapeles con un clic.
- **Barra de acciones fija** (`actionbar`): resume cámaras y fallas e indica si el nombre del responsable falta para habilitar la validación; respeta `env(safe-area-inset-bottom)`.

## Calendario L·Mi·V

Muestra el mes de lunes a domingo y conserva la programación institucional de lunes, miércoles y viernes.

- **Leyenda visual**: **Completada OK**, **Con fallas**, **Extraordinaria**, **Faltante**, **Hoy pendiente** y **Programada**.
- **Indicadores del mes** (StatCards): **Programadas cumplidas**, **Faltantes L·Mi·V**, **Extraordinarias** e **Incidencias del mes**.
- **Días seleccionables**: cada día es un botón con `aria-pressed` y una etiqueta accesible que describe su estado (por ejemplo `revisión programada validada con 2 fallas`, `revisión extraordinaria validada fuera de lunes, miércoles y viernes`, `revisión programada faltante`).
- **Detalle de la fecha seleccionada**: clasificación del día, responsable, cámaras, OK y fallas, con los atajos **Abrir reporte completo** e **Imprimir reporte**. Si el día es hoy y sigue pendiente, ofrece **Ir a Revisión del día**.

## Historial y exportación

- **Indicadores del historial filtrado**: revisiones, revisiones con incidencias e incidencias acumuladas.
- **Filtros**: búsqueda por responsable o fecha, selector de mes y **Solo con fallas**, con **Limpiar filtros** cuando hay alguno activo.
- **Tabla sticky**: encabezados fijos y desplazamiento interno; cada fila ofrece **Abrir reporte** e **Imprimir** en un clic.
- **Estados vacíos** distintos para «todavía no hay revisiones» y «sin resultados con esos filtros».
- **Exportar CSV** descarga el historial filtrado (`bitacora-historial.csv`) o el detalle por cámara de un reporte (`bitacora-<fecha>.csv`) en formato compatible con Excel (UTF-8 con BOM).

## Inventario tabular

- Alterna entre **Edificios y NVRs** y **Cámaras** dentro de un mismo formulario con barra fija de guardado (**Descartar cambios** y **Guardar inventario**).
- Las tablas usan encabezados fijos (`inv-table`, contenedor `data-table-scroll`) y filas compactas en modo lectura, con IP copiable en un clic y selector de estado por interruptor (`role="switch"`).
- Las acciones de cada fila se agrupan en un menú contextual (`DropdownMenu`, `aria-haspopup="menu"`): editar, agregar, ver cámaras, copiar IP, activar/desactivar y eliminar.
- **Crear y editar** abre un cajón lateral (`Sheet`, `role="dialog"`) fuera del formulario, con Escape y foco inicial gestionados. Los cambios se aplican al árbol local y se persisten al guardar.
- **+ Alta rápida** crea lotes de 1 a 32 cámaras en el NVR seleccionado; **+ Agregar cámara**, **+ Agregar edificio** y **+ Agregar NVR** abren el cajón con los campos correspondientes.
- Incluye búsqueda y filtros por edificio, NVR y estado, además de estados vacíos para «sin registros» y «sin coincidencias».
- Las cámaras marcadas como **Inactiva** dejan de aparecer en nuevas revisiones sin alterar los snapshots históricos.
- **Protección de cambios**: al recargar o salir con cambios pendientes se solicita confirmación (`beforeunload` y `ConfirmDialog`), y el cajón se bloquea mientras se guarda.

## Impresión A4 y errores

- **Imprimir / Guardar PDF** (o **Imprimir hoy** en el pie del menú lateral cuando ya existe revisión del día) utiliza `window.print()` y `@media print` en formato **A4 vertical monocromático**, márgenes de 14 mm, encabezados de tabla repetidos, IP y ubicación por cámara, resumen de incidencias y dos líneas de firma.
- Al imprimir, la cáscara de la aplicación (`app-shell`) se oculta y solo se muestra la superficie de impresión (`print-surface`).
- La captura pendiente nunca se imprime como reporte oficial.
- Un error de red o servidor mantiene la captura pendiente sin simular guardado. Un `409` bloquea el reenvío y ofrece consultar el historial o recargar inventario y captura tras confirmar.

## Integración y pruebas

La entrada es `src/main.jsx` montada sobre `#root`, con Tailwind v4 procesado por Vite (`vite.config.js`). La UI consume rutas relativas del mismo origen, envía `credentials: 'same-origin'` y traduce los estados de autenticación en la pantalla de sesión descrita arriba:

| Operación | Petición |
| --- | --- |
| Consultar sesión | `GET /api/auth/me` → `{ authenticated, mode, email, logoutUrl }` |
| Cargar inventario | `GET /api/inventory` → `{ buildings: [...] }` |
| Guardar inventario | `PUT /api/inventory` → árbol normalizado |
| Listar historial | `GET /api/reviews` → `{ reviews: [...] }` |
| Abrir reporte | `GET /api/reviews/:id` → snapshot completo |
| Validar revisión | `POST /api/reviews` → revisión guardada (`201`) |

Verificación automatizada del frontend:

```sh
npm test
npm run build
```

`npm test` incluye pruebas unitarias de dominio (`tests/ui-domain.test.mjs`), lógica operativa (`tests/control.test.mjs`), adaptador HTTP (`tests/ui-api.test.mjs`) y renderizado SSR más contratos de accesibilidad, CSS y A4 (`tests/ux.test.mjs`).

### Checklist de verificación

- [ ] `npm test` y `npm run build` terminan sin errores.
- [ ] La barra lateral se contrae y el cajón móvil se cierra con Escape.
- [ ] La cuenta autenticada aparece en el pie de la barra lateral y **Cerrar sesión** apunta a `/cdn-cgi/access/logout`.
- [ ] Validar una revisión y aplicar una falla de NVR completo piden confirmación en el diálogo.
- [ ] El historial exporta CSV y el reporte se imprime en A4 vertical sin la cáscara de la app.

# API de bitácora de cámaras

Worker JavaScript: `worker/index.js`. Requiere el binding D1 `DB` con `migrations/0001_initial.sql` aplicado antes de servir solicitudes. La migración es aditiva y comienza con inventario vacío; repetirla no reemplaza datos.

La autenticación la realiza el Worker con **Cloudflare Access** antes de resolver cualquier ruta. El nombre del responsable sigue siendo un dato declarado, no verificado.

## Autenticación con Cloudflare Access

La verificación vive en `worker/access.js` y usa Web Crypto, sin dependencias adicionales. Se ejecuta **antes** de resolver la ruta: una solicitud sin autenticación nunca alcanza D1 ni devuelve datos, e incluye rutas desconocidas.

| Requisito | Regla |
| --- | --- |
| Encabezado | `Cf-Access-Jwt-Assertion` con el JWT emitido por Cloudflare Access; no se aceptan cookies ni otros encabezados |
| Firma | `RS256` verificada con la llave pública identificada por `kid` en `${TEAM_DOMAIN}/cdn-cgi/access/certs` (caché de 5 minutos y renovación con límite de frecuencia ante rotación) |
| Emisor | `iss` exactamente igual a `TEAM_DOMAIN` |
| Audiencia | `aud` (cadena o lista) debe contener `POLICY_AUD` |
| Vigencia | `exp` obligatorio y futuro; `nbf` opcional con 5 segundos de tolerancia |
| Configuración | `TEAM_DOMAIN` debe ser un origen `https://` sin ruta, query ni credenciales; `POLICY_AUD` no puede estar vacío |

Si `TEAM_DOMAIN` o `POLICY_AUD` faltan o son inválidos, el Worker **falla cerrado** con `503` en cualquier host que no sea loopback y no consulta D1.

### Códigos y encabezados

| HTTP | Situación | Mensaje |
| --- | --- | --- |
| `401` | Falta el encabezado, el JWT está malformado, usa otro algoritmo, no verifica su firma, el `kid` es desconocido, `iss` no coincide, `exp` venció o `nbf` está en el futuro | `Sesión requerida. Inicia sesión con Cloudflare Access para continuar.` / `Sesión inválida o expirada. Inicia sesión con Cloudflare Access.` |
| `403` | JWT válido cuyo `aud` no corresponde a `POLICY_AUD` | `Tu cuenta no tiene autorización para acceder a esta aplicación.` |
| `503` | `TEAM_DOMAIN`/`POLICY_AUD` ausentes o inválidos, o no se pudieron obtener las llaves públicas de Access | `La autenticación con Cloudflare Access no está configurada en el servidor.` / `No se pudieron verificar las llaves de Cloudflare Access. Intenta nuevamente.` |

Todas las respuestas, incluidas las de error de autenticación, llevan `Cache-Control: no-store` y `Vary: Cf-Access-Jwt-Assertion`.

### Modo local

`ALLOW_UNAUTHENTICATED_LOCAL=true` habilita el acceso sin JWT **solo** para peticiones `http://` a `localhost`, `127.0.0.1` o `[::1]` (puerto opcional). Nunca aplica sobre `https://`, dominios públicos ni otras direcciones. La configuración de desarrollo vive en `.dev.vars`, copiada desde `.dev.vars.example`.

## Sesión actual

`GET /api/auth/me` → `200`, identidad verificada de la solicitud:

```json
{
  "authenticated": true,
  "mode": "cloudflare-access",
  "email": "ana@institucion.edu.mx",
  "logoutUrl": "/cdn-cgi/access/logout"
}
```

- `mode`: `"cloudflare-access"` con Access activo; `"local-dev"` en el modo local loopback.
- `email`: se toma de los claims `email`, `common_name` o `sub`, en ese orden; puede ser cadena vacía si el token no incluye ninguno.
- `logoutUrl`: `/cdn-cgi/access/logout` con Access; `null` en modo local.
- Cualquier método distinto de `GET` devuelve `405` con `Método no permitido.` y también exige autenticación previa.

## Inventario

`GET /api/inventory` → `200`. `PUT /api/inventory` acepta y devuelve la misma estructura normalizada con `200`:

```json
{
  "buildings": [
    {
      "id": "b1",
      "name": "Edificio A",
      "location": "Campus norte",
      "nvrs": [
        {
          "id": "n1",
          "name": "NVR 1",
          "ip": "192.168.1.10",
          "location": "Rack A",
          "cameras": [
            {
              "id": "c1",
              "name": "Entrada",
              "ip": "192.168.1.20",
              "location": "Acceso principal",
              "active": true
            }
          ]
        }
      ]
    }
  ]
}
```

- El inventario inicial es `{"buildings":[]}`.
- `PUT` reemplaza el árbol completo en una sola escritura después de validar todo; no hay escrituras parciales. Dos `PUT` concurrentes usan último escritor, sin mezclar árboles. Cada `PUT` incrementa una versión interna.
- Las revisiones guardadas nunca se modifican al editar o desactivar elementos del inventario.

### Límites y campos opcionales

| Regla | Límite / Formato |
| --- | --- |
| Nodos | Hasta 100 edificios, 100 NVR por edificio, 2,000 cámaras en total y 3,000 nodos totales |
| `id` | Globalmente único entre todos los nodos; 1–80 caracteres ASCII (`[A-Za-z0-9_-]`) |
| `name` | Obligatorio, 1–120 caracteres, no solo espacios (se recortan espacios exteriores) |
| `ip` (opcional en NVR y cámara) | Cadena de hasta 64 caracteres; si falta o queda vacía tras recortar, se omite |
| `location` (opcional en edificio, NVR y cámara) | Cadena de hasta 120 caracteres; si falta o queda vacía tras recortar, se omite |
| `active` (cámara) | Booleano obligatorio |

Todas las listas (`buildings`, `nvrs`, `cameras`) son obligatorias y pueden estar vacías. Las propiedades no reconocidas se ignoran y no se almacenan.

## Guardar una revisión

`POST /api/reviews`:

```json
{
  "reviewDate": "2026-06-01",
  "responsible": "Ana",
  "entries": [
    { "cameraId": "c1", "status": "ok", "observation": "" }
  ]
}
```

- `reviewDate`: fecha local proporcionada por el cliente (`YYYY-MM-DD`, fecha de calendario válida entre los años 1000 y 9999). La rutina L·Mi·V es una guía de interfaz, no una restricción del servidor.
- `responsible`: 1–120 caracteres, no solo espacios.
- `entries`: debe incluir exactamente una vez cada cámara activa del inventario actual. No se aceptan cámaras inactivas ni desconocidas, ni guardar con inventario activo vacío.
- `status`: exactamente `"ok"` o `"failure"`.
- `observation`: cadena obligatoria de 0–500 caracteres (puede ir vacía también en falla). Se recorta en sus extremos al guardar.

Respuesta `201`:

```json
{
  "id": "UUID",
  "reviewDate": "2026-06-01",
  "responsible": "Ana",
  "createdAt": "2026-06-01T15:00:00.000Z",
  "entries": [
    {
      "cameraId": "c1",
      "cameraName": "Entrada",
      "cameraIp": "192.168.1.20",
      "cameraLocation": "Acceso principal",
      "nvrId": "n1",
      "nvrName": "NVR 1",
      "buildingId": "b1",
      "buildingName": "Edificio A",
      "status": "ok",
      "observation": ""
    }
  ]
}
```

- El servidor genera `id` y `createdAt` (UTC) y construye el snapshot (`cameraName`, `cameraIp`, `cameraLocation`, `nvrName`, `buildingName`) desde el inventario en D1; `cameraIp` y `cameraLocation` solo se incluyen cuando existen en la cámara.
- Solo puede existir una revisión por fecha (`UNIQUE` en D1). No existen endpoints de edición ni eliminación de revisiones.
- La inserción verifica la versión del inventario en la misma sentencia SQL: si el inventario cambió entre la lectura y la inserción, devuelve `409` sin guardar.

## Historial

- `GET /api/reviews` → `200`, `{"reviews":[{"id":"UUID","reviewDate":"2026-06-01","responsible":"Ana","createdAt":"2026-06-01T15:00:00.000Z","total":1,"failures":0}]}` en orden descendente por fecha.
- `GET /api/reviews/:id` → `200`, revisión completa idéntica a la devuelta por `POST` (snapshot inmutable).

## Validación y errores

Todas las respuestas son JSON con `Cache-Control: no-store` y `Vary: Cf-Access-Jwt-Assertion`. `PUT` y `POST` exigen `Content-Type: application/json` (se permite `charset`). El cuerpo máximo es de **262,144 bytes UTF-8**, verificado también al leer el stream sin confiar solo en `Content-Length`.

Los errores devuelven `{"error":"mensaje en español"}`:

| HTTP | Mensajes |
| --- | --- |
| `400` | `JSON inválido.`, `Inventario inválido.`, `Fecha inválida. Use YYYY-MM-DD.`, `Responsable inválido (1 a 120 caracteres).`, `Observación inválida (máximo 500 caracteres).`, `No hay cámaras activas para revisar.`, `Debe confirmar exactamente todas las cámaras activas con estado válido.` |
| `401` | `Sesión requerida. Inicia sesión con Cloudflare Access para continuar.`, `Sesión inválida o expirada. Inicia sesión con Cloudflare Access.` |
| `403` | `Tu cuenta no tiene autorización para acceder a esta aplicación.` |
| `404` | `Ruta no encontrada.`, `Revisión no encontrada.` |
| `405` | `Método no permitido.` |
| `409` | `Ya existe una revisión para esta fecha.`, `El inventario cambió. Recargue e intente nuevamente.` |
| `413` | `Solicitud demasiado grande.` |
| `415` | `Use Content-Type application/json.` |
| `500` | `No se pudo completar la solicitud.` (sin exponer detalles internos de D1) |
| `503` | `La autenticación con Cloudflare Access no está configurada en el servidor.`, `No se pudieron verificar las llaves de Cloudflare Access. Intenta nuevamente.` |

## Verificación

```sh
npm test
npm run test:integration
```

`tests/api.test.mjs` y `tests/api-sqlite.test.mjs` validan el contrato HTTP, rechazos sin escritura, campos `ip`/`location`, restricción `UNIQUE` y guard de versión con `node:sqlite`. `tests/auth.test.mjs` cubre la verificación JWT, el cierre por configuración ausente y el modo local. `tests/integration-worker.test.mjs` ejecuta el Worker real contra una base D1 efímera en Miniflare.

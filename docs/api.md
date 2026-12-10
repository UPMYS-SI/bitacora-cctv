# API de bitácora de cámaras

Worker JavaScript: `worker/index.js`. Requiere el binding D1 `DB` con `migrations/0001_initial.sql` aplicado antes de servir solicitudes. La migración es aditiva y comienza con inventario vacío; repetirla no reemplaza datos.

No se agregan dependencias de autenticación. Proteja el despliegue con Cloudflare Access o red interna antes de exponerlo: el nombre del responsable es declarado, no verificado.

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

Todas las respuestas son JSON con `Cache-Control: no-store`. `PUT` y `POST` exigen `Content-Type: application/json` (se permite `charset`). El cuerpo máximo es de **262,144 bytes UTF-8**, verificado también al leer el stream sin confiar solo en `Content-Length`.

Los errores devuelven `{"error":"mensaje en español"}`:

| HTTP | Mensajes |
| --- | --- |
| `400` | `JSON inválido.`, `Inventario inválido.`, `Fecha inválida. Use YYYY-MM-DD.`, `Responsable inválido (1 a 120 caracteres).`, `Observación inválida (máximo 500 caracteres).`, `No hay cámaras activas para revisar.`, `Debe confirmar exactamente todas las cámaras activas con estado válido.` |
| `404` | `Ruta no encontrada.`, `Revisión no encontrada.` |
| `405` | `Método no permitido.` |
| `409` | `Ya existe una revisión para esta fecha.`, `El inventario cambió. Recargue e intente nuevamente.` |
| `413` | `Solicitud demasiado grande.` |
| `415` | `Use Content-Type application/json.` |
| `500` | `No se pudo completar la solicitud.` (sin exponer detalles internos de D1) |

## Verificación

```sh
npm test
npm run test:integration
```

`tests/api.test.mjs` y `tests/api-sqlite.test.mjs` validan el contrato HTTP, rechazos sin escritura, campos `ip`/`location`, restricción `UNIQUE` y guard de versión con `node:sqlite`. `tests/integration-worker.test.mjs` ejecuta el Worker real contra una base D1 efímera en Miniflare.

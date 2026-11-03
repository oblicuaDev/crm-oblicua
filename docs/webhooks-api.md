# Webhooks y API de Oblicua CRM

Referencia para conectar servicios externos con el CRM (automatizaciones como
Make o Zapier, formularios del sitio web, plataformas de pago, mensajería).

- **Webhooks (salida):** el CRM envía un `POST` firmado a las URLs configuradas
  cuando ocurre un evento.
- **API (entrada):** los servicios externos consultan y registran contactos y
  negocios con una llave de la cuenta.

Ambos se configuran por cuenta en **Configuración → Webhooks y API** (solo
`superadmin` y `admin`). Cada envío y cada petición quedan registrados.

---

## Webhooks

### Eventos y condiciones de activación

Los contactos, empresas, negocios y productos usan **los mismos tipos de
suscripción que HubSpot** (`<objeto>.creation`, `.deletion`, `.restore`,
`.propertyChange`, `.associationChange`), así que un escenario de Make,
Zapier o Dapta armado para HubSpot reconoce los eventos. Facturas, tareas y
los atajos de etapa son propios del CRM.

| Evento | Objetos | Se dispara cuando… |
| --- | --- | --- |
| `<objeto>.creation` | contact, company, deal, product | Se crea el registro (interfaz, importación desde la interfaz, API o la empresa automática por dominio del correo) |
| `<objeto>.propertyChange` | contact, company, deal, product | Cambia una **propiedad suscrita**. Llega **un evento por propiedad**, con `propertyName`, `propertyValue` y `previousValue`. Como en HubSpot, al crear el registro también llega uno por cada propiedad suscrita que tenga valor |
| `<objeto>.associationChange` | contact, company, deal | Se agrega o se quita una asociación. Llega **un evento por cada lado** (`DEAL_TO_CONTACT` y `CONTACT_TO_DEAL`) a los destinos suscritos a ese objeto |
| `<objeto>.deletion` | contact, company, deal, product | Se archiva el registro |
| `<objeto>.restore` | contact, company, deal, product | Se restaura un registro archivado |
| `deal.stage_changed` | deal | Cambia de etapa (o de pipeline). `previous`: `pipeline_id`, `stage_id`, `stage_outcome` anteriores |
| `deal.won` / `deal.lost` | deal | Pasa a una etapa de *cierre ganado* / *perdido* desde una que no lo era. `previous`: `stage_id`, `stage_outcome` |
| `invoice.issued` / `invoice.paid` / `invoice.cancelled` | invoice | La factura se emite, se paga o se anula. `previous`: `status` |
| `quote.sent` / `quote.accepted` / `quote.rejected` | quote | La cotización se envía, se acepta o se rechaza. `previous`: `status` |
| `task.created` / `task.completed` | task | Se crea una tarea / pasa a «Terminada». `previous` en completed: `status` |
| `webhook.test` | — | Botón «Enviar prueba» de un destino |

**Propiedades suscribibles** (`propertyName`): las estándar de cada objeto y
los campos personalizados por su **clave** (Configuración → Campos).

| Objeto | Propiedades estándar |
| --- | --- |
| contact | `first_name`, `last_name`, `email`, `phone`, `owner_id` |
| company | `name`, `domain`, `owner_id` |
| deal | `name`, `amount`, `pipeline_id`, `stage_id`, `owner_id` |
| product | `name`, `code`, `description`, `unit`, `unit_price`, `tax_rate`, `is_active` |

Cada destino que se suscribe a `<objeto>.propertyChange` elige al menos una
propiedad (en la base: columna `properties`, con valores
`'<objeto>.<propiedad>'`). No disparan eventos las columnas fuera de esa tabla
(por ejemplo la fecha de última actividad, los totales de la factura o el
progreso de una tarea) ni los valores de un registro archivado.

Un mismo cambio puede generar varios eventos: mover un negocio a «ganado»
envía `deal.propertyChange` (`stage_id`), `deal.stage_changed` y `deal.won`;
asociar un contacto a un negocio envía `deal.associationChange` y
`contact.associationChange`. Las asociaciones no tienen «principal»:
`isPrimaryAssociation` siempre es `false`. Los productos no tienen
asociaciones, y el CRM no fusiona registros (no hay `merge`).

**Migración desde los nombres anteriores** (`20261113090000`): los destinos
existentes pasaron de `*.created` a `*.creation` y de `*.updated` a
`*.propertyChange` con las propiedades que antes lo disparaban.

### Cuerpo

El sobre de siempre, con los campos de HubSpot en el primer nivel:

```json
{
  "id": "6d1f…",                      // id del evento: igual en todos los destinos y reintentos
  "event": "deal.propertyChange",
  "created_at": "2026-11-07T15:04:05.123Z",   // cuándo ocurrió
  "occurredAt": 1762527845123,         // lo mismo en milisegundos (como HubSpot)
  "organization_id": "a3c9…",
  "objectId": "9b2e…",                 // id del registro del evento
  "data": { … },                       // el registro (ver abajo)

  // propertyChange
  "propertyName": "amount", "propertyValue": "1500000", "previousValue": "900000",

  // associationChange (en lugar de lo anterior)
  "associationType": "DEAL_TO_CONTACT", "fromObjectId": "9b2e…", "toObjectId": "41c0…",
  "associationRemoved": false, "isPrimaryAssociation": false,

  // stage_changed, won, lost, facturas y task.completed
  "previous": { "stage_id": "…", "stage_outcome": "open" }
}
```

`propertyValue` y `previousValue` son texto (como en HubSpot); `null` cuando
la propiedad queda vacía o no tenía valor. Los ids son UUID, no números.

`data` es el **estado del registro al preparar el primer intento**, unos
segundos después del evento: así incluye los campos personalizados, los
responsables y las asociaciones que la interfaz guarda justo después de crear
el registro. Los reintentos envían exactamente el mismo cuerpo.

| Tipo | Campos de `data` |
| --- | --- |
| Contacto | `id`, `first_name`, `last_name`, `email`, `phone`, `owner {id, name, email}`, `custom_fields {clave: valor}`, `company_ids`, `archived`, `created_at`, `updated_at` |
| Empresa | `id`, `name`, `domain`, `owner`, `custom_fields`, `archived`, `created_at`, `updated_at` |
| Negocio | `id`, `name`, `amount` (entero COP), `currency`, `pipeline {id, name}`, `stage {id, name, outcome}`, `owner`, `custom_fields`, `contact_ids`, `company_ids`, `archived`, … |
| Producto | `id`, `name`, `code`, `description`, `unit`, `unit_price`, `tax_rate`, `currency`, `is_active`, `archived`, `created_at`, `updated_at` |
| Factura | `id`, `number`, `status`, `issue_date`, `due_date`, `paid_on`, `currency`, `subtotal`, `discount_total`, `tax_total`, `total`, `owner` (asesor), `contact_id`, `company_id`, `deal_id`, `items [{product_id, product_code, name, description, unit, quantity, unit_price, discount_pct, tax_rate, net_amount, tax_amount}]`, … |
| Tarea | `id`, `title`, `description`, `type {id, name, system_key}`, `status`, `progress`, `due_at`, `completed_at`, `assignees [{id, name, email, completed}]`, `contact_ids`, `company_ids`, `deal_ids`, … |

`custom_fields` usa la **clave** del campo (Configuración → Campos), no su
etiqueta. Los importes de facturas son números con dos decimales.

### Encabezados y firma

```
Content-Type: application/json
User-Agent: OblicuaCRM-Webhooks/1.0
X-Oblicua-Event: deal.won
X-Oblicua-Delivery: <id del envío>
X-Oblicua-Attempt: 1
X-Oblicua-Timestamp: 1762527845
X-Oblicua-Signature: v1=<hex>
```

La firma es `HMAC-SHA256(secreto, "<X-Oblicua-Timestamp>.<cuerpo crudo>")` en
hexadecimal. El secreto de cada destino se ve (y se rota) en «Secreto de
firma». El receptor debe:

1. Recalcular la firma sobre el **cuerpo crudo** (antes de parsear el JSON) y
   compararla en tiempo constante.
2. Rechazar marcas de tiempo de más de 5 minutos para evitar reenvíos.
3. Deduplicar por `id` del evento: un evento puede llegar más de una vez.

```js
// Node.js (Express con express.raw({ type: 'application/json' }))
import { createHmac, timingSafeEqual } from 'node:crypto'

function verify(rawBody, headers, secret) {
  const timestamp = headers['x-oblicua-timestamp']
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false
  const expected = 'v1=' + createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')
  const received = headers['x-oblicua-signature'] ?? ''
  return received.length === expected.length && timingSafeEqual(Buffer.from(received), Buffer.from(expected))
}
```

### Respuestas, reintentos y registro

- Éxito = código **2xx** en menos de **10 s**. Las redirecciones no se siguen
  (cuentan como fallo).
- Si falla, se reintenta a los **1 min, 5 min, 30 min, 2 h y 6 h**; tras el
  sexto intento queda **Fallido**. Desde el registro se puede reintentar a mano
  (un ciclo completo nuevo, mismo cuerpo).
- Solo se envía a URLs `https` públicas (no `localhost` ni redes privadas).
- El **registro de envíos** guarda por cada intento: estado, número de
  intentos, código HTTP, los primeros 2000 caracteres de la respuesta, el
  error (sin respuesta, tiempo agotado, redirección…), la duración y el
  payload. Los envíos exitosos se borran a los 90 días.
- Desactivar o eliminar un destino cancela sus envíos pendientes.
- El orden de llegada no está garantizado: usar `created_at` del evento.

---

## API

URL base: `https://<proyecto>.supabase.co/functions/v1/crm-api/v1`
(se copia desde la pestaña «Llaves de la API»).

### Autenticación y permisos

```
Authorization: Bearer ocrm_xxxxxxxx_…
Content-Type: application/json
```

La llave se muestra **una sola vez** al crearla; la base solo guarda su hash.
Cada llave tiene permisos:

| Permiso | Rutas |
| --- | --- |
| `contacts:read` | `GET /contacts`, `GET /contacts/:id` |
| `contacts:write` | `POST /contacts`, `PATCH /contacts/:id` |
| `deals:read` | `GET /pipelines`, `GET /deals/:id`, `POST /deals/search`, `GET /deals/:id/attachments` |
| `deals:write` | `POST /deals`, `PATCH /deals/:id` |
| `notes:write` | `POST /notes` |
| `tasks:write` | `POST /tasks` |
| `invoices:read` | `GET /invoices`, `GET /invoices/:id`, `GET /products` |
| `invoices:write` | `POST /invoices` |
| `quotes:read` | `GET /quotes`, `GET /quotes/:id` (filtros `number`, `status`, `contact_id`, `company_id`, `deal_id`) |
| `quotes:write` | `POST /quotes`: `title`, cliente, `items` como facturas; número automático; `status` `draft` o `sent` (no envía el correo) |

**Fechas:** donde se pide fecha y hora se acepta ISO 8601 o milisegundos Unix
(número o texto, como los envían HubSpot y Retell); los días son `YYYY-MM-DD`
(si llega fecha y hora, cuenta el día en Bogotá). **Campos personalizados:**
`null` o `""` vacían el campo; un campo de fecha acepta milisegundos, y uno de
lista acepta el valor interno de HubSpot (`estados_unidos` → «Estados Unidos»:
sin tildes, mayúsculas ni espacios).

Las escrituras quedan **a nombre de quien creó la llave** (autor y
propietario por defecto). Si ese usuario se desactiva o la llave se revoca,
deja de funcionar al instante. Las respuestas usan la misma forma que el
`data` de los webhooks.

### Rutas

**`GET /contacts?email=&limit=&offset=`** — contactos (más recientes primero).
`email` busca exacto sin distinguir mayúsculas. `limit` 1–100 (50 por defecto).
Respuesta: `{ data: [contacto], meta: { limit, offset, total } }`.

**`GET /contacts/:id`** → `{ data: contacto }`.

**`POST /contacts`** — crea o actualiza **por correo**:

```json
{
  "email": "ana@example.com",
  "first_name": "Ana", "last_name": "Pérez", "phone": "3001234567",
  "owner_email": "asesor@visafacil.co",
  "custom_fields": { "documento": "1020304050" }
}
```

Para crear se requieren `first_name`, `last_name` y `phone`; al actualizar
solo cambian los campos enviados. `201` si lo creó, `200` si lo actualizó:
`{ data: contacto, created: true|false }`. Una clave desconocida en
`custom_fields` → `422`.

**`PATCH /contacts/:id`** — cambia solo lo que llega: `first_name`,
`last_name`, `email`, `phone`, `owner_email`, `custom_fields`. Sirve para
completar un contacto creado sin correo (p. ej. el que capturó una llamada).
→ `{ data: contacto }`.

**`GET /pipelines`** → pipelines con sus etapas (`id`, `name`, `outcome`), para
saber qué valores usar en negocios.

**`POST /deals`**

```json
{
  "name": "Visa de turismo — Ana Pérez",
  "amount": 1500000,
  "pipeline": "Ventas",
  "stage": "Calificado",
  "owner_email": "asesor@visafacil.co",
  "contact_ids": ["…"], "company_ids": ["…"],
  "custom_fields": { }
}
```

`pipeline` y `stage` aceptan id o nombre (sin distinguir mayúsculas); sin
`stage` queda en la primera etapa. `amount` es un entero en COP. → `201`.

**`PATCH /deals/:id`** — `name`, `amount`, `owner_email`, `stage` (y `pipeline`
para cambiarlo, siempre con `stage`), `custom_fields`. Mover a una etapa de
cierre dispara `deal.won`/`deal.lost`.

**`POST /deals/search`** — negocios por propiedades, con el mismo cuerpo que la
búsqueda de HubSpot (`/crm/v3/objects/deals/search`):

```json
{
  "filterGroups": [
    { "filters": [
      { "propertyName": "vigencia_visa", "operator": "BETWEEN", "value": "1767225600000", "highValue": "1767744000000" },
      { "propertyName": "dealstage", "operator": "NEQ", "value": "Visa Aprobada" }
    ] }
  ],
  "limit": 100, "after": 0
}
```

- Los grupos se combinan con **O** y los filtros de un grupo con **Y** (máx. 5
  grupos de 6 filtros). Sin `filterGroups`, todos los negocios.
- Propiedades: `id`, `name`, `amount`, `pipeline_id`, `stage_id`, `owner_id`,
  `created_at`, `updated_at` o la clave de un campo personalizado. También los
  nombres de HubSpot `hs_object_id`, `dealname`, `dealstage`, `pipeline`,
  `createdate`, `hs_lastmodifieddate`.
- Operadores: `EQ`, `NEQ`, `LT`, `LTE`, `GT`, `GTE`, `BETWEEN` (`value` y
  `highValue`, inclusivo), `IN`/`NOT_IN` (`values`), `HAS_PROPERTY`,
  `NOT_HAS_PROPERTY`, `CONTAINS_TOKEN` (contiene, en texto). Como en HubSpot,
  `NEQ` y `NOT_IN` incluyen los negocios sin valor; el texto no distingue mayúsculas.
- Campos de fecha: `YYYY-MM-DD` o milisegundos (se toma el día en Bogotá).
  Etapa y pipeline: id o nombre.
- Respuesta: `{ data: [negocio], meta: { limit, offset, total, next_after } }`,
  del más reciente al más antiguo; `next_after` es el `after` de la siguiente
  página (null al final). El contacto de cada negocio va en `contact_ids`.

**`GET /deals/:id/attachments?expires_in=`** → `{ data: [{ id, file_name, mime_type,
size_bytes, created_at, hubspot_property, url, url_expires_at }] }`, el más
reciente primero. `url` es un enlace firmado de **1 hora** (`expires_in` en
segundos, de 60 a 604800 = 7 días). `hubspot_property`
dice de qué propiedad de HubSpot vino un archivo importado
(`archivo_asesoria_premium`, `comprobante_de_pago`, …); en los adjuntos subidos
en el CRM es `null`.

**`POST /notes`** — nota en la cronología. Con varios registros se crea una
por cada uno (como una nota de HubSpot con varias asociaciones):

```json
{
  "body": "Resumen de la llamada: …\nAudio: https://…/grabacion.wav",
  "timestamp": 1762527845123,
  "deal_ids": ["…"], "contact_ids": ["…"], "company_ids": []
}
```

`body` es texto plano: se escapa, las líneas en blanco separan párrafos y las
URL quedan como enlaces. `timestamp` (opcional) es la fecha de la nota. →
`201 { data: [{ id, object_type, object_id, created_at }] }`.

**`POST /tasks`**

```json
{
  "title": "Llamar al cliente para seguimiento",
  "description": "Resumen de la llamada…",
  "type": "call",
  "priority": "HIGH",
  "due_at": 1762787045123,
  "assignee_email": "asesor@visafacil.co",
  "contact_ids": ["…"], "deal_ids": ["…"]
}
```

`type`: id, `call`/`email`/`meeting` o el nombre de un tipo de la cuenta (sin
tipo, el primero). Responsables: `assignee_email` o `assignee_emails` (hasta
10); sin ellos, quien creó la llave. `priority` (`HIGH`, `MEDIUM`, `LOW`) queda
al final de la descripción: el CRM no tiene prioridad. Sigue las reglas de la
interfaz: calendario de Google y aviso de asignación. → `201 { data: tarea }`.

**`GET /products?code=&active=true&limit=&offset=`** — catálogo de productos
(`id`, `name`, `code`, `unit`, `unit_price`, `tax_rate`, `is_active`, …).

**`POST /invoices`** — registra una factura con sus líneas:

```json
{
  "status": "issued",
  "contact_id": "…", "deal_id": "…",
  "owner_email": "asesor@visafacil.co",
  "issue_date": "2026-11-07", "due_date": 1762527845123,
  "client_contact_info": "ana@example.com 3001234567",
  "items": [{ "product_code": "ASE-01", "quantity": 1 }]
}
```

- `status`: `draft` (por defecto) o `issued` (en HubSpot `open`): se emite en
  la misma transacción y dispara `invoice.issued`.
- Sin `number`, toma el **siguiente de la cuenta** (prefijo y ceros de la
  última factura, p. ej. `CDCVFP-0124` → `CDCVFP-0125`); dos llamadas
  simultáneas no repiten número. Un número repetido → `409`.
- Cliente: `contact_id` o `company_id` (obligatorio). Asesor: `owner_email`
  (por defecto, quien creó la llave). Sin `issue_date`, hoy en Bogotá.
- Línea: `product_id` o `product_code` (copia nombre, unidad, precio e IVA del
  catálogo, salvo los que vengan en la línea), o bien `name` y `unit_price`.
  `quantity` obligatoria; `discount_pct` y `tax_rate` opcionales.
- También `notes`, `client_document`, `seller_name`, `point_of_sale`.
- → `201 { data: factura }` con totales calculados por la base.

**`GET /invoices?number=&status=&contact_id=&company_id=&deal_id=&issued_from=&issued_to=&limit=&offset=`**
y **`GET /invoices/:id`** — consulta de facturas.

### Errores

```json
{ "error": { "code": "invalid_data", "message": "Pipeline no encontrado: Ventas" } }
```

| HTTP | `code` | Cuándo |
| --- | --- | --- |
| 400 | `invalid_json` | Cuerpo que no es JSON o no es un objeto |
| 401 | `unauthorized` | Falta la llave, o es inválida o revocada |
| 403 | `forbidden` | La llave no tiene el permiso de la ruta |
| 404 | `not_found` | Ruta o registro inexistente (o de otra cuenta) |
| 405 | `method_not_allowed` | Método no admitido en la ruta |
| 409 | `conflict` | Duplicado |
| 422 | `invalid_data` | Validación (campos, etapa, propietario, campo personalizado…) |
| 500 | `internal_error` | Error interno (el detalle queda solo en los registros de la función) |

Cada petición autenticada queda en el **registro de la API** (método, ruta,
código, mensaje de error y duración; sin cuerpos, que pueden traer datos
personales). Se borra a los 90 días.

### Ejemplos

```sh
curl -X POST "$CRM_API/contacts" -H "Authorization: Bearer $CRM_KEY" -H "Content-Type: application/json" \
  -d '{"email":"ana@example.com","first_name":"Ana","last_name":"Pérez","phone":"3001234567"}'

curl "$CRM_API/contacts?email=ana@example.com" -H "Authorization: Bearer $CRM_KEY"

curl -X PATCH "$CRM_API/deals/<id>" -H "Authorization: Bearer $CRM_KEY" -H "Content-Type: application/json" \
  -d '{"stage":"Cierre ganado"}'
```

---

## Puesta en marcha (una vez por proyecto)

1. Migración `20261107095000_webhooks_api.sql` (habilita `pg_net` y
   `pg_cron`, y programa los trabajos `webhook-dispatch` cada minuto e
   `integration-logs-cleanup` diario).
2. Secreto de la función de envío:
   `supabase secrets set WEBHOOK_DISPATCH_SECRET="$(openssl rand -hex 32)"`
3. En el editor SQL, con el mismo valor:
   ```sql
   select vault.create_secret('https://<proyecto>.supabase.co/functions/v1/webhook-dispatch', 'webhook_dispatch_url');
   select vault.create_secret('<WEBHOOK_DISPATCH_SECRET>', 'webhook_dispatch_secret');
   ```
   Sin ellos los eventos quedan **pendientes** en el registro (no se pierden)
   y salen en cuanto se configuren.
4. Desplegar:
   `supabase functions deploy webhook-dispatch --no-verify-jwt --use-api` y
   `supabase functions deploy crm-api --no-verify-jwt --use-api`.

## Pruebas

- `npm run test:integrations`: firma, encabezados, destinos bloqueados, rutas,
  validación de entradas, paginación y traducción de errores (casos válidos e
  inválidos).
- `supabase/tests/webhooks_api.sql`: catálogo con los nombres de HubSpot,
  propertyChange por propiedad (estándar y personalizada), associationChange
  por los dos lados, archivo y restauración, eventos y su `previous`, payload,
  reintentos con espera, fallo definitivo, reintento manual, prueba,
  desactivación, permisos, llaves (hash, revocación), operaciones de la API
  (crear/actualizar contacto, negocio por nombre de pipeline y etapa, errores)
  y aislamiento entre cuentas.
- `supabase/tests/api_dapta_operations.sql`: contacto por id (correo y campos
  que se vacían), notas por registro, tareas (tipo, responsables), búsqueda de
  negocios (ventanas de fechas en milisegundos, etapa por nombre, O/Y, NEQ con
  vacíos, paginación, propiedades desconocidas, valores con comillas),
  adjuntos con su propiedad de HubSpot, facturas (numeración, producto por
  código, emisión, número repetido) y aislamiento entre cuentas.
- De punta a punta: crear un destino apuntando a un receptor de prueba (por
  ejemplo webhook.site), «Enviar prueba», verificar la firma y revisar el
  registro; para el fallo, apuntar a una URL que responda 500 y ver los
  reintentos agendados.

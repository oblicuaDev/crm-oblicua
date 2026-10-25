# Estado actual del CRM

**Corte: 25 de octubre de 2026 · rama `main`.** Este documento resume qué
está construido, cómo funciona, el esquema de datos y las reglas de trabajo del
proyecto. Los archivos de `supabase/migrations/` son la fuente de verdad del
esquema; `supabase/tests/` contiene las pruebas que lo verifican.

---

## Directriz principal: la personalización vive en los datos de la cuenta

Oblicua CRM es **multicuenta**: cada empresa usuaria (`organizations`) tiene su
propia lógica de negocio. Por eso:

> **Toda personalización a nivel de cuenta se guarda en la base de datos (o en
> archivos propios de la cuenta en Storage), nunca en el código fuente del CRM.**

- Campos personalizados, opciones de listas, pipelines, etapas, nombres de
  etapas, qué etapa significa «ganado» o «perdido», logos, y cualquier
  configuración futura (plantillas, automatizaciones, permisos por rol…) son
  **filas por `organization_id`**, administradas desde **Configuración**.
- El código solo define el **comportamiento genérico** (cómo se muestra un campo
  de tipo «lista», cómo se mueve un negocio entre etapas…), nunca el contenido
  específico de una cuenta. Ejemplo correcto: el campo «Documento de identidad»
  de Visa Fácil se creó como fila en `custom_fields`; ninguna línea de código lo
  menciona.
- **No** se agregan columnas a las tablas de objetos para una necesidad de una
  cuenta: para eso existen los campos personalizados.
- Las reglas que deben cumplirse siempre (validaciones, permisos, aislamiento
  entre cuentas) se aplican **en Postgres** (checks, triggers y RLS), no solo en
  el cliente: el cliente valida para dar buenos mensajes, la base garantiza.
- Si una regla es global para todas las cuentas (p. ej. la lista de correos
  gratuitos), vive en una función de la base y, si el cliente la necesita, se
  replica con un comentario que indique dónde está la original.

---

## Arquitectura

- **Cliente:** React 19, TypeScript, Vite 8, React Router 7, Tailwind CSS 4.
- **Backend:** Supabase (Postgres + Auth + Storage). No hay servidor propio: el
  cliente consulta con la clave pública y **la RLS es la autorización efectiva**.
- `AuthContext`: sesión, perfil y empresa usuaria. `AccountGate` exige sesión,
  perfil activo y cuenta activa para las rutas privadas.
- `CrmContext`: al entrar carga **solo la configuración** de la cuenta
  (campos personalizados, pipelines y etapas, usuarios) y expone las mutaciones.
  Los registros **no** se cargan de una vez: el contexto guarda una **caché** de
  los registros ya consultados (`recordOf`, `fetchRecords`, `requestRecords`,
  `isMissing`). Los pedidos por id de varios componentes en el mismo instante se
  agrupan en una sola consulta por tipo. `listVersion(tipo)` cambia al crear,
  importar o editar registros, y las listas de ese tipo se vuelven a consultar.
- **Listas del lado del servidor:** las vistas de lista, el tablero, el panel de
  inicio, los buscadores y los selectores consultan la base por página
  (`lib/recordQueries.ts` → funciones `list_records` y `deal_stage_summary`). La
  búsqueda (sin tildes ni mayúsculas), los filtros, el orden y los totales se
  resuelven en Postgres; el navegador solo recibe la página visible (50 en
  listas, 20 por columna en el tablero). Hooks: `useRecordList`,
  `useRecordsById`, `useRecord`, `useRecordSearch`, `useGlobalSearch`,
  `useDealStageSummary`, `useCompanyByDomain`.
- **Carga por registro (`hooks/useRecordData.ts`):** la cronología, las
  asociaciones y los adjuntos **no** se cargan para toda la cuenta; se consultan
  al abrir una ficha, filtrados por ese registro. La cronología trae 20
  actividades y «Ver más» pide las 20 siguientes. El tablero de negocios trae
  las asociaciones de sus negocios visibles en una sola consulta. Cada mutación
  sube la versión del registro afectado (`revisionOf`) y solo ese registro se
  recarga. Las mutaciones de propietario y
  de negocios son **optimistas** (se revierten si la base rechaza el cambio).
- `ToastContext`: notificaciones flotantes (`success`, `error`, `warning`).
- Variables de entorno: solo `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY` en
  `.env.local` (excluido de Git). **Nunca** una clave `service_role` en el cliente.

### Componentes compartidos (usar siempre para objetos nuevos)

Contactos, empresas y negocios usan las mismas piezas para comportarse igual:

| Pieza | Archivo | Qué hace |
| --- | --- | --- |
| Lista | `components/list/RecordListPage.tsx` | Búsqueda, fila de filtros (propietario, fecha de creación, campos cerrados hasta 6 + «Más filtros» Y/O), orden por columnas (`sortable`, la clave es la que entiende `list_records`), paginación de 50 **en la base**, menú «Agregar» (crear/importar), vista previa, vista alternativa (tablero) que recibe la misma consulta |
| Ficha | `components/record/RecordParts.tsx` | `RecordGrid` (3 columnas), `RecordActions`, `AboutCard`, `ActivityTimeline` (con buscador, acciones por actividad y menú «Acciones» → importar cronología), `AssociationCard` |
| Acciones rápidas | `components/record/actions.ts` | Orden único para ficha, vista previa y tarjetas del tablero: primero las que funcionan (nota, llamada, reunión, WhatsApp); `ENABLED_ACTIONS` dice cuáles están activas |
| Propietario | `components/RecordOwnerSelect.tsx` + `UserPicker.tsx` | Selector con búsqueda; modo `inline` sin borde |
| Campos personalizados | `components/CustomFields.tsx`, `CustomFieldsForm.tsx`, `lib/customFields.ts` | Edición en línea y en formularios, según el tipo del campo |
| Notas y actividades | `components/NoteComposer.tsx` | Ventana flotante arrastrable con `kind`: `note`, `meeting`, `call` o `whatsapp`; texto enriquecido saneado (`lib/richText.ts`) y adjuntos |
| Importación | `components/ImportRecordsModal.tsx` + `lib/recordExcel.ts` | Plantilla y lectura de Excel **en el navegador** (el archivo no se sube). Columnas opcionales, listas desplegables y una validación asíncrona contra la base (`resolve`); sirve también para la cronología (`lib/timelineImport.ts`) |
| UI base | `components/ui.tsx` | `Drawer` animado, `Modal`, `ConfirmDialog`, `SortableHeader`, `MoneyInput`, botones e inputs |

---

## Módulos

| Módulo | Estado | Persistencia |
| --- | --- | --- |
| Registro, login, perfil, logo | Funcional | `auth.users`, `organizations`, `profiles`, Storage |
| Contactos | Funcional | `contacts`, `contact_custom_values` |
| Empresas | Funcional | `companies`, `company_custom_values`, `contact_companies` |
| Negocios y pipelines | Funcional | `deals`, `deal_custom_values`, `pipelines`, `pipeline_stages`, `deal_contacts`, `deal_companies` |
| Cronología: notas, reuniones, llamadas, WhatsApp, importación | Funcional | `activities`, `attachments` |
| Archivos adjuntos | Funcional | `attachments`, Storage `record-attachments` |
| Campos personalizados | Funcional (contactos, empresas, negocios) | `custom_fields` |
| Dashboard | Parcial: contactos y negocios reales (conteos y sumas en la base); tareas y cotizaciones de prototipo | Mixto |
| Tareas, cotizaciones, productos, comentarios | Prototipo en memoria | Se pierden al recargar |
| Equipo y matriz de permisos | Vista inicial | Perfil real; matriz en memoria (no autoriza nada) |

### Identidad visual

Paleta **plana** alineada con oblicua.co, definida como tokens en el `@theme` de
`src/index.css` (no se usan colores sueltos en los componentes):

| Token | Uso | Color |
| --- | --- | --- |
| `chrome` / `navy-*` | Barra lateral y superior, textos | `#111114` y grises |
| `brand-*` | Violeta de marca; `brand-900` es el fondo del inicio de sesión | `#4824e4`, `#1a0b4f` |
| `link-*` | Enlaces y focos | `#1e69f8` |
| `accent-*` | Pestaña activa | `#b41af0` |
| `success-*` | **Botones principales** (Agregar, Guardar, Crear…) y éxito | `#12b76a` |
| `danger-*` | Errores y acciones de borrar | `#e5484d` |
| `tan-*` | Avisos | ámbar |

Tipografía Montserrat (títulos serif: Merriweather). Sin sombras salvo paneles
flotantes. El logo es el isotipo `public/oblicua-isotipo.png`, sin marco, en la
barra lateral y en las pantallas de acceso; `.brand-mark` (degradado) solo
queda en la vista de cotización. El enlace «Crear cuenta» está **oculto** en el
inicio de sesión por ahora (la ruta `/register` sigue disponible).

### Registro y acceso (`/register`, `/welcome`, `/login`, `/forgot-password`, `/reset-password`)

El wizard crea usuario, empresa usuaria (nombre + NIT único) y perfil en una
sola transacción (trigger `oblicua_register_account`); el fundador queda como
`superadmin`. Logo JPG/PNG opcional de máx. 200 KB, se sube tras confirmar el
correo. La sesión dura 30 días desde su inicio (límite del cliente). Hoy toda
alta pública abre una cuenta nueva: aún no hay invitaciones a una existente.

### Contactos (`/contacts`, `/contacts/:id`)

- Campos fijos: **correo** (primero), nombre, apellido, teléfono, **propietario**
  (por defecto quien crea; editable en tabla, vista previa y ficha) y **fecha de
  última actividad** (la calcula la base).
- Al crear un contacto con correo corporativo, la base **crea la empresa del
  dominio si no existe** («oblicua.co» → «Oblicua.co») y **asocia** contacto y
  empresa. Los correos gratuitos (Gmail, Hotmail, Outlook, Yahoo, iCloud, ISP
  de hogar…) no generan empresa (`oblicua_private.is_free_email_domain`).

### Empresas (`/companies`, `/companies/:id`)

- Campos fijos: **dominio web** (primero; se normaliza, es único por cuenta y
  no admite correos gratuitos), nombre, propietario y última actividad.
- Mismo comportamiento que contactos (lista, filtros, crear, importar, vista
  previa, ficha con notas). Asociaciones con contactos persistentes.

### Negocios y pipelines (`/deals`, `/deals/:id`, `/settings/pipelines`)

- Campos fijos: **nombre**, **valor** (entero en COP, se formatea mientras se
  escribe), **pipeline**, **etapa** (opciones según el pipeline elegido),
  **propietario** (se puede elegir **otro usuario** al crear, a diferencia de
  contactos y empresas) y última actividad.
- **Un negocio necesita un pipeline:** si la cuenta no tiene ninguno, «Crear»,
  «Importar» y el «+» del encabezado muestran un aviso que lleva a
  Configuración → Pipelines (solo el superadministrador puede configurarlos).
- Vista **Panel** (tablero por etapas del pipeline elegido, con arrastrar y
  soltar) y vista **Lista** (tabla común, filtrable por pipeline). La vista
  elegida se recuerda en el navegador.
- En el tablero, cada columna muestra la cantidad, la **cantidad total** y la
  **cantidad promedio** de la etapa, calculadas en la base sobre todos sus
  negocios (`deal_stage_summary`), y carga **20 tarjetas** con «Ver más». Clic en
  la tarjeta abre la vista previa; clic en el título, la ficha. Las tarjetas
  muestran los contactos y empresas asociados bajo una línea divisoria y, al
  pie, las acciones rápidas (nota, llamada, reunión, WhatsApp) con tooltip.
- Configuración → Pipelines: explica qué es un pipeline; crear (con 6 etapas
  sugeridas), renombrar, reordenar etapas, marcar cada etapa como *en curso*,
  *cierre ganado* o *cierre perdido*, agregar y eliminar. No se puede eliminar
  una etapa ni un pipeline con negocios activos (lo impide la base).
- Importación por Excel: pipeline y etapa por **nombre**; la etapa debe
  pertenecer al pipeline de la fila. El propietario es quien importa.
- Aceptar una cotización (prototipo) mueve el negocio a la etapa «ganado» de su
  pipeline.

### Asociaciones

Desde cualquier ficha, cada caja de asociación (Contactos, Empresas, Negocios)
tiene **«+ Agregar»**, que abre un panel lateral con dos pestañas:

1. **Agregar existente:** buscador del tipo de registro (excluye los ya
   asociados y el propio registro), selección múltiple y botón «Asociar».
2. **Crear nuevo:** el mismo formulario de creación del objeto (mismos campos y
   validaciones); al guardar, el registro queda asociado de una vez.

Cada registro asociado tiene una **×** para quitar la asociación (con
confirmación; el registro no se elimina). Las asociaciones son simétricas: se
ven desde ambos lados. Pares disponibles: contacto↔empresa, contacto↔contacto,
contacto↔negocio y empresa↔negocio. La lógica está en
`lib/associationRepository.ts` (tabla por par), `CrmContext` (`relatedTo`,
`associate`, `dissociate`) y `components/record/RecordAssociations.tsx` +
`AssociationDrawer.tsx`. Para un objeto nuevo basta con agregar su tabla de
asociación y registrarla en `PAIRS`.

**Una asociación = una fila.** Cada par se guarda una sola vez y se lee desde
ambos lados (no se duplica A→B y B→A). Al crearse, un trigger registra **una
sola actividad** `association` (destino = un lado, `related_type/related_id` =
el otro) que la cronología muestra en los dos registros con autor, día y hora,
y que actualiza la fecha de última actividad de ambos. Los adjuntos subidos
directamente también quedan como actividad `attachment`. Quitar una asociación
no borra esa actividad: queda como historial.

### Archivos adjuntos

La caja **Archivos adjuntos** de cada ficha (contacto, empresa, negocio) abre
con «+ Agregar» un panel derecho para **arrastrar y soltar** o **buscar en la
computadora** (varios a la vez). Permitidos por ahora: imágenes (JPG, PNG, GIF,
WebP), PDF, Word, Excel, PowerPoint y ZIP, **máximo 20 MB por archivo**. El
panel valida cada archivo antes de subirlo y muestra su estado (subiendo,
adjuntado o el motivo del rechazo).

Los archivos van al bucket **privado** `record-attachments`, en la carpeta
`<organization_id>/<objeto>/<registro>/`; se abren o descargan con URLs
firmadas de un minuto. Quitar un adjunto (solo quien lo subió o el
superadministrador) es un borrado lógico de la fila `attachments`; el objeto en
Storage se conserva. Las reglas de tipo y tamaño están en el bucket, en la
tabla y en `lib/attachments.ts` (deben coincidir).

**Adjuntos en notas:** la ventana de nota acepta archivos con el botón 📎 de la
barra de formato o arrastrándolos sobre la ventana (mismas reglas). Se suben al
crear la nota y quedan con `attachments.activity_id` apuntando a la nota **y**
asociados al mismo registro, así que se abren desde la nota (chips en la
cronología) o desde la caja de adjuntos, donde se marcan «desde una nota». Un
trigger exige que el adjunto y la nota pertenezcan al mismo registro.

### Actividades (cronología)

Todas las actividades tienen autor (`created_by`), pertenecen a **un** registro
(contacto, empresa o negocio: el «Para»), son plegables, se buscan en la
cronología y solo su autor las elimina (borrado lógico). Se crean desde las
acciones rápidas con la misma ventana flotante (`NoteComposer`), con texto
enriquecido saneado (negrita, cursiva, subrayado, enlaces http/https/mailto) y
adjuntos. La cronología carga de a 20 con «Ver más».

| Tipo | Campos | Cómo se ve en la cronología |
| --- | --- | --- |
| **Nota** (`note`) | Texto (obligatorio) | «Nota de [autor]» |
| **Reunión** (`meeting`) | Título y fecha y hora (obligatorios), **participantes** (contactos, opcional), notas opcionales | «Reunión de [autor]», título, 📅 fecha, participantes enlazados |
| **Llamada** (`call`) | **Un contacto**, entrante o saliente (por defecto saliente), fecha y hora (por defecto la del sistema), notas opcionales | «📞 Llamada con [contacto]», sentido, fecha, «Registrada por …» |
| **WhatsApp** (`whatsapp`) | Los mismos de la llamada | «💬 WhatsApp con [contacto]», sentido, fecha, «Registrado por …» |
| Asociación / adjunto | Los crea la base | «Asoció…» / «Adjuntó…» |

- Desde la ficha de un contacto, ese contacto ya viene como participante o
  como contacto de la llamada (se puede quitar).
- Los contactos de reuniones, llamadas y WhatsApp se guardan en
  `participant_contact_ids` (misma fila, sin tabla aparte). La actividad
  aparece **también en la cronología de cada uno** y cuenta como su última
  actividad con la **fecha de la actividad** (`occurred_at`), no la del registro.
- Correo, enviar correo y tarea siguen en la interfaz como «próximamente».

**Importar cronología:** el menú «Acciones ▾» junto al título «Cronología»
abre un modal para descargar la plantilla de Excel y subirla diligenciada. Una
fila por actividad: tipo (Nota, Llamada, Reunión, WhatsApp), fecha y hora
(`AAAA-MM-DD HH:MM` o `DD/MM/AAAA HH:MM`, hora local), título (reuniones),
correo del contacto (llamada y WhatsApp: uno; reunión: varios separados por
coma), entrante o saliente (vacío = saliente) y notas. El archivo se valida en
el navegador; los correos se buscan en la base y deben ser contactos existentes.
Las filas con error se listan y se omiten. Las actividades quedan en el
registro desde el que se importa, a nombre de quien importa y con la fecha de
su fila (`created_at`), para que la cronología quede en el orden real.

### Correos transaccionales

**Una sola función para toda la aplicación:** `sendEmail()` de `src/lib/email.ts`.

```ts
await sendEmail({
  to: 'cliente@empresa.com',            // uno o varios (máx. 20)
  subject: 'Tu propuesta está lista',
  title: 'Tu propuesta está lista',
  paragraphs: ['Hola Ana,', 'Te compartimos la propuesta.'],
  details: [{ label: 'Negocio', value: 'Portal web' }],
  action: { label: 'Ver propuesta', url: 'https://…' },   // solo https
  replyTo: 'vendedor@oblicua.co',       // opcional
})
```

- El envío lo hace la Edge Function **`send-email`** (`supabase/functions/send-email`)
  por SMTP. Las credenciales son **secretos de la función** (`SMTP_SERVER`,
  `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` y `SMTP_FROM`, el remitente
  verificado en Brevo) y nunca llegan al navegador. Se
  cargan con `supabase secrets set` (ver «Migraciones»); en local viven en
  `.env.local`, que no se sube a Git.
- **Plantilla base única** (`supabase/functions/_shared/emailTemplate.ts`):
  encabezado negro con «oblicua CRM», franja violeta, tarjeta blanca con
  título, párrafos, tabla de detalles, botón verde y pie. Todos los mensajes
  se ven igual; solo cambia el contenido. **Todo el texto se escapa**: no se
  admite HTML en el contenido. Se envía también la versión en texto plano.
- Solo usuarios con sesión pueden enviar. Cada envío queda en
  **`email_messages`** (quién, destinatarios, asunto, `queued`/`sent`/`failed`
  y error técnico) y la base limita a **100 correos por usuario por hora**.
- **Puerto:** Supabase bloquea la salida por los puertos 25 y 587 en las Edge
  Functions; el SMTP debe usar **465 (SSL)** o **2525 (STARTTLS)**. Con Brevo
  (`smtp-relay.brevo.com`) se usa **2525**. Fuera del 465 la función exige
  STARTTLS.
- Para desplegar cambios: `supabase functions deploy send-email --use-api`.

### Campos personalizados (Configuración → Campos)

Por cuenta y por objeto (contacto, empresa, negocio). Tipos: texto, texto
multilínea, número, **solo dígitos** (documentos y códigos; conserva ceros a la
izquierda), fecha, lista desplegable y casilla. La base valida el tipo y las
opciones en cada guardado. Solo el superadministrador crea y archiva campos.
Los campos de lista y casilla aparecen como filtros en las tablas.

### Pendiente

- Archivar/restaurar contactos, empresas y negocios desde la interfaz.
- Tareas, cotizaciones, productos y comentarios persistentes.
- Invitar usuarios a una cuenta existente; permisos por rol reales.
- Buscador de la cronología del lado del servidor (hoy busca en las actividades
  ya cargadas).
- Correo, enviar correo y tareas como actividades reales.
- Tareas, cotizaciones y creación rápida usan selectores con los **primeros 200**
  registros por nombre (prototipo); al hacerlos persistentes deben usar un
  selector con búsqueda (`useRecordSearch`).
- La importación de cronología compara correos en minúsculas: un contacto
  guardado con mayúsculas puede no encontrarse.

---

## Esquema de datos

Todas las tablas propias tienen `organization_id`, `created_at`, `updated_at`,
`created_by` y borrado lógico (`deleted_at`, `deleted_by`); **no hay borrado
físico**. Las relaciones usan FK compuestas `(organization_id, id)` para que
ningún registro pueda apuntar a otra cuenta.

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ PROFILES : "miembros"
    ORGANIZATIONS ||--o{ CUSTOM_FIELDS : "configura"
    ORGANIZATIONS ||--o{ PIPELINES : "configura"
    PIPELINES ||--o{ PIPELINE_STAGES : "etapas"
    PROFILES ||--o{ CONTACTS : "propietario"
    PROFILES ||--o{ COMPANIES : "propietario"
    PROFILES ||--o{ DEALS : "propietario"
    PIPELINE_STAGES ||--o{ DEALS : "etapa"
    CONTACTS ||--o{ CONTACT_COMPANIES : ""
    CONTACTS ||--o{ CONTACT_CONTACTS : ""
    COMPANIES ||--o{ CONTACT_COMPANIES : ""
    DEALS ||--o{ DEAL_CONTACTS : ""
    DEALS ||--o{ DEAL_COMPANIES : ""
    CONTACTS ||--o{ CONTACT_CUSTOM_VALUES : "valores"
    COMPANIES ||--o{ COMPANY_CUSTOM_VALUES : "valores"
    DEALS ||--o{ DEAL_CUSTOM_VALUES : "valores"
    CONTACTS ||--o{ ACTIVITIES : "notas"
    COMPANIES ||--o{ ACTIVITIES : "notas"
    DEALS ||--o{ ACTIVITIES : "notas"
    CONTACTS ||--o{ ATTACHMENTS : "adjuntos"
    COMPANIES ||--o{ ATTACHMENTS : "adjuntos"
    DEALS ||--o{ ATTACHMENTS : "adjuntos"
```

| Tabla | Columnas propias | Reglas clave |
| --- | --- | --- |
| `organizations` | `name`, `nit`, `logo_path` | NIT único (también su base sin dígito de verificación) |
| `profiles` | `first_name`, `last_name`, `job_title`, `role` | `role`: `superadmin`, `admin`, `manager`, `sales`; el cliente no puede cambiarlo |
| `contacts` | `first_name`, `last_name`, `email`, `phone`, `owner_id`, `last_activity_at` | Al insertar, `owner_id` = quien crea; trigger de empresa automática por dominio |
| `companies` | `name`, `domain`, `owner_id`, `last_activity_at` | Dominio normalizado, único activo por cuenta, sin correos gratuitos |
| `contact_companies` | `contact_id`, `company_id` | Par activo único |
| `contact_contacts` | `contact_a_id`, `contact_b_id` | Simétrica: menor id primero (check); par activo único |
| `pipelines` | `name`, `position` | Nombre activo único por cuenta; solo superadmin escribe |
| `pipeline_stages` | `pipeline_id`, `name`, `position`, `outcome` | `outcome`: `open`, `won`, `lost`; solo superadmin escribe |
| `deals` | `name`, `amount` (bigint ≥ 0), `pipeline_id`, `stage_id`, `owner_id`, `last_activity_at` | La etapa debe pertenecer al pipeline (FK compuesta + trigger); propietario puede ser otro usuario activo |
| `deal_contacts`, `deal_companies` | `deal_id` + `contact_id` / `company_id` | Par activo único |
| `custom_fields` | `object_type`, `field_key`, `label`, `field_type`, `options`, `required`, `description` | `field_key` único activo por cuenta y objeto; solo superadmin crea/archiva |
| `*_custom_values` | `<objeto>_id`, `field_id`, `value` (texto) | Trigger valida tipo y opciones del campo |
| `email_messages` | `recipients` (text[]), `subject`, `status`, `error` | Lo escribe la función `send-email` con la sesión de quien envía; máx. 100 por usuario por hora |
| `activities` | `activity_type`, `contact_id` / `company_id` / `deal_id`, `body_html`, `related_type`, `related_id`, `title`, `occurred_at`, `participant_contact_ids` (uuid[]), `call_direction` (`inbound`/`outbound`) | Exactamente un registro destino; `association`/`attachment` las crea la base; reunión exige título y fecha; llamada y WhatsApp exigen un contacto, sentido y fecha; los participantes deben ser contactos activos de la cuenta, sin repetir; solo el autor edita o archiva |

Funciones en `oblicua_private` (no expuestas por la API): `current_organization_id`,
`is_superadmin`, `is_free_email_domain`, `company_domain_from_email`, validadores
de valores, propietario, dominio y etapa, `refresh_last_activity` (mantiene
`last_activity_at`, incluidas las actividades donde el contacto participa),
`validate_participants`, `protect_pipeline_in_use`, `fold` (texto sin tildes) y
`record_list_source`. Expuestas (seguridad del invocador, la RLS aplica):
`public.organization_members()` (miembros activos de la propia cuenta con su
correo), `public.list_records(...)` (página de ids ordenada + total, con
búsqueda, propietario, fechas, pipeline, etapa y filtros de campos Y/O) y
`public.deal_stage_summary(...)` (cantidad y valor por etapa con los mismos
filtros).

### Seguridad (RLS)

- `anon` no tiene acceso a ninguna tabla propia.
- Cada usuario solo lee y escribe filas de **su** cuenta activa.
- Configuración (campos, pipelines, etapas, logo) solo la escribe el
  `superadmin`.
- Archivar exige que quien archiva quede como `deleted_by`; donde hace falta,
  una política permite al autor leer sus filas archivadas (Postgres valida la
  fila nueva de un `UPDATE` contra las políticas de lectura).

---

## Migraciones (en orden)

1. `20261024170007_account_registration.sql` — cuentas, perfiles, alta atómica, RLS, bucket de logos.
2. `20261024170741_unique_company_nit.sql` — NIT base único.
3. `20261025001101_contact_module.sql` — contactos, campos y valores.
4. `20261025001643_archived_custom_field_access.sql` — lectura de campos archivados por superadmin.
5. `20261025120000_contact_owner.sql` — propietario de contactos y lectura de perfiles de la cuenta.
6. `20261025130000_organization_members.sql` — miembros con correo.
7. `20261025140000_activities_notes.sql` — notas.
8. `20261025150000_activities_archive_access.sql` — archivado de actividades por su autor.
9. `20261026090000_company_module.sql` — empresas, valores y notas de empresa.
10. `20261026100000_contact_company_auto_association.sql` — empresa automática por dominio y asociación.
11. `20261026110000_free_email_domains.sql` / 12. `20261026120000_free_email_domains_exact.sql` — lista única de correos gratuitos.
13. `20261026130000_last_activity_at.sql` — fecha de última actividad.
14. `20261026140000_digits_field_type.sql` — tipo «Solo dígitos».
15. `20261027090000_deal_module.sql` — pipelines, etapas, negocios, valores, asociaciones y notas de negocio.
16. `20261028090000_contact_contacts.sql` — asociación entre contactos.
17. `20261029090000_attachments.sql` — bucket `record-attachments` y tabla `attachments`.
18. `20261029100000_note_attachments.sql` — adjuntos de notas (`attachments.activity_id`).
19. `20261030090000_association_activities.sql` — asociaciones y adjuntos como actividades.
20. `20261030100000_single_association_activity.sql` — una sola actividad por asociación, visible en ambos registros.
21. `20261031090000_server_side_lists.sql` — `list_records` y `deal_stage_summary` (listas, tablero y panel del lado del servidor).
22. `20261101090000_meeting_activities.sql` — reuniones: título, fecha, participantes y última actividad de los participantes.
23. `20261101100000_call_activities.sql` — llamadas: contacto, sentido y fecha.
24. `20261101110000_whatsapp_activities.sql` — WhatsApp con los mismos campos de la llamada.
25. `20261102090000_email_messages.sql` — registro de correos enviados y límite por hora.

Para aplicar: `supabase db push --linked`. Una migración aplicada no se edita:
los cambios van en una migración nueva.

## Pruebas y verificación

```sh
npm run build
npm run lint
for t in account_registration contact_module contact_owner activities company_module \
         contact_company_association last_activity deal_module associations attachments association_activities \
         server_side_lists meeting_activities call_activities timeline_import email_messages; do
  DO_NOT_TRACK=1 supabase db query --linked --file supabase/tests/$t.sql
done
```

Cada prueba SQL corre en una transacción que se revierte y termina con una fila
`PASS: …`. Toda regla nueva de la base debe venir con su prueba.

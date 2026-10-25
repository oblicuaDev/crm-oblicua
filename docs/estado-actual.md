# Estado actual del CRM

**Corte: 25 de octubre de 2026 · rama `Adjuntos`.** Este documento resume qué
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
- `CrmContext`: carga las listas de contactos, empresas y negocios, pipelines y
  campos personalizados, y expone las mutaciones.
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
| Lista | `components/list/RecordListPage.tsx` | Búsqueda, fila de filtros (propietario, fecha de creación, campos cerrados hasta 6 + «Más filtros» Y/O), orden por columnas, paginación de 50, menú «Agregar» (crear/importar), vista previa, vista alternativa (tablero) |
| Ficha | `components/record/RecordParts.tsx` | `RecordGrid` (3 columnas), `RecordActions`, `AboutCard`, `ActivityTimeline` (con buscador y acciones), `AssociationCard` |
| Propietario | `components/RecordOwnerSelect.tsx` + `UserPicker.tsx` | Selector con búsqueda; modo `inline` sin borde |
| Campos personalizados | `components/CustomFields.tsx`, `CustomFieldsForm.tsx`, `lib/customFields.ts` | Edición en línea y en formularios, según el tipo del campo |
| Notas | `components/NoteComposer.tsx` | Ventana flotante arrastrable, texto enriquecido saneado (`lib/richText.ts`) |
| Importación | `components/ImportRecordsModal.tsx` + `lib/recordExcel.ts` | Plantilla y lectura de Excel **en el navegador** (el archivo no se sube) |
| UI base | `components/ui.tsx` | `Drawer` animado, `Modal`, `ConfirmDialog`, `SortableHeader`, `MoneyInput`, botones e inputs |

---

## Módulos

| Módulo | Estado | Persistencia |
| --- | --- | --- |
| Registro, login, perfil, logo | Funcional | `auth.users`, `organizations`, `profiles`, Storage |
| Contactos | Funcional | `contacts`, `contact_custom_values` |
| Empresas | Funcional | `companies`, `company_custom_values`, `contact_companies` |
| Negocios y pipelines | Funcional | `deals`, `deal_custom_values`, `pipelines`, `pipeline_stages`, `deal_contacts`, `deal_companies` |
| Notas (cronología) | Funcional | `attachments` | `contact_id` / `company_id` / `deal_id`, `activity_id`, `storage_path`, `file_name`, `mime_type`, `size_bytes` | Un registro destino; extensión permitida y ≤ 20 MB; ruta dentro de la carpeta de la cuenta; si viene de una nota, mismo registro que la nota |
| `activities` |
| Campos personalizados | Funcional (contactos, empresas, negocios) | `custom_fields` |
| Dashboard | Parcial: contactos y negocios reales; tareas y cotizaciones de prototipo | Mixto |
| Tareas, cotizaciones, productos, comentarios | Prototipo en memoria | Se pierden al recargar |
| Equipo y matriz de permisos | Vista inicial | Perfil real; matriz en memoria (no autoriza nada) |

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

### Actividades y notas

Notas con autor (`created_by`), texto enriquecido saneado con lista blanca
(negrita, cursiva, subrayado, enlaces http/https/mailto), plegables, con
buscador y eliminación lógica solo por su autor. Una nota pertenece a **un**
registro: contacto, empresa o negocio. Los demás tipos de actividad (llamada,
reunión, correo, WhatsApp, tarea) están en la interfaz pero deshabilitados.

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
- Paginación y filtros del lado del servidor para las **listas** de contactos,
  empresas y negocios (hoy se cargan todos y se filtran en el navegador).
- Buscador de la cronología del lado del servidor (hoy busca en las actividades
  ya cargadas).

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
| `activities` | `activity_type`, `contact_id` / `company_id` / `deal_id`, `body_html`, `related_type`, `related_id` | Exactamente un registro destino; `association`/`attachment` las crea la base; solo el autor edita o archiva notas |

Funciones en `oblicua_private` (no expuestas por la API): `current_organization_id`,
`is_superadmin`, `is_free_email_domain`, `company_domain_from_email`, validadores
de valores, propietario, dominio y etapa, `refresh_last_activity` (mantiene
`last_activity_at`) y `protect_pipeline_in_use`. Expuesta: `public.organization_members()`
(miembros activos de la propia cuenta con su correo).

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

Para aplicar: `supabase db push --linked`. Una migración aplicada no se edita:
los cambios van en una migración nueva.

## Pruebas y verificación

```sh
npm run build
npm run lint
for t in account_registration contact_module contact_owner activities company_module \
         contact_company_association last_activity deal_module associations attachments association_activities; do
  DO_NOT_TRACK=1 supabase db query --linked --file supabase/tests/$t.sql
done
```

Cada prueba SQL corre en una transacción que se revierte y termina con una fila
`PASS: …`. Toda regla nueva de la base debe venir con su prueba.

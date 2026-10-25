# Estado actual del CRM y esquema de datos

**Corte: 24 de octubre de 2026.** Este documento describe lo implementado en
las rutas, el estado de React y las migraciones de este repositorio. Los archivos
de `supabase/migrations/` son la fuente de verdad del esquema.

## Arquitectura

El cliente usa React 19, TypeScript, Vite 8, React Router 7 y Tailwind CSS 4.
`AuthContext` mantiene la sesión y carga el perfil y la empresa del usuario.
`CrmContext` carga contactos y sus campos desde Supabase; los demás objetos
comerciales siguen en memoria. `AccountGate` exige sesión, perfil activo y
empresa activa para abrir las rutas privadas.

Una **empresa usuaria** (`organizations`) es el espacio de datos de una cuenta.
Una **empresa comercial** de `/companies` es un objeto distinto y hoy no tiene
tabla SQL. El fundador de cada empresa usuaria recibe `superadmin` en Postgres.
El estado heredado de la interfaz lo representa como `admin`, pero la RLS usa el
rol real de `profiles` y no esa representación visual.

| Área | Estado | Persistencia |
| --- | --- | --- |
| Registro, login, perfil | Funcional | Supabase Auth, `organizations`, `profiles` |
| Logo de empresa usuaria | Funcional y opcional | Storage privado y `organizations.logo_path` |
| Contactos y campos de contacto | Funcional | `contacts`, `custom_fields`, `contact_custom_values` |
| Dashboard | Vista con cálculos del prototipo | Contactos reales y demás objetos en memoria |
| Empresas comerciales, negocios, tareas, cotizaciones | Interfaces de prototipo | Memoria de React; se pierden al recargar |
| Notas, actividades, comentarios y asociaciones | Parcial o pendiente | Memoria de React o sin implementar |
| Equipo y matriz de permisos | Vista inicial | Perfil actual real; matriz en memoria |

`src/data/seed.ts` conserva datos de referencia, pero no se cargan registros
comerciales de demostración en una cuenta nueva. Al salir o cambiar de usuario,
se desmonta el estado comercial en memoria.

## Módulos

### Registro de cuenta y bienvenida (`/register`, `/welcome`)

El wizard pide nombre, apellidos, correo, cargo, contraseña y confirmación;
después, nombre y NIT de la empresa, más logo JPG/PNG opcional de máximo **200 KB
(204800 bytes)**. El cliente normaliza el NIT y valida tipo, firma y tamaño del
archivo. `supabase.auth.signUp` crea el usuario; un trigger de `auth.users` crea
empresa y perfil en la misma transacción. Si el NIT está repetido o un dato no
cumple las restricciones, se revierte el alta. El trigger fija `superadmin`: no
acepta rol ni empresa elegidos por el cliente. Se requiere confirmar el correo.

El logo se sube después de confirmar e iniciar sesión. Si se seleccionó durante
el registro, queda temporalmente en IndexedDB de ese navegador. `/welcome`
permite subirlo, elegirlo de nuevo o continuar sin él. La ruta del objeto se
guarda en `organizations.logo_path`.

### Login y sesión (`/login`, `/forgot-password`, `/reset-password`)

El login usa Supabase Auth con correo y contraseña. El navegador conserva la
sesión en almacenamiento local y renueva el access token. La aplicación fija
una ventana de **30 días desde el inicio de cada sesión**, asociada al
`session_id`: la renovación del token no reinicia ese plazo. Al vencer, cierra
la sesión local. Es un límite aplicado por el cliente, no una caducidad del
refresh token impuesta por Postgres. Cerrar sesión o borrar los datos del
navegador exige volver a ingresar.

La recuperación envía un enlace por Supabase Auth y permite definir contraseña
nueva en `/reset-password`. El acceso al CRM requiere volver a cargar un perfil
y una empresa activos; una cuenta archivada queda fuera.

### Configuración (`/settings/*`)

- **Perfil:** muestra empresa, NIT, correo y rol. Persiste nombre, apellidos y
  cargo en `profiles`; el correo es de solo lectura.
- **Equipo:** muestra al usuario actual y su rol. Aún no existen invitaciones,
  lista persistente de miembros ni alta en una empresa existente.
- **Permisos:** permite editar una matriz visual para `admin`, `manager` y
  `sales`. Vive solo en React, se pierde al recargar y **no autoriza consultas
  SQL**. Las políticas RLS son la autorización efectiva.
- **Campos:** muestra campos base y deja crear y archivar campos personalizados.
  Los de contacto persisten; su creación y archivo requieren `superadmin` según
  RLS. Los de empresas comerciales y negocios solo viven en memoria.
- **Integraciones:** comprueba si responde la API de Supabase; aún no gestiona
  integraciones externas.

### Contactos (`/contacts`, `/contacts/:id`)

Los únicos datos base son **nombre, apellido, correo y número telefónico**,
obligatorios al crear. Cada contacto se guarda con el `organization_id` de la
cuenta activa. La lista carga contactos no archivados, busca por esos cuatro
datos y abre la ficha. Los demás atributos se definen por empresa en
`custom_fields` y sus valores viven en `contact_custom_values`.

Los campos cerrados (`select`, `checkbox`) son filtros: hasta cinco aparecen
arriba y los siguientes se configuran en un panel derecho con grupos «Y»
(todos) u «O» (cualquiera). El filtrado ocurre en el navegador sobre los
contactos cargados; todavía no hay paginación ni filtros SQL del servidor.

La ficha tiene tres columnas: identidad, fecha, datos y campos personalizados
a la izquierda; cronología en el centro; tarjetas desplegables de negocios,
contactos, adjuntos y empresas asociadas a la derecha. Los cinco botones de
nota, tarea, WhatsApp, registrar correo y enviar correo están visibles pero
desactivados. La cronología solo lee actividades del estado en memoria. Las
asociaciones y adjuntos no tienen tablas persistentes. La edición de valores
personalizados sí se guarda en Supabase.

### Dashboard (`/`)

Calcula contactos creados, negocios abiertos/ganados, cotizaciones abiertas y
tareas vencidas, más pipeline y registros recientes. Solo los contactos son
persistentes. La fecha de referencia está **fijada en el código al 23 de agosto
de 2026**; los rangos y vencimientos aún no sirven como indicadores actuales.

### Empresas comerciales (`/companies`, `/companies/:id`)

Mismo comportamiento que contactos: lista con búsqueda, fila de filtros
(propietario, fecha de creación y campos cerrados), orden por columnas,
paginación de 50, menú «Agregar empresas» (crear/importar), vista previa y
ficha a tres columnas con notas. Campos base: **dominio web, nombre y
propietario**. El dominio se normaliza (sin protocolo, `www` ni ruta), es único
por cuenta y no admite correos gratuitos (Gmail, Yahoo, Hotmail, Outlook,
iCloud…). Persiste en `companies` y `company_custom_values`. Contactos y
empresas comparten `RecordListPage`, `RecordParts`, `RecordOwnerSelect`,
`NoteComposer` e `ImportRecordsModal` para mantener las funciones uniformes.
La asociación contacto ↔ empresa es persistente y automática por dominio del correo; la asociación manual («Agregar») y con negocios está pendiente.

### Negocios (`/deals`, `/deals/:id`)

La lista alterna tablero por etapas y tabla, con búsqueda y filtros. Puede
mover negocios entre etapas en memoria y la ficha muestra sus datos y
asociaciones disponibles. El botón «Agregar negocios» de la lista aún no tiene
acción; el menú global ofrece creación en memoria. No hay `public.deals` ni
relación SQL entre contactos y negocios.

### Tareas (`/tasks`)

Permite crear, filtrar, cambiar estado y asociar tareas a objetos del estado
actual. Todo se pierde al recargar. La pantalla utiliza una fecha «hoy» fija de
**23 de agosto de 2026** para sus filtros de vencimiento. No existe tabla SQL.

### Cotizaciones (`/quotes`, `/quotes/new`, `/quotes/:id`, `/quotes/:id/edit`)

Hay listado con filtros y editor por pasos, líneas de producto, descuentos,
IVA, condiciones y cálculo de totales. Crear, editar, cambiar estado y eliminar
modifican solo React. La numeración `COT-2026-...` se calcula en memoria y no
garantiza unicidad. El catálogo de productos tampoco tiene tabla. No hay envío
real ni documentos persistentes.

### Actividades, comentarios, búsqueda y creación rápida

Los componentes de actividades y comentarios permiten registros temporales en
las fichas donde están integrados. La ficha nueva de contacto muestra su
cronología de solo lectura y deja pendiente la captura desde sus botones. La
búsqueda global busca en contactos cargados y en empresas comerciales y
negocios en memoria; no consulta un índice del servidor. «Crear registro» abre
formularios rápidos: contactos persiste, y empresas comerciales, negocios y
tareas solo cambian memoria.

## Esquema de base de datos

Hay **cinco tablas propias en `public`**, además de `auth.users` y Storage
administrados por Supabase. No hay tablas para empresas comerciales, negocios,
tareas, cotizaciones, productos, notas, actividades, comentarios, adjuntos ni
sus asociaciones.

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "id"
    AUTH_USERS ||--o{ ORGANIZATIONS : "created_by"
    ORGANIZATIONS ||--o{ PROFILES : "organization_id"
    ORGANIZATIONS ||--o{ CONTACTS : "organization_id"
    ORGANIZATIONS ||--o{ CUSTOM_FIELDS : "organization_id"
    CONTACTS ||--o{ CONTACT_CUSTOM_VALUES : "organization_id + contact_id"
    CUSTOM_FIELDS ||--o{ CONTACT_CUSTOM_VALUES : "organization_id + field_id"
```

### `auth.users`

Supabase gestiona identidad, correo y contraseña. `auth.users.id` es
`profiles.id`. El trigger `oblicua_register_account` llama a
`oblicua_private.register_account()` tras el alta. Hoy toda alta pública abre
una empresa nueva.

### `public.organizations` — empresa usuaria

| Columna | Tipo y regla | Uso |
| --- | --- | --- |
| `id` | `uuid` PK, generado | Identificador del tenant |
| `name` | `text` obligatorio, 2–160 caracteres | Nombre de cuenta |
| `nit` | `text` obligatorio, 6–15 dígitos y dígito opcional | NIT normalizado |
| `logo_path` | `text` opcional, debe empezar por `id/` | Ruta en Storage |
| `created_at`, `updated_at` | `timestamptz` obligatorios | Auditoría |
| `created_by` | `uuid` obligatorio → `auth.users.id` | Fundador |
| `deleted_at`, `deleted_by` | `timestamptz` y `uuid` → `auth.users.id`, juntos o nulos | Borrado lógico |

`nit` es único. Un índice adicional impide duplicar la parte base del NIT con
y sin dígito de verificación. Un trigger mantiene `updated_at`.

### `public.profiles` — usuario y pertenencia

| Columna | Tipo y regla | Uso |
| --- | --- | --- |
| `id` | `uuid` PK → `auth.users.id` | Un perfil por usuario |
| `organization_id` | `uuid` obligatorio → `organizations.id` | Empresa del usuario |
| `first_name`, `last_name` | `text` obligatorios, 1–80 caracteres | Nombre y apellidos |
| `job_title` | `text` obligatorio, 1–120 caracteres | Cargo |
| `role` | `text`: `superadmin`, `admin`, `manager`, `sales` | Rol SQL |
| `created_at`, `updated_at` | `timestamptz` obligatorios | Auditoría |
| `deleted_at`, `deleted_by` | `timestamptz` y `uuid` → `auth.users.id`, juntos o nulos | Borrado lógico |

`organization_id NOT NULL` obliga a que cada usuario de aplicación pertenezca
a una empresa. No existe aún flujo para agregar usuarios a una existente.

### `public.contacts` — cuatro campos base

| Columna | Tipo y regla | Uso |
| --- | --- | --- |
| `id` | `uuid` PK, generado | Contacto |
| `organization_id` | `uuid` obligatorio → `organizations.id` | Empresa dueña |
| `first_name`, `last_name` | `text` obligatorios, 1–80 caracteres | Nombre y apellido |
| `email` | `text` obligatorio, patrón básico de correo | Correo |
| `phone` | `text` obligatorio, 3–40 caracteres | Teléfono |
| `owner_id` | `uuid` obligatorio → `profiles(organization_id, id)` | Propietario; editable |
| `created_at`, `updated_at` | `timestamptz` obligatorios | Auditoría |
| `created_by` | `uuid` obligatorio → `auth.users.id` | Creador |
| `deleted_at`, `deleted_by` | `timestamptz` y `uuid` → `auth.users.id`, juntos o nulos | Borrado lógico |

`(organization_id, id)` también es único para permitir FK compuestas. El
correo **no** es único. Existen índices parciales de contactos activos por
empresa y fecha, y por email en minúsculas.

### `public.custom_fields` — definición de campos

| Columna | Tipo y regla | Uso |
| --- | --- | --- |
| `id` | `uuid` PK, generado | Campo |
| `organization_id` | `uuid` obligatorio → `organizations.id` | Empresa dueña |
| `object_type` | `text`: `contact`, `company`, `deal` | Tipo de registro |
| `field_key` | `text`, patrón `^[a-z][a-z0-9_]{0,63}$` | Nombre interno |
| `label` | `text` obligatorio, 1–120 caracteres | Etiqueta |
| `field_type` | `text`, `textarea`, `number`, `digits`, `date`, `select`, `checkbox` | Tipo de entrada |
| `options` | `text[]`, 1–100 para `select`; vacío en otros tipos | Valores cerrados |
| `required` | `boolean`, predeterminado `false` | Exigencia del formulario |
| `description` | `text` opcional | Ayuda |
| `created_at`, `updated_at` | `timestamptz` obligatorios | Auditoría |
| `created_by` | `uuid` obligatorio → `auth.users.id` | Creador |
| `deleted_at`, `deleted_by` | `timestamptz` y `uuid` → `auth.users.id`, juntos o nulos | Borrado lógico |

`(organization_id, object_type, field_key)` es único **entre campos activos**.
El esquema permite definiciones `company` y `deal`, pero la UI solo persiste
las de contacto.

### `public.contact_custom_values` — valores por contacto

| Columna | Tipo y regla | Uso |
| --- | --- | --- |
| `id` | `uuid` PK, generado | Fila de valor |
| `organization_id` | `uuid` obligatorio | Empresa del contacto y del campo |
| `contact_id` | `uuid` obligatorio | Contacto |
| `field_id` | `uuid` obligatorio | Definición |
| `value` | `text` obligatorio, máximo 4000 caracteres | Valor serializado |
| `created_at`, `updated_at` | `timestamptz` obligatorios | Auditoría |
| `created_by` | `uuid` obligatorio → `auth.users.id` | Creador |
| `deleted_at`, `deleted_by` | `timestamptz` y `uuid` → `auth.users.id`, juntos o nulos | Borrado lógico |

Las FK compuestas `(organization_id, contact_id)` y `(organization_id,
field_id)` impiden cruzar empresas. `(contact_id, field_id)` es único incluso
si la fila se archiva. Un trigger exige un campo de contacto activo y valida
opciones de lista, `true`/`false`, número y formato de fecha. Todos los valores
se serializan como texto; no se agregan columnas a `contacts`.

### Storage: `organization-logos`

Bucket privado, limitado a `image/jpeg` o `image/png` y 204800 bytes por objeto.
La ruta comienza por el UUID de la empresa. La lectura se restringe a quien
puede acceder a esa empresa; la inserción exige `superadmin` activo. El cliente
lee con URL firmada breve. No hay políticas de `UPDATE` ni `DELETE` de objetos;
los logos anteriores se conservan al reemplazar uno.

## RLS, soft delete y límites del esquema

- RLS está habilitada en las cinco tablas. `anon` no tiene acceso directo.
  Los usuarios autenticados leen datos de su empresa activa; en `profiles`
  leen su propio perfil. Las políticas de escritura validan empresa y usuario.
- Solo `superadmin` puede crear y archivar definiciones de campos o cambiar la
  ruta del logo. El cliente no puede modificar `profiles.role`, la empresa del
  perfil ni `organization_id` de contactos, campos o valores.
- No se concede `DELETE` físico. Todas las tablas propias tienen
  `deleted_at`/`deleted_by` y las consultas normales ocultan archivados.
  Archivar campos de contacto ya tiene UI; archivar/restaurar contactos y
  restaurar campos aún no. El superadministrador puede leer campos archivados
  para una futura restauración.
- El formulario exige los campos personalizados marcados `required` al crear
  un contacto. La base valida el valor **cuando se envía**, pero todavía no
  obliga a que todo contacto tenga una fila para cada campo requerido.
- No existen FK persistentes hacia empresas comerciales, negocios, adjuntos o
  actividades. Las asociaciones visibles del prototipo viven en React.

## Migraciones, pruebas y configuración

Las migraciones vigentes, en orden, son:

1. `20261024170007_account_registration.sql`: empresas, perfiles, alta
   atómica, RLS y bucket.
2. `20261024170741_unique_company_nit.sql`: NIT base único.
3. `20261025001101_contact_module.sql`: contactos, campos, valores y RLS.
4. `20261025001643_archived_custom_field_access.sql`: lectura de campos
   archivados por `superadmin`.
5. `20261025120000_contact_owner.sql`: `contacts.owner_id` (propietario,
   FK compuesta a `profiles` de la misma empresa, por defecto el creador y
   obligatorio como creador al insertar) y lectura de perfiles de la empresa.
6. `20261025130000_organization_members.sql`: miembros de la cuenta con correo.
7. `20261025140000_activities_notes.sql`: tabla `activities` (notas con autor).
8. `20261025150000_activities_archive_access.sql`: archivado de actividades por su autor.
9. `20261026090000_company_module.sql`: `companies`, `company_custom_values` y
   notas de empresa (`activities.company_id`).
10. `20261026100000_contact_company_auto_association.sql`: tabla
   `contact_companies` y trigger que, al crear un contacto con correo
   corporativo, crea la empresa del dominio si no existe («oblicua.co» →
   «Oblicua.co») y asocia contacto y empresa. Los correos gratuitos no generan
   empresa. Se aplicó también a los contactos existentes.
11. `20261026110000_free_email_domains.sql` y `20261026120000_free_email_domains_exact.sql`:
   lista única de correos gratuitos (`oblicua_private.is_free_email_domain`).
12. `20261026130000_last_activity_at.sql`: `last_activity_at` en contactos y
   empresas, mantenida por trigger al crear o archivar actividades; el cliente
   no puede escribirla.
13. `20261026140000_digits_field_type.sql`: tipo de campo `digits` («Solo
   dígitos») para todas las cuentas, validado en contactos y empresas.

El frontend toma `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY` de `.env.local` al
compilar. Vite expone **solo esas dos variables públicas** mediante una lista
explícita. `.env.local` está excluido de Git; una clave `service_role` nunca
debe ir al cliente.

```sh
npm run build
npm run lint
npm run test:config
npm run test:auth
npm run supabase:check
DO_NOT_TRACK=1 supabase db query --linked --file supabase/tests/account_registration.sql
DO_NOT_TRACK=1 supabase db query --linked --file supabase/tests/contact_module.sql
DO_NOT_TRACK=1 supabase db query --linked --file supabase/tests/contact_owner.sql
DO_NOT_TRACK=1 supabase db query --linked --file supabase/tests/activities.sql
DO_NOT_TRACK=1 supabase db query --linked --file supabase/tests/company_module.sql
DO_NOT_TRACK=1 supabase db query --linked --file supabase/tests/contact_company_association.sql
DO_NOT_TRACK=1 supabase db query --linked --file supabase/tests/last_activity.sql
```

Las pruebas SQL se ejecutan en transacciones que revierten sus registros. La
explicación detallada del backend y Auth está en `docs/backend.md`.

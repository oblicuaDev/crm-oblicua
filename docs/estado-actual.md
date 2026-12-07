# Estado actual del CRM

**Corte: 30 de octubre de 2026 · rama `correcciones-vistas-cne`.** Este documento resume qué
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
  de Visa Fácil se creó como fila en `custom_fields`. **Excepción pendiente:** la
  factura lee la cédula del contacto por la clave `documento_de_identidad`
  (`contactDocument` en `lib/invoiceSettings.ts` y en la función
  `invoice-document`); lo correcto sería elegir ese campo en el ajuste
  preestablecido de facturas.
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
| Lista | `components/list/RecordListPage.tsx` (`Pagination` también se usa en tareas) | Búsqueda, pestañas «Todos»/«Mis», fila de filtros (propietario y fecha de creación fijos; el botón «+» agrega campos cerrados, guardados por usuario y vista en `user_view_filters`), botón «Ordenar por» y orden por columnas (`sortable`, la clave es la que entiende `list_records`), columnas adicionales con «+» y reordenables arrastrando (por usuario y tipo de registro), búsqueda también en campos abiertos, paginación centrada de 25, 50 o 100 **en la base** (el tamaño se recuerda en una cookie por tipo de registro), menú «Agregar» (crear/importar), vista previa, vista alternativa (tablero) que recibe la misma consulta |
| Ficha | `components/record/RecordParts.tsx` | `RecordGrid` (3 columnas), `RecordActions`, `AboutCard` («Información clave»), `FieldGroupCards` (una caja por grupo de campos); `RecordTabs.tsx` (pestañas de la columna central), `ActivityTimeline` (con buscador, tareas intercaladas, acciones por actividad y menú «Acciones» → importar cronología), `AssociationCard`. Las cajas de las columnas izquierda y derecha se despliegan con animación (`.card-collapse` en `index.css`) |
| Acciones rápidas | `components/record/actions.ts` | Orden único para ficha, vista previa y tarjetas del tablero: primero las que funcionan (nota, llamada, reunión, WhatsApp, tarea); `ENABLED_ACTIONS` dice cuáles están activas y la acción solo se habilita si quien la usa pasa su manejador |
| Propietario | `components/RecordOwnerSelect.tsx` + `UserPicker.tsx` | Selector con búsqueda; modo `inline` sin borde |
| Campos personalizados | `components/CustomFields.tsx`, `CustomFieldsForm.tsx`, `lib/customFields.ts` | Edición en línea y en formularios, según el tipo del campo; los de tipo «Archivos» usan `FileFields` (`components/record/RecordAttachments.tsx`) y solo existen en la ficha |
| Notas y actividades | `components/NoteComposer.tsx` | Ventana flotante arrastrable con `kind`: `note`, `meeting`, `call` o `whatsapp`; texto enriquecido saneado (`lib/richText.ts`) y adjuntos |
| Importación | `components/ImportRecordsModal.tsx` + `lib/recordExcel.ts` | Plantilla y lectura de Excel **en el navegador** (el archivo no se sube). Columnas opcionales, listas desplegables y una validación asíncrona contra la base (`resolve`); sirve también para la cronología (`lib/timelineImport.ts`) |
| Tareas | `components/tasks/` (`TaskFormDrawer`, `TaskDrawer`, `TaskParts`, `RecordTasks`), `lib/taskRepository.ts`, `lib/taskDisplay.ts`, `hooks/useTasks.ts` | Formulario de crear/editar, ficha en panel lateral, barra de progreso, casilla «mi parte», responsables y la caja «Tareas» de las fichas |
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
| Campos personalizados y grupos de campos | Funcional (contactos, empresas, negocios) | `custom_fields`, `custom_field_groups` |
| Dashboard | Contactos, negocios, tareas y cotizaciones abiertas (conteos y sumas en la base) | Supabase |
| Tareas | Funcional: lista, ficha en panel lateral, responsables múltiples, progreso, «mi parte» y asociaciones (falta configurar tipos personalizados desde la interfaz) | `task_types`, `tasks`, `task_assignees`, `task_contacts`, `task_companies`, `task_deals` |
| Catálogo de productos | Funcional: Configuración → Productos (administradores); se elige en facturas y cotizaciones | `products` |
| Facturas | Funcional: registro (sin emisión fiscal), estados, relación con clientes y negocios, informe de ventas por asesor | `invoices`, `invoice_items` |
| Webhooks y API | Funcional: eventos firmados con reintentos y registro; API REST con llaves por cuenta (ver `docs/webhooks-api.md`) | `webhook_endpoints`, `webhook_deliveries`, `api_keys`, `api_request_log` |
| Cotizaciones | Funcional: líneas como las facturas, número automático, PDF y envío por correo (`quote-document`), aceptar/rechazar, convertir en factura, webhooks y API | `quotes`, `quote_items`, `quote_sends` |
| Comentarios de actividades | Funcional: hilo bajo cada nota, llamada, reunión, correo o WhatsApp | `activity_comments` |
| Equipo y permisos por rol | Funcional: invitaciones, roles y matriz por cuenta, que la RLS hace cumplir en contactos, empresas y negocios | `profiles`, `role_permissions` |

### Identidad visual

**Marca blanca:** la piel (colores, tipografías, logos, íconos, textos) sale de
`brands/<BRAND>/brand.json` y se aplica al compilar (guía: `docs/marca-blanca.md`).
Los componentes usan tokens con nombre por función definidos en el `@theme` de
`src/index.css` (no colores sueltos):

| Token | Uso | Oblicua (por defecto) |
| --- | --- | --- |
| `sidebar-*` | Menú lateral y barras oscuras; `sidebar-active` es la sección actual | `#333333`, activo `#4824e4` |
| `header-*` | Barra superior | blanco, texto `#333333` |
| `surface` / `auth` | Fondo del área de trabajo / de inicio de sesión | `#f4f5f7` |
| `primary-*` | **Botones principales** (Agregar, Guardar, Crear…) | `#4824e4` |
| `navy-*` | Textos | `#333333` y grises |
| `link-*` | Enlaces y focos | `#1e69f8` |
| `accent-*` | Pestaña activa | `#4824e4` |
| `success-*` | Éxito y estados completados | `#12b76a` |
| `danger-*` | Errores y acciones de borrar | `#e5484d` |
| `tan-*` | Avisos | ámbar |

Estilo por defecto inspirado en Oblicua RFID: menú gris oscuro, barra superior
blanca, fondo gris claro con tarjetas blancas y una sola tipografía (Montserrat).
Modo oscuro opcional por usuario (botón sol/luna; ver `docs/marca-blanca.md`).
Sin sombras salvo paneles flotantes. Los logos son `logo-menu.png` (menú) y
`logo-login.png` (pantallas de acceso) de la marca. No hay registro público:
`/register` redirige a `/login`.

### Alta y acceso (`/join`, `/welcome`, `/login`, `/forgot-password`, `/reset-password`)

Solo por invitación (Auth con `enable_signup = false`). `npm run account:create`
invita al fundador de una empresa nueva y el trigger crea usuario, empresa usuaria (nombre + NIT único) y perfil en una
sola transacción (trigger `oblicua_register_account`); el fundador queda como
`superadmin`. Logo JPG/PNG opcional de máx. 200 KB, se sube tras confirmar el
correo. La sesión dura 30 días desde su inicio (límite del cliente). Los miembros
de una empresa existente llegan por la invitación de Configuración → Equipo.
Las cuentas compartidas de Oblicua dentro del CRM de un cliente (soporte@,
proyectos@ e info@oblicua.co) se llaman «Equipo Oblicua», no con el nombre de
una persona (migración `20261202110000`); una cuenta nueva de ese tipo debe
crearse con ese nombre.

### Contactos (`/contacts`, `/contacts/:id`)

- Campos fijos: **correo** (primero), nombre, apellido, **teléfono principal**
  (así se rotula para distinguirlo del campo «Teléfono móvil» de Visa Fácil), **propietario**
  (por defecto quien crea; editable en tabla, vista previa y ficha) y **fecha de
  última actividad** (la calcula la base).
- Al crear un contacto con correo corporativo, la base **crea la empresa del
  dominio si no existe** («oblicua.co» → «Oblicua.co») y **asocia** contacto y
  empresa. Los correos gratuitos (Gmail, Hotmail, Outlook, Yahoo, iCloud, ISP
  de hogar…) no generan empresa (`oblicua_private.is_free_email_domain`).
- **Un solo documento de identidad** (Visa Fácil): la importación había dejado
  «Documento de identidad» (cédulas, solo dígitos) y «Número de documento»
  (`numero_de_cedula`: pasaportes, NIT con guion). La migración
  `20261202100000` unió ambos en «Documento de identidad», que ahora es de
  texto; si un contacto tenía los dos distintos quedan como «A / B». El campo
  viejo y sus valores quedaron archivados.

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
- Aceptar una cotización mueve su negocio a la etapa «ganado» de su pipeline (si
  estaba abierto) y deja una nota en su cronología.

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
el otro) con autor, día y hora, que actualiza la fecha de última actividad de
ambos. Los adjuntos subidos directamente también quedan como actividad
`attachment`. Quitar una asociación no borra esa actividad: queda como
historial. Estas dos actividades de sistema no se muestran en la cronología:
las asociaciones y los adjuntos están en la columna derecha de la ficha.

### Archivos adjuntos

La caja **Archivos adjuntos** de cada ficha (contacto, empresa, negocio) abre
con «+ Agregar» un panel derecho para **arrastrar y soltar** o **buscar en la
computadora** (varios a la vez). Permitidos por ahora: imágenes (JPG, PNG, GIF,
WebP), PDF, Word, Excel, PowerPoint y ZIP, **máximo 20 MB por archivo**. El
panel valida cada archivo antes de subirlo y muestra su estado (subiendo,
adjuntado o el motivo del rechazo).

Los campos de tipo **Archivos adjuntos** también suben aquí: cada archivo es un
adjunto normal del registro con `attachments.custom_field_id`, así que se ve en
su campo y en esta caja, y quitarlo en cualquiera de los dos lados lo quita de
ambos. Un adjunto viene de una nota o de un campo, nunca de los dos.

Los archivos van al bucket **privado** `record-attachments`, en la carpeta
`<organization_id>/<objeto>/<registro>/`; se abren o descargan con URLs
firmadas de un minuto. Quitar un adjunto (solo quien lo subió o el
superadministrador) es un borrado lógico de la fila `attachments`; el objeto en
Storage se conserva. Las reglas de tipo y tamaño están en el bucket, en la
tabla y en `lib/attachments.ts` (deben coincidir).

**Adjuntos en notas:** la ventana de nota acepta archivos con el botón 📎 de la
barra de formato o arrastrándolos sobre la ventana (mismas reglas). Además
acepta **audios** (MP3, M4A, WAV, OGG, OPUS, WEBM, AAC) de **máximo 25 MB y 30
minutos**, para conservar grabaciones de conversaciones con el cliente: solo en
notas, nunca en la caja de adjuntos ni en campos de archivos. La duración la lee
el navegador antes de aceptar el archivo (si no puede leerla, lo rechaza); el
tipo y el tamaño también los valida la base. Se suben al
crear la nota y quedan con `attachments.activity_id` apuntando a la nota **y**
asociados al mismo registro, así que se abren desde la nota o desde la caja de
adjuntos, donde se marcan «desde una nota». Un trigger exige que el adjunto y la
nota pertenezcan al mismo registro. Un pantallazo pegado en el editor
(Impr Pant, recortes) se adjunta igual y se ve como miniatura mientras se
escribe. En la cronología, **las imágenes de una nota se muestran dentro de
ella** (URLs firmadas de una hora, `attachmentUrls`) y se amplían con un clic;
los demás archivos van como chips.

**Abrir sin descargar** (`hooks/useAttachmentOpener.tsx` y
`components/record/AttachmentViewer.tsx`): las imágenes y los **Word `.docx`**
se ven en un visor dentro del CRM; el `.docx` lo dibuja `docx-preview` en el
navegador (la librería se carga solo la primera vez y el archivo no sale a
terceros). Los PDF se abren en una pestaña nueva. Los `.doc` antiguos, Excel,
PowerPoint y ZIP se descargan como antes. «Descargar» siempre es una acción
aparte (↓ en la caja de adjuntos o el botón del visor).

### Actividades (cronología)

Todas las actividades tienen autor (`created_by`), pertenecen a **un** registro
(contacto, empresa o negocio: el «Para»), son plegables, se buscan en la
cronología y solo su autor las elimina (borrado lógico). Su **texto** lo edita
su autor o un administrador de la cuenta (`superadmin`/`admin`): «Acciones ▾ →
Editar» en la cronología abre el editor en línea (con menciones; Ctrl + Enter
guarda, Esc cancela). Se crean desde las
acciones rápidas con la misma ventana flotante (`NoteComposer`), con texto
enriquecido saneado (negrita, cursiva, subrayado, enlaces http/https/mailto) y
adjuntos. El texto se ajusta al ancho del editor y de la nota (la ventana
reinicia el `white-space: nowrap` que hereda de la barra de la cronología). La cronología carga de a 20 con «Ver más» e intercala por fecha de
creación las tareas asociadas al registro.

La columna central de la ficha tiene cuatro pestañas (`components/record/RecordTabs.tsx`)
y siempre abre en la primera: **Actividad** (la cronología), **Información**
(«Información clave» a dos columnas, solo lectura), **Ingresos** (montos de negocios creados y ganados, facturas y
cotizaciones del registro) y **Avanzado** (pendiente). Al registrar una nota,
llamada, reunión, WhatsApp o tarea desde otra pestaña, la ficha pasa a
**Actividad**. En **Ingresos**, «creados» suma los negocios asociados (en un
negocio, él mismo) y «cerrados» solo los de una etapa `won`; cada usuario ve el
consolidado según sus permisos. Las facturas son las ligadas directamente al
registro, igual que las cotizaciones.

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
- Correo y enviar correo siguen en la interfaz como «próximamente».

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

### Menciones y notificaciones (campana del encabezado)

- En notas, llamadas, reuniones y WhatsApp, «@» seguido de letras abre la
  lista del equipo (`components/MentionPicker.tsx`); la mención se guarda como
  `<span data-mention="<id>">@Nombre</span>`. Cada quien puede **mencionarse a
  sí mismo** (aparece al final, con «(tú)»), útil como recordatorio personal.
- Al guardar o editar la actividad, el trigger `activities_notify_mentions` crea
  una fila en `notifications` por persona mencionada (al editar, solo por las
  nuevas; el autor de la notificación es quien edita). Solo dentro del CRM.
- La campana (`components/NotificationBell.tsx`) revisa las no leídas cada
  minuto y al volver a la pestaña. Muestra «X te mencionó…», «Te mencionaste…»
  y los **recordatorios de citas** (ver avisos de tareas). Abrir una la marca
  como leída y lleva a la ficha, o a la tarea en los recordatorios.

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
- El transporte SMTP vive en `supabase/functions/_shared/mailer.ts`
  (`sendTemplatedEmail`) y lo comparten `send-email` y `task-notifications`.

### Avisos de tareas por correo (`task-notifications`)

- **Asignación:** al insertar en `task_assignees` a alguien distinto de quien
  asigna (`created_by`), se le avisa por correo. Asignarse a uno mismo no envía
  nada.
- **Vencimiento (desactivado desde `20261205090000`):** en operaciones grandes
  generaba demasiados correos, así que el trabajo `task-notifications` ya no
  corre `oblicua_private.enqueue_task_due_reminders` y no se envía «Tarea por
  vencer». La función se conserva: avisaba a cada responsable que **no había
  completado su parte** cuando la tarea por hacer vencía dentro de **1 hora**.
  Para reactivarla, volver a incluirla en el `cron.schedule` del trabajo.
- **Recordatorio de citas un día antes** (`20261202120000`): el mismo trabajo
  de cada 5 minutos corre `oblicua_private.enqueue_appointment_reminders`. Es
  cita toda tarea de tipo **Reunión** (`system_key = 'meeting'`) o de un tipo
  cuyo nombre contenga «cita». Cuando la cita entra en las próximas 24 horas,
  cada responsable que no completó su parte recibe un aviso en la **campana**
  (`notifications.kind = 'task_reminder'`, con la tarea y su primer contacto) y
  un **correo** (`task_notifications.kind = 'day_before'`, «Recordatorio: cita
  mañana · …»). El vencimiento sigue siendo la fecha real de la cita. No se
  avisa si la tarea se creó con menos de un día de anticipación ni si falta
  menos de 1 hora (para eso está el aviso de vencimiento). Reprogramar genera
  un recordatorio nuevo; la misma fecha nunca se recuerda dos veces.
- **Bandeja de salida** `task_notifications`: los triggers y el cron solo
  encolan (con `dedupe_key` único) y piden el envío; la Edge Function reserva
  los avisos con `SKIP LOCKED` (`claim_task_notifications`), comprueba que
  sigan aplicando (tarea activa, sigue siendo responsable, no completó su parte,
  la fecha no cambió ni pasó) y envía con la plantilla base. Los fallidos se
  reintentan en las pasadas siguientes con espera creciente (máx. 5 intentos);
  los que ya no aplican quedan `skipped` con el motivo.
- Correo: asunto «Nueva tarea asignada: …», «Tarea por vencer: …» o «Recordatorio: cita mañana · …», tarea, tipo,
  fecha en la zona de la cuenta (`APP_TIME_ZONE`, por defecto
  `America/Bogota`), descripción y botón «Ver tarea» (`/tasks?task=<id>`).
- **Configuración:**
  1. `supabase secrets set TASK_NOTIFICATIONS_SECRET="$(openssl rand -hex 32)" APP_URL=https://<dominio del CRM>`
     (sin `APP_URL` se usa el primer origen de `APP_ORIGINS`; usa el dominio
     https real al publicar). Usa los mismos secretos SMTP de `send-email`.
  2. En el editor SQL:
     `select vault.create_secret('https://<proyecto>.supabase.co/functions/v1/task-notifications', 'task_notifications_url');`
     `select vault.create_secret('<TASK_NOTIFICATIONS_SECRET>', 'task_notifications_secret');`
  3. `supabase functions deploy task-notifications --no-verify-jwt --use-api`
     (y volver a desplegar `send-email` y `google-calendar-sync`, que ahora
     importan `_shared/mailer.ts` y `_shared/webhook.ts`).
- **Aún no:** que cada usuario elija qué avisos recibe, y la anticipación por
  cuenta (hoy 1 hora para todas).

### Automatización de negocios de Visa Fácil (`visafacil-deal-automation`)

Reemplaza el escenario de Make que usaba la API de HubSpot; ahora todo ocurre
en Supabase.

- **Disparo:** el trigger por sentencia `deals_stage_automation` (después de
  `UPDATE` en `deals`) encola una fila en `deal_automation_runs` por cada negocio
  cuya `stage_id` cambió, solo en cuentas con la automatización activa, y envía
  una sola petición con pg_net (`x-automation-secret`) con las ejecuciones de la
  sentencia (`run_id`, `record`, `old_record`). Crear un negocio no dispara nada.
- **Activación y nombres por cuenta** (`organization_automations`, clave
  `visafacil_deal_automation`): `enabled` y `config` con `reopen_stage`,
  `cancelled_stage`, `contact_reason_field`, `contact_date_field` (`field_key`
  de campos de contacto), `premium_field` (`field_key` de un campo de negocio, o
  `null`), `follow_up_days` (por defecto 3) y `pipeline_id` opcional. Las
  etapas se comparan sin tildes, mayúsculas ni espacios de más.
- **La función:** si la automatización está desactivada o la etapa nueva es la
  de reapertura, termina (`skipped`). Si no:
  - **Rama A** (cualquier otra etapa): en cada contacto asociado guarda el motivo
    (nombre de la etapa; en un campo de lista, la opción con ese nombre) y la
    fecha de la próxima llamada (hoy + N días en `APP_TIME_ZONE`; `AAAA-MM-DD`
    en campos fecha, `AAAA-MM-DD HH:MM` en campos de texto). Crea una tarea
    «Llamada» para el responsable del negocio con vencimiento en N días,
    asociada al negocio y sus contactos.
  - **Rama B** (etapa de cancelación): crea «<nombre> - reapertura», o
    «- garantía» si `premium_field` tiene un valor distinto de vacío, `false`,
    `no` o `0`, en la etapa de reapertura (del mismo pipeline o la única de la
    cuenta), con el mismo responsable y los mismos contactos, y la tarea del
    asesor en ese negocio.
- **Una sola vez y sin quedar a medias:** cada ejecución se reserva con
  `SKIP LOCKED` (`claim_deal_automation_runs`) y todas sus escrituras van en una
  transacción (`apply_deal_automation`) que la marca `done`. La tarea se crea
  antes que su responsable, en una sola sentencia, igual que la interfaz: se
  envía una sola vez a Google Calendar, y el responsable recibe el aviso de
  asignación si no fue quien movió el negocio. Las fallidas se reintentan con
  espera creciente (máx. 5); `pg_cron` (`visafacil-deal-automation`, cada 5
  minutos) pide procesar lo pendiente. El motivo queda en `last_error`.
- **Autor** (`created_by`): quien movió el negocio; si fue la API o un script,
  el responsable del negocio.
- **Configuración:**
  1. `supabase secrets set VISAFACIL_AUTOMATION_SECRET="$(openssl rand -hex 32)"`
  2. En el editor SQL:
     `select vault.create_secret('https://<proyecto>.supabase.co/functions/v1/visafacil-deal-automation', 'visafacil_deal_automation_url');`
     `select vault.create_secret('<VISAFACIL_AUTOMATION_SECRET>', 'visafacil_deal_automation_secret');`
  3. `supabase functions deploy visafacil-deal-automation --no-verify-jwt --use-api`
  4. Insertar la fila de `organization_automations` de la cuenta con
     `enabled = true` después de comprobar que existen las etapas y los campos.
- Durante una carga masiva (p. ej. reimportar desde HubSpot) conviene
  desactivarla: cada cambio de etapa crea tareas.
- **Aún no:** pantalla en Configuración para activarla y editar la
  configuración.

### Informes (`/reports`) y motor de ventas y comisiones (`get_sales_reports`, `get_invoice_reports`)

- **Panel de informes** (`src/pages/reports/Reports.tsx`, menú «Informes»,
  cargado bajo demanda porque trae `recharts`):
  - Una barra de filtros controla todo el panel: desde / hasta (por defecto
    el mes en curso) y asesor (todos o uno; incluye a los desactivados con
    datos en el periodo).
  - **Métricas clave:** Ventas totales (valor de los negocios creados en el
    periodo que están en una etapa ganada), Total facturado y Total pagado
    (facturas emitidas y pagadas por fecha de emisión).
  - **Rendimiento de negocios:** tasa de conversión (ganados sobre ganados +
    perdidos), barra de ganados / en proceso / perdidos y negocios por etapa en
    el orden del pipeline.
  - **Ventas por producto o servicio:** subtotal de las líneas de factura
    (`get_sales_by_product`), los 8 mayores y el resto en «Otros».
  - **Ventas por asesor:** tabla compacta (Asesor, Cantidad de facturas,
    Subtotal, Total, Pagado y Totales); clic en un asesor filtra el panel.
  - Cada gráfica tiene vista de tabla, información emergente y etiquetas
    visibles. Colores validados para daltonismo en
    `components/reports/chartTheme.ts` (el verde y el rojo de estado no se
    distinguen con deuteranopía).
  - Componentes en `src/components/reports/`; datos en `hooks/useSalesReports.ts`
    (`useDealReport`, `useInvoiceReport`, `useProductSales`).
  - **Límites:** el resultado de un negocio es el de su etapa actual (no hay
    fecha de cierre ganado); aún sin porcentaje de comisión.
  - **Exportar** (ícono de descarga, con los filtros actuales):
    - «Exportar informe» (encabezado): hojas Resumen, Negocios por etapa,
      Productos, Ventas por asesor, Facturas y Negocios (con una columna por
      campo personalizado).
    - «Exportar» en Ventas por asesor: el resumen por asesor y el detalle de
      facturas.
    - Lo ven el superadministrador y los roles con «Exportar» activo en
      Configuración → Permisos; `export-reports` lo vuelve a comprobar.
    - **Hasta 5.000 filas:** el `.xlsx` se arma en el navegador con los datos
      ya cargados.
    - **Más de 5.000 filas:** la Edge Function `export-reports` registra la
      exportación en `report_exports` (máximo 5 por usuario por hora) y
      responde de inmediato. En segundo plano consulta las RPC con la sesión
      del usuario, guarda el `.xlsx` en el bucket privado `report-exports`
      (`<cuenta>/<usuario>/<id>.xlsx`) y envía por SMTP un enlace firmado
      que vence en 24 horas. Si falla, también avisa por correo. Cada
      exportación nueva borra las del usuario con más de 24 horas.
    - El contenido es el mismo en los dos caminos
      (`supabase/functions/_shared/reportExport.ts`). El `.xlsx` lo escribe
      `_shared/xlsx.ts` (sin dependencias, comprimido con `fflate`), y los
      tipos y resúmenes viven en `_shared/salesReport.ts`, que importan el
      navegador y la función.
    - Despliegue: `supabase functions deploy export-reports --use-api`. Usa
      los secretos SMTP de `send-email` y `APP_URL` o `APP_ORIGINS`.
- **Aislamiento solo por cuenta:** cualquier miembro ve todos los asesores de
  su cuenta (también los desactivados). Las funciones son `security definer` y
  filtran por `p_organization_id`. Con sesión, pedir otra cuenta da error
  `42501`. `service_role` puede consultar cualquier cuenta indicándola. Los
  permisos por rol se aplicarán desde la configuración del CRM.
- **Rango:** días `p_start_date`–`p_end_date` (ambos inclusive). Las fechas
  con hora se pasan a días en `p_time_zone`; el cliente envía la zona del
  navegador.
- **`get_sales_reports`:** negocios con pipeline, etapa y su resultado,
  asesor, `closed_on`, `invoiced_total`, `paid_total` y `custom_properties`.
  - `p_date_field`: `created` (creación) o `closed` (cierre = emisión de la
    primera factura emitida o pagada del negocio).
- **`get_invoice_reports`** (base de las comisiones): facturas con asesor,
  cliente, negocio y pipeline de origen, subtotal, descuento, IVA, total,
  `paid_total` (el total si está pagada; no hay pagos parciales) y
  `deal_custom_properties`.
  - `p_date_field`: `paid` (por defecto), `issue` o `created`.
  - `p_statuses`: por defecto `issued` y `paid`.
- **`custom_properties`:** objeto `{field_key: valor}` armado con
  `jsonb_object_agg` (en `oblicua_private.deal_custom_properties`). Números como
  `number`, casillas como `boolean` y el resto como texto («Solo dígitos»
  conserva los ceros). Sin vacíos ni valores o campos archivados.
- Ningún campo ni pipeline de una cuenta se nombra en la base: cada cuenta
  filtra, suma y agrupa por sus propios `field_key` y pipelines en el cliente.
- Paginado de a 1000 (el `max_rows` de la API) con `total_rows` en cada fila.
- **Cliente:** `src/lib/salesReportRepository.ts`. `fetchSalesReport` y
  `fetchInvoiceReport` piden todas las páginas. Ayudas: `matchesProperties`,
  `sumProperty`, `summarizeByOwner` y `summarizeInvoicesByOwner` (subtotal y
  total pagados por asesor). Las tasas de comisión deben venir de la
  configuración de cada cuenta.

### Caja por sede (`/reports/caja`) y egresos (`/egresos`)
Recupera el informe consolidado que Visa Fácil tenía en Gema: lo que se facturó, lo
que entró por pagos de clientes y lo que salió de caja en un periodo, por sede.
- **Egresos (`cash_outflows`):** salidas de caja de una sede: fecha (no futura),
  concepto, valor (> 0), método de pago opcional y notas. No se borran; se anulan
  con motivo (`void_cash_outflow`) y dejan de contar. Los registra, edita y anula
  quien tiene el permiso «Gestionar facturas» (administradores y gerentes por
  defecto); toda la cuenta los consulta. Pantalla `src/pages/cash/CashOutflows.tsx`
  (menú «Egresos»).
- **Informe:** `get_location_cash_movements(org, desde, hasta, sede?)` devuelve
  filas uniformes `sale` (facturas emitidas o pagadas por fecha de emisión),
  `income` (pagadas por `paid_on`, con el método `paid_method_id`) y `outflow`
  (egresos no anulados). La sede de una factura es `location_id`; sin él, su
  `point_of_sale` escrito o «Sin sede». Como los demás informes, lo ve toda la
  cuenta (`require_report_access`); exportar requiere `can_export`.
- **Pantalla** `src/pages/reports/CashReport.tsx` (enlace desde Informes): totales
  (neto ventas, ingresos, egresos, en caja), resumen por sede, documentos de
  facturación, egresos, ingresos, entradas y salidas por medio de pago y totales
  finales (incluye «ingresos menos facturado»). Exporta a Excel
  (`src/lib/cashReportExport.ts`) e imprime (el menú y la barra se ocultan al imprimir).
  Cálculos en `src/lib/cashReportSummary.ts` (pruebas en `tests/cash-report.test.ts`).
- **Límites:** no hay abonos (un pago cubre la factura completa), ni retenciones
  (retefuente, ReteIVA, ReteICA), ni saldo inicial o arqueo de caja; el ingreso se
  asigna a la sede de la factura, no a donde se recibió el dinero.

### Tareas (`/tasks`, `/tasks?task=:id`)

**Interfaz**

- **Lista** paginada de a 50 **en la base** (`listTaskIds` con `range` y
  conteo de PostgREST, no `list_records`): «Mis tareas» / «Todas» (se recuerda
  en el navegador), búsqueda por título, filtros de estado (por defecto «Por
  hacer»), tipo, responsable y vencimiento (vencidas, hoy, próximas, sin
  fecha), y orden por título, vencimiento, progreso o creación. Cada fila
  muestra la casilla «mi parte», tipo, vencimiento (vencida en rojo),
  responsables (✓ quien ya completó), barra de progreso y el primer registro
  asociado.
- **Ficha** en panel lateral (`TaskDrawer`), también por enlace
  `?task=<id>`: progreso con «x de y partes», casilla para marcar o desmarcar
  **solo la parte del usuario en sesión** (sin responsables: terminar o
  reabrir la tarea), responsables y su estado, detalles, asociaciones con las
  cajas comunes (`RecordAssociations` con `sourceType="task"`), «Editar» y
  «Eliminar» (borrado lógico, con confirmación).
- **Formulario** (`TaskFormDrawer`) para crear y editar: título, tipo (los de
  la cuenta), fecha y hora de vencimiento, varios responsables con
  `UserPicker` (por defecto quien crea) y descripción. Se abre desde la lista,
  el «+» del encabezado, la acción rápida «Tarea» (fichas, vistas previas y
  tarjetas del tablero) y la caja «Tareas» de las fichas; desde un registro, la
  tarea queda asociada a él.
- Fichas de contacto, empresa y negocio: caja **«Tareas»** con las asociadas
  (pendientes primero), «+ Agregar» y quitar la asociación.
- Inicio: «Tareas vencidas» y «Tareas próximas» se consultan en la base.
- Estado en `CrmContext`: tipos de tarea (con la configuración), caché de
  tareas por id (`taskOf`, `fetchTasks`, `requestTasks`) y `taskListVersion`.
  Las mutaciones son **optimistas**: «mi parte», estado, campos y responsables
  se ven al instante con el progreso calculado en el cliente
  (`deriveTaskProgress`, réplica de `oblicua_private.sync_task_progress`),
  luego se lee lo que calculó la base y, si la base rechaza el cambio, se
  revierten.
- La búsqueda por título distingue tildes (usa `ilike`, no `fold`).

**Base de datos** (`20261103090000_task_module.sql`)

- **Estados fijos** para todas las cuentas: `todo` («Por hacer») y `done`
  («Terminada»).
- **Tipos configurables por cuenta** (`task_types`). Cada cuenta nueva recibe
  tres tipos base, marcados con `system_key`: Llamada (`call`), Correo
  (`email`) y Reunión (`meeting`); la migración los creó también en las cuentas
  existentes. Los tipos base no se renombran ni se archivan. El
  superadministrador agrega tipos personalizados como filas (nunca columnas) y
  los archiva; un tipo con tareas activas no se archiva.
- **Responsables múltiples** (`task_assignees`, N:M): usuarios activos de la
  cuenta, sin repetir. Cualquier miembro asigna o quita (borrado lógico);
  **solo el propio responsable marca su parte** (`is_completed`) y la base pone
  `completed_at`.
- **Progreso** (`tasks.progress`, `numeric(5,2)`, lo calcula la base; el
  cliente no lo escribe):
  - Con responsables: `round(completadas × 100 / responsables activos, 2)`.
    Cada responsable aporta la misma fracción (1 de 3 = 33.33; 2 de 3 = 66.67).
    La tarea pasa a «Terminada» sola cuando todos completan y se reabre si
    alguien desmarca; cambiar el estado a mano se rechaza.
  - Agregar o quitar un responsable recalcula el porcentaje (quitar al único
    pendiente de 3 deja 2 de 2 = 100 % y la tarea terminada).
  - Sin responsables: el estado es manual y el progreso es 0 o 100.
  - Triggers: `tasks_sync_progress` (BEFORE en `tasks`, hace el cálculo) y
    `task_assignees_refresh_progress` (AFTER en `task_assignees`, provoca el
    recálculo).
- **Asociaciones** (N:M, una fila por par, como las de negocios):
  `task_contacts`, `task_companies` y `task_deals`. Solo se asocian tareas y
  registros activos de la misma cuenta (FK compuesta + trigger); quitar la
  asociación es borrado lógico y luego se puede volver a asociar. No generan
  actividad en la cronología. Para la interfaz se registran en `PAIRS` de
  `lib/associationRepository.ts` con tipo `task`.
- Cualquier miembro crea, edita y archiva tareas; quien archiva sigue viendo la
  tarea archivada. Una tarea archivada no recibe responsables ni asociaciones.

### Google Calendar (Configuración → Integraciones)

Cada usuario **conecta su propia cuenta** de Google y las tareas con fecha de
vencimiento se agendan en el calendario de cada responsable conectado.

- **Permiso único:** `https://www.googleapis.com/auth/calendar.events` (ver y
  editar eventos). No se pide perfil, correo ni lista de calendarios; el nombre
  de la cuenta se toma del calendario principal con ese mismo permiso.
- **Flujo OAuth 2.0 con PKCE (S256) y `state` de un solo uso:**
  1. «Conectar con Google Calendar» llama a la Edge Function
     `google-calendar-auth` (`action: 'start'`, con sesión). La función guarda
     el **hash** del `state`, el verificador PKCE cifrado y el origen del CRM
     (validado contra `APP_ORIGINS`), y devuelve la URL de Google
     (`access_type=offline`, `prompt=consent`).
  2. Google redirige a `google-calendar-callback` (pública,
     `verify_jwt = false`), que consume el `state` de forma atómica (10
     minutos), comprueba que el usuario y la empresa siguen activos, cambia el
     código por los tokens, exige el permiso de eventos (si el usuario lo
     desmarcó, revoca y avisa), **cifra** los tokens y los guarda.
  3. El navegador vuelve a `/settings/integrations?google=<resultado>`
     (`connected`, `denied`, `missing_scope`, `invalid_state`, `error`); la
     página muestra el aviso y limpia la URL. La respuesta lleva
     `Referrer-Policy: no-referrer` para que el código no se filtre.
- **Desconectar** (`action: 'disconnect'`): revoca el token en Google y borra
  los tokens; la fila queda archivada como historial.
- **Tokens cifrados en la aplicación** (AES-256-GCM en las funciones, módulo
  `supabase/functions/_shared/googleOAuth.ts`), con un dato adicional que ata
  cada texto cifrado a su usuario y tipo de token. La clave vive solo en los
  secretos de las funciones: una copia de la base no basta para usarlos. Se
  descartó pgsodium (Supabase lo está retirando) y Vault (cualquier acceso SQL
  privilegiado lee el valor descifrado).
- **El navegador nunca ve tokens:** las tablas no tienen permisos para `anon` ni
  `authenticated`; el estado se lee con `public.google_calendar_status()`
  (conectado, cuenta, permisos y fecha, solo del usuario en sesión). Cliente:
  `src/lib/googleCalendar.ts`.
- **Configuración inicial:**
  1. Google Cloud Console: habilitar *Google Calendar API*; pantalla de
     consentimiento con el permiso `calendar.events`; credencial *ID de cliente
     OAuth* de tipo **Aplicación web** con el URI de redireccionamiento
     `https://<proyecto>.supabase.co/functions/v1/google-calendar-callback`.
  2. Secretos: `supabase secrets set GOOGLE_CLIENT_ID=… GOOGLE_CLIENT_SECRET=…
     GOOGLE_TOKEN_ENCRYPTION_KEY="$(openssl rand -base64 32)"
     APP_ORIGINS=http://localhost:5173,http://127.0.0.1:5173`. Al publicar,
     agregar el dominio real a `APP_ORIGINS`. **Si se pierde o cambia la clave
     de cifrado, los usuarios deben volver a conectar.**
  3. Desplegar: `supabase functions deploy google-calendar-auth --use-api` y
     `supabase functions deploy google-calendar-callback --no-verify-jwt --use-api`.
- **Token vigente para otras funciones:** `getValidAccessToken(userId)` (en
  `_shared/googleOAuth.ts`) descifra el token y lo renueva con el de refresco
  si vence en menos de un minuto. Si Google revocó el acceso, archiva la
  conexión y lanza `GoogleCalendarNotConnectedError`. Quien la llame debe haber
  verificado antes que el `userId` es legítimo.

#### Sincronización de tareas (`google-calendar-sync`)

- **Disparo desde la base** con `pg_net` (asíncrono: sale tras el commit y
  nunca bloquea el guardado):
  - `INSERT` en `tasks` y `UPDATE` solo cuando cambian `title`, `description` o
    `due_at` (el recálculo del progreso no dispara nada), y solo si la tarea ya
    tiene responsables.
  - `INSERT` en `task_assignees`, por sentencia: los responsables se guardan
    después de la tarea, así que asignar reenvía la tarea (una petición por
    tarea aunque se asignen varios).
  - Payload: `{ type, table: 'tasks', record: { id, organization_id, title,
    description, due_at, updated_at, deleted_at } }`.
- **Seguridad:** la función se despliega sin JWT y exige el encabezado
  `x-sync-secret` (= secreto `GOOGLE_CALENDAR_SYNC_SECRET`). La URL y el
  secreto que usa el trigger viven en **Supabase Vault**; sin ellos no se envía
  nada.
- **Lógica:** sin `due_at` (o tarea archivada) responde 200 sin hacer nada. Con
  fecha, crea un evento de una hora (`summary` = título, `description`,
  `start` = `due_at`, `end` = +1 h, enlace a `/tasks?task=<id>`) en el
  calendario principal de cada responsable activo. Los responsables sin Google
  conectado se omiten. El contenido se lee de la tarea en la base al
  sincronizar (no del payload), así que una petición atrasada nunca envía una
  versión vieja.
- **Sin duplicados:**
  - Bloqueo con vencimiento (2 minutos) por tarea y responsable en
    `task_calendar_events` (`claim_task_calendar_event`,
    `release_task_calendar_event`, `abandon_task_calendar_event`, solo
    `service_role`). Si otra ejecución lo tiene, la nueva marca `dirty` y
    termina; la que tiene el bloqueo repite con la tarea actual (hasta 3
    rondas). Varias ediciones seguidas terminan en una sola actualización.
  - En Google, el evento se busca por la propiedad privada `oblicuaTaskId`: se
    conserva uno, se actualiza (`PATCH`) y los demás se borran; si no hay
    ninguno se crea (`POST`). Así también se limpian los duplicados creados
    antes de esta corrección, la próxima vez que la tarea se sincronice.
- **Aún no:** quitar el evento al archivar la tarea, al borrar su fecha o al
  quitar a un responsable; reintentos si Google falla (pg_net no reintenta).
- **Configuración:**
  1. `supabase secrets set GOOGLE_CALENDAR_SYNC_SECRET="$(openssl rand -hex 32)"`
  2. En el editor SQL, con el mismo valor:
     `select vault.create_secret('https://<proyecto>.supabase.co/functions/v1/google-calendar-sync', 'google_calendar_sync_url');`
     `select vault.create_secret('<GOOGLE_CALENDAR_SYNC_SECRET>', 'google_calendar_sync_secret');`
  3. `supabase functions deploy google-calendar-sync --no-verify-jwt --use-api`

### Catálogo de productos (`/settings/products`)

- Filas por cuenta en `products`: nombre (único activo por cuenta, sin distinguir
  mayúsculas), código opcional (único), descripción, unidad, **precio unitario
  antes de IVA** (`numeric(15,2)`, COP) e **IVA sugerido** (%).
- **Activo / inactivo:** un producto inactivo deja de ofrecerse en facturas y
  cotizaciones nuevas, pero sigue en los documentos que ya lo usan. Eliminar es
  borrado lógico (el nombre se puede volver a usar).
- Todos los miembros consultan el catálogo; **solo `superadmin` y `admin`**
  crean, editan y eliminan (RLS con `oblicua_private.is_account_admin()`).
- Se carga con la configuración en `CrmContext` (`products`, `productById`,
  `addProduct`, `editProduct`, `removeProduct`); `lib/productRepository.ts`.
- Al elegir un producto en una línea se **copian** nombre, unidad, precio e IVA:
  cambiar el catálogo no altera documentos registrados.

### Facturas (`/invoices`, `/invoices/new`, `/invoices/:id`, `/invoices/:id/edit`)

El CRM **registra** las facturas emitidas en el sistema de facturación para el
seguimiento de ventas y las comisiones. **No** genera, emite ni valida la
factura electrónica ante la DIAN (pendiente de confirmar en requerimientos).

La lista, el editor y los nombres siguen a HubSpot, de donde vienen los datos
del cliente: vistas «Todos los registros», «Atrasado», «Próximamente» y
«Pagado»; filtros en chips; columnas «Cantidad facturada» y «Saldo a pagar»
(el total mientras está abierta, cero si se pagó o anuló: no hay pagos
parciales); editor con «Facturar a», términos de pago (calculan el
vencimiento), elementos de pedido, «Resumen» y «Comentarios».

- **Campos:** número (único activo por cuenta; al crear se sugiere el siguiente
  con `next_invoice_number`, mismo prefijo que la última, p. ej. CDCVFP-6542),
  fecha de la factura, vencimiento, **asesor** (`owner_id`, base del informe y
  las comisiones; por defecto quien registra), cliente (**empresa y/o
  contacto, al menos uno**), negocio opcional, comentarios (`notes`), líneas y
  los datos de HubSpot tal como se capturaron al facturar: cédula del cliente,
  correo y teléfono del cliente, vendedor (texto, distinto del asesor) y punto
  de venta (sugiere los ya usados, `invoice_points_of_sale`).
- **Líneas** (`invoice_items`): producto del catálogo (opcional), concepto,
  descripción, unidad, cantidad, precio unitario, descuento % e IVA %. Los
  valores de la línea son columnas calculadas y los **totales de la factura**
  (subtotal, descuentos, IVA, total) los calcula la base
  (`sync_invoice_totals`); el cliente no los escribe. `lib/invoiceRepository.ts`
  replica el cálculo para mostrarlo mientras se edita.
- **Estados fijos** (con las etiquetas de HubSpot): `draft` (Borrador) →
  `issued` (Abierto) → `paid` (Pagado, con fecha de pago); Borrador o Abierto →
  `cancelled` (Anulado, definitivo). «Revertir pago» vuelve de Pagado a
  Abierto. Una abierta con vencimiento pasado se muestra **Atrasado** (se
  deriva, no es un estado).
- **Bloqueos:** solo los borradores cambian líneas y se eliminan (borrado
  lógico); tras emitir no cambian número, fecha ni cliente. Asesor, negocio,
  vencimiento, comentarios y los datos de HubSpot se pueden corregir mientras
  no esté anulada.
- **Permisos:** todos los miembros ven las facturas de la cuenta y registran
  nuevas; editan el **asesor**, **quien la registró** y `superadmin`, `admin` o
  `manager` (`oblicua_private.can_edit_invoice`).
- **Guardar** usa `public.save_invoice(p_id, p_invoice, p_items)`: guarda el
  borrador y reemplaza sus líneas en una sola transacción (seguridad del
  invocador, aplica la RLS). Las líneas anteriores quedan archivadas.
- **Informe:** `public.invoice_sales_by_owner(p_from, p_to)` suma por asesor las
  facturas emitidas y pagadas (cantidad, subtotal, IVA, total y pagado) por
  fecha de emisión. La lista lo muestra con el botón «Ventas por asesor», para
  el periodo del filtro «Fecha de la factura», y busca por número o cédula.
- Fichas de contacto, empresa y negocio: caja **«Facturas»** con las 20 más
  recientes y «+ Agregar», que abre el registro ya relacionado
  (`/invoices/new?deal=…`; con un negocio completa contacto y empresa
  asociados).
- **Documento** (`/invoices/:id/document`, botón «Ver documento» de la ficha):
  la factura como la muestra HubSpot (logo, empresa, «Facturar a», número y
  fechas, productos y servicios, totales y comentarios), fuera del menú de la
  app. «Descargar» abre la impresión del navegador (guardar como PDF).
- **Identificación del cliente:** «Facturar a» lleva siempre el nombre del
  contacto y «Cédula: …», luego la empresa y el correo (documento web y PDF).
  La cédula es la de la factura (`client_document`) o, si está vacía, el
  «Documento de identidad» del contacto; si va en «Facturar a», no se repite
  entre los campos del documento. En el editor, «Cédula Cliente» se llena con
  la del contacto de facturación y se reemplaza si cambia el contacto (nunca
  una escrita a mano); si no coincide con la del contacto, un aviso ofrece
  usarla.
- **Ajustes preestablecidos** (Configuración → Objetos → Facturas, solo
  administradores; tabla `invoice_presets`): varios por cuenta con nombre
  único y **uno predeterminado** (`set_default_invoice_preset`); el
  predeterminado no se elimina y los demás se archivan. Sin ninguno guardado
  vale el predeterminado de `lib/invoiceSettings.ts` (se guarda al primer
  cambio). Cada ajuste define título del documento, hasta cuatro **campos
  personalizados** del documento (cédula, correo y teléfono, vendedor, punto
  de venta, asesor, negocio) y si cada factura puede cambiarlos
  (`invoices.document_fields`), información de la empresa, **términos de pago
  neto** (los que ofrece el editor) y el predeterminado, comentarios
  predeterminados, ID fiscales y aviso de divisa e impuestos. «Crear ajuste
  preestablecido» copia la vista actual. «Vista previa» muestra el documento
  con datos de ejemplo.
- **Ajuste de cada factura** (`invoices.preset_id`, por `save_invoice`): al
  crearla se elige (por defecto el predeterminado) y trae su término de pago y
  sus comentarios; en la ficha se puede cambiar. Si su ajuste se elimina, la
  factura se muestra con el predeterminado. Un trigger impide asignar uno
  eliminado o de otra cuenta y cambiar los campos si el ajuste no lo permite. No se trasladaron de HubSpot el botón «Pagar ahora»
  ni el periodo de las facturas de suscripción: el CRM no cobra ni tiene
  suscripciones.
- **Sedes** (Configuración → Sedes, solo administradores; `locations`): son
  los puntos de venta. Cada una tiene sus datos de empresa (si los tiene,
  reemplazan los del ajuste en el documento y el PDF), un ajuste
  preestablecido opcional, activa/inactiva y sus usuarios
  (`member_locations`, una sede por usuario: sus facturas nuevas se abren con
  ella y con su ajuste). `invoices.location_id` y `point_of_sale` siempre
  coinciden (trigger `sync_invoice_location`): elegir sede guarda su nombre;
  escribir un punto de venta (API, importaciones) busca la sede por nombre.
  Renombrar una sede no cambia el punto de venta de las facturas ya
  registradas. La migración creó las sedes a partir de los puntos de venta
  existentes.
- **Métodos de pago** (Configuración → Información general; `payment_methods`):
  `invoices.payment_method_id` (acordado al crear; sale en el documento) y
  `paid_method_id` (al registrar el pago; solo con estado Pagado). La migración
  sembró Efectivo, Transferencia bancaria, Tarjeta débito y Tarjeta de
  crédito en las cuentas existentes.
- **PDF y envío** (función `invoice-document`, `_shared/invoicePdf.ts` con
  `pdf-lib`): «Descargar PDF» lo genera en el servidor con el mismo diseño del
  documento. «Enviar factura» (solo abiertas o pagadas, quien puede editarla)
  lo manda adjunto al correo del **contacto de facturación**; queda en
  `invoice_sends` (estado y quién envió) y cuenta en el límite de
  `email_messages`. El envío es manual: crear la factura no la envía.

### Webhooks y API (Configuración → Webhooks y API)

Referencia completa (eventos, payloads, firma, rutas, errores y puesta en
marcha) en **`docs/webhooks-api.md`**. Resumen:

- **Webhooks:** destinos por cuenta (URL https, eventos del catálogo
  `oblicua_private.webhook_event_types()`, activo). Triggers en contactos,
  empresas, negocios, facturas y tareas registran un envío por destino
  suscrito (`webhook_deliveries`); un fallo aquí nunca impide guardar. La
  Edge Function `webhook-dispatch` (pg_net al registrar y pg_cron cada minuto)
  arma el payload en el primer intento, firma con HMAC-SHA256 y la base agenda
  los reintentos (1 min → 6 h, 6 intentos). Registro con código, respuesta,
  error y duración; reintento manual, evento de prueba y rotación del secreto.
- **API:** Edge Function `crm-api` con llaves `ocrm_…` (solo se guarda su
  hash) y permisos por llave. Contactos (consulta y alta/actualización por
  correo con campos personalizados), pipelines, negocios (alta y cambio de
  etapa por id o nombre) y facturas (lectura). Las escrituras son funciones
  `integration_*` de la base, una transacción cada una, a nombre de quien creó
  la llave. Cada petición queda en `api_request_log`.
- Solo `superadmin` y `admin` ven y configuran todo esto. Secretos y hashes no
  tienen permiso de columna para el navegador. Registros: 90 días.

### Campos personalizados (Configuración → Campos)

Por cuenta y por objeto (contacto, empresa, negocio). Tipos: texto, texto
multilínea, número, **solo dígitos** (documentos y códigos; conserva ceros a la
izquierda), fecha, lista desplegable, casilla y **archivos adjuntos**. La base
valida el tipo y las opciones en cada guardado. Solo el superadministrador crea
y archiva campos. Los campos de lista y casilla aparecen como filtros en las
tablas.

**Grupos de campos.** Cada objeto puede tener grupos (`custom_field_groups`):
cada uno es una caja desplegable en la columna izquierda de la ficha, ordenadas
por `position`. Los campos base y los que no tienen grupo van en **«Información
clave»**, nombre reservado que ningún grupo puede usar. Archivar un grupo
devuelve sus campos a «Información clave». Dentro de una caja, los campos se
ordenan por `custom_fields.position` y luego por fecha de creación; los que no
tienen orden definido llevan 1000 y quedan al final.

**Campos de archivos.** No guardan valor (la base lo rechaza) ni pueden ser
obligatorios, porque el registro debe existir para adjuntarle algo. Por eso no
aparecen en formularios de creación, importación, columnas de tabla ni webhooks.

**Visa Fácil.** Sus grupos son datos de la cuenta, no código. En negocios:
«Acerca de este objeto», «Detalles del servicio», «Carpeta digital»,
«Resultados» y «Datos Visa Fácil»; en contactos y empresas, «Datos Visa Fácil».

### Pendiente

- Archivar/restaurar contactos, empresas y negocios desde la interfaz.
- Configuración → Tipos de tarea (crear, renombrar y archivar los
  personalizados; la base ya lo admite para el superadministrador).
- Búsqueda de tareas sin tildes (hoy `ilike` sobre el título).
- Cotizaciones y comentarios persistentes (las cotizaciones deben guardar sus
  líneas con `product_id`, como las facturas).
- Facturas: confirmar en requerimientos los campos y estados de negocio, la
  emisión o validación fiscal y si los asesores de ventas deben ver solo sus
  facturas; exportar el informe por asesor a Excel; informe por producto.
- Ficha: pestaña **Avanzado** (hoy «Próximamente»).
- Configuración → Campos: editar las opciones de una lista y el orden de los campos desde la interfaz.
- Permisos por rol en los módulos que aún no los aplican en RLS.
- Buscador de la cronología del lado del servidor (hoy busca en las actividades
  ya cargadas).
- Correo y enviar correo como actividades reales.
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
    ORGANIZATIONS ||--o{ TASK_TYPES : "configura"
    TASK_TYPES ||--o{ TASKS : "tipo"
    TASKS ||--o{ TASK_ASSIGNEES : "responsables"
    PROFILES ||--o{ TASK_ASSIGNEES : "asignado"
    TASKS ||--o{ TASK_CONTACTS : ""
    TASKS ||--o{ TASK_COMPANIES : ""
    TASKS ||--o{ TASK_DEALS : ""
    CONTACTS ||--o{ TASK_CONTACTS : ""
    COMPANIES ||--o{ TASK_COMPANIES : ""
    DEALS ||--o{ TASK_DEALS : ""
    ORGANIZATIONS ||--o{ PRODUCTS : "catálogo"
    INVOICES ||--o{ INVOICE_ITEMS : "líneas"
    PRODUCTS ||--o{ INVOICE_ITEMS : "producto"
    PROFILES ||--o{ INVOICES : "asesor"
    CONTACTS ||--o{ INVOICES : "cliente"
    COMPANIES ||--o{ INVOICES : "cliente"
    DEALS ||--o{ INVOICES : "negocio"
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
| `custom_fields` | `object_type`, `field_key`, `label`, `field_type`, `options`, `required`, `description`, `group_id`, `position` | `field_key` único activo por cuenta y objeto; solo superadmin crea/archiva |
| `custom_field_groups` | `object_type`, `name`, `position` | Nombre activo único por objeto; «Información clave» reservado; todos leen y solo el superadministrador escribe |
| `*_custom_values` | `<objeto>_id`, `field_id`, `value` (texto) | Trigger valida tipo y opciones del campo |
| `google_calendar_connections` | `user_id`, `google_account`, `scopes`, `access_token_encrypted`, `refresh_token_encrypted`, `access_token_expires_at` | Una activa por usuario; tokens cifrados (formato `v1.<iv>.<cifrado>`, la activa exige ambos y al desconectar se borran); sin permisos para el cliente, solo `service_role` sin DELETE |
| `task_notifications` | `task_id`, `user_id`, `kind` (`assigned`/`due_soon`), `dedupe_key`, `actor_id`, `due_at`, `recipient_email`, `status`, `attempts`, `next_attempt_at`, `last_error`, `sent_at` | Bandeja de avisos por correo; `dedupe_key` único (un aviso nunca se repite); `service_role` solo lee y la procesa con `claim_task_notifications` y `complete_task_notification`; sin permisos para el cliente |
| `notifications` | `user_id`, `actor_id`, `kind` (`mention`/`task_reminder`), `activity_id`, `task_id`, `object_type`, `object_id`, `excerpt`, `read_at` | Campana del CRM; las crea la base (menciones y recordatorios de citas); cada quien ve y marca como leídas solo las suyas |
| `task_calendar_events` | `task_id`, `user_id`, `google_event_id`, `synced_task_updated_at`, `locked_until`, `dirty` | Un evento por tarea y responsable, con bloqueo para una sola sincronización a la vez; solo lo escribe `google-calendar-sync` (`service_role`); sin permisos para el cliente |
| `google_oauth_states` | `state_hash`, `code_verifier_encrypted`, `return_origin`, `expires_at`, `used_at` | Hash SHA-256 del `state`, 10 minutos y un solo uso; máx. 10 por usuario por hora; sin permisos para el cliente |
| `email_messages` | `recipients` (text[]), `subject`, `status`, `error` | Lo escribe la función `send-email` con la sesión de quien envía; máx. 100 por usuario por hora |
| `activities` | `activity_type`, `contact_id` / `company_id` / `deal_id`, `body_html`, `related_type`, `related_id`, `title`, `occurred_at`, `participant_contact_ids` (uuid[]), `call_direction` (`inbound`/`outbound`) | Exactamente un registro destino; `association`/`attachment` las crea la base; reunión exige título y fecha; llamada y WhatsApp exigen un contacto, sentido y fecha; los participantes deben ser contactos activos de la cuenta, sin repetir; el autor o un administrador edita, y la interfaz solo deja archivar al autor |

| `task_types` | `name`, `system_key` (`call`/`email`/`meeting` o nulo), `position` | Tipos base sembrados por cuenta (trigger en `organizations`), no se renombran ni archivan; nombre activo único; solo superadmin crea y archiva; no se archiva un tipo con tareas activas |
| `tasks` | `title`, `description`, `task_type_id`, `status` (`todo`/`done`), `progress` (0–100), `due_at`, `completed_at` | Tipo activo de la cuenta (FK compuesta + trigger); `progress` y `completed_at` los calcula la base; con responsables el estado se deriva de ellos |
| `task_assignees` | `task_id`, `user_id`, `is_completed`, `completed_at` | Usuario activo de la cuenta, par activo único; solo el responsable cambia `is_completed`; recalcula el progreso de la tarea |
| `task_contacts`, `task_companies`, `task_deals` | `task_id` + `contact_id` / `company_id` / `deal_id` | Par activo único; tarea y registro activos de la misma cuenta |
| `products` | `name`, `code`, `description`, `unit`, `unit_price`, `tax_rate`, `is_active` | Nombre y código activos únicos por cuenta; solo `superadmin`/`admin` escriben |
| `invoices` | `number`, `status` (`draft`/`issued`/`paid`/`cancelled`), `issue_date`, `due_date`, `paid_on`, `owner_id`, `contact_id`, `company_id`, `deal_id`, `notes`, `client_document`, `client_contact_info`, `seller_name`, `point_of_sale`, `subtotal`, `discount_total`, `tax_total`, `total` | Número activo único; contacto o empresa obligatorio; se registra como borrador; transiciones y bloqueos por trigger; totales calculados; solo borradores se archivan; editan asesor, creador y `superadmin`/`admin`/`manager` |
| `invoice_items` | `invoice_id`, `product_id`, `position`, `name`, `description`, `unit`, `quantity`, `unit_price`, `discount_pct`, `tax_rate`, `gross_amount`, `net_amount`, `tax_amount` (calculadas) | Solo en borradores; producto activo al insertar; recalcula los totales de la factura |
| `webhook_endpoints` | `name`, `url`, `events` (text[]), `is_active`, `secret` | URL https; eventos del catálogo; el secreto no se lee con SELECT (`webhook_endpoint_secret`, `rotate_webhook_secret`); solo administradores |
| `webhook_deliveries` | `endpoint_id`, `event_id`, `event`, `object_type`, `object_id`, `previous`, `payload`, `status` (`pending`/`success`/`failed`), `attempts`, `next_attempt_at`, `response_status`, `response_body`, `error`, `duration_ms` | La escriben los triggers y `webhook-dispatch` (`claim_webhook_deliveries`, `complete_webhook_delivery`); el cliente solo lee (administradores) |
| `api_keys` | `name`, `prefix`, `key_hash`, `scopes`, `last_used_at` | Se crea con `create_api_key` (devuelve la llave una vez); revocar = borrado lógico |
| `api_request_log` | `api_key_id`, `method`, `path`, `status`, `error`, `duration_ms` | Lo escribe `crm-api`; sin cuerpos |

Funciones en `oblicua_private` (no expuestas por la API): `current_organization_id`,
`is_superadmin`, `is_free_email_domain`, `company_domain_from_email`, validadores
de valores, propietario, dominio y etapa, `refresh_last_activity` (mantiene
`last_activity_at`, incluidas las actividades donde el contacto participa),
`validate_participants`, `protect_pipeline_in_use`, `fold` (texto sin tildes),
`record_list_source` y, para tareas, `seed_task_types`, `protect_task_type`,
`validate_task_type`, `validate_task_assignee`, `sync_task_progress`,
`refresh_task_progress` y `validate_task_link`; para catálogo y facturas,
`is_account_admin`, `has_role`, `validate_invoice`, `validate_invoice_item`,
`sync_invoice_totals` y `can_edit_invoice`. Expuestas (seguridad del invocador, la RLS aplica):
`public.organization_members()` (miembros activos de la propia cuenta con su
correo), `public.list_records(...)` (página de ids ordenada + total, con
búsqueda, propietario, fechas, pipeline, etapa y filtros de campos Y/O),
`public.deal_stage_summary(...)` (cantidad y valor por etapa con los mismos
filtros), `public.save_invoice(...)` y `public.invoice_sales_by_owner(...)`.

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
26. `20261103090000_task_module.sql` — tareas: tipos configurables con tipos base por cuenta, responsables múltiples, progreso calculado y asociaciones con contactos, empresas y negocios.
27. `20261104090000_google_calendar_connections.sql` — conexiones de Google Calendar por usuario (tokens cifrados, sin acceso del cliente), estados OAuth de un solo uso con límite de 10 por hora y `google_calendar_status()`.
28. `20261105090000_google_calendar_sync.sql` — `pg_net`, `task_calendar_events` y triggers de `tasks` y `task_assignees` que envían la tarea a `google-calendar-sync`.
29. `20261106090000_google_calendar_sync_concurrency.sql` — bloqueo por tarea y responsable para google-calendar-sync y envío desde `tasks` solo con responsables.
30. `20261106095000_product_catalog.sql` — catálogo de productos por cuenta, administrado por `superadmin`/`admin`.
31. `20261106100000_invoice_module.sql` — facturas y líneas, totales calculados, estados, permisos por asesor, `save_invoice` e informe `invoice_sales_by_owner`.
32. `20261107090000_fix_task_calendar_event_id_check.sql` — corrige el formato de `google_event_id` (el patrón `{1,1024}` superaba el máximo de 255 repeticiones de Postgres y rechazaba todo id de evento).
33. `20261107095000_webhooks_api.sql` — webhooks (destinos, eventos, cola con reintentos, pg_cron) y API (llaves, registro y funciones `integration_*`).
34. `20261108090000_task_notifications.sql` — `pg_cron`, bandeja `task_notifications`, avisos de asignación (trigger) y de vencimiento (cada 5 minutos), y funciones de reserva y cierre para `task-notifications`.
35. `20261108095000_member_invitations.sql` — invitaciones de miembros (`invite_member`), cambio de rol, desactivación y reactivación de miembros.
36. `20261108100000_role_permissions.sql` — permisos por rol configurables por cuenta (`role_permissions`, `save_role_permissions`).
37. `20261109090000_hubspot_archive.sql` — archivo histórico de la migración desde HubSpot (`hubspot_archive.records`, `hubspot_archive.adjustments`, bucket `hubspot-archive`).
38. `20261110090000_visafacil_deal_automation.sql` — automatizaciones por cuenta (`organization_automations`), ejecuciones por cambio de etapa (`deal_automation_runs`), trigger de `deals`, pg_cron y funciones `claim_deal_automation_runs`, `complete_deal_automation_run` y `apply_deal_automation`.
39. `20261111090000_sales_reports.sql` — `get_sales_reports`: negocios de un rango con sus campos personalizados en `custom_properties`, para informes y comisiones.
40. `20261111100000_sales_reports_invoices.sql` — reemplaza `get_sales_reports` (aislamiento solo por cuenta, base de fecha creación/cierre, zona horaria, totales facturados) y agrega `get_invoice_reports` (facturas por emisión, pago o registro) para comisiones.
41. `20261111110000_sales_by_product.sql` — `get_sales_by_product`: líneas de factura agrupadas por producto del catálogo o por nombre.
42. `20261111120000_report_exports.sql` — bucket privado `report-exports` y `report_exports` (exportaciones en segundo plano, límite de 5 por hora).
43. `20261112090000_invoice_hubspot_fields.sql` — campos de factura como en HubSpot (cédula, correo y teléfono, vendedor, punto de venta) llenados desde `hubspot_archive.records`, `save_invoice` con esos campos, `next_invoice_number` e `invoice_points_of_sale`.
- `20261114090000_invoice_presets.sql` — `invoice_presets` (ajustes preestablecidos de facturas, varios por cuenta y uno predeterminado; los cambian los administradores), `set_default_invoice_preset`, `invoices.preset_id` e `invoices.document_fields`, y `save_invoice` con el ajuste.
- `20261115090000_locations_payment_methods.sql` — sedes (`locations`, `member_locations`), métodos de pago, `invoices.location_id`, `payment_method_id`, `paid_method_id`, `invoice_sends`, `sync_invoice_location` y `save_invoice` con sede y método. Siembra sedes desde los puntos de venta y métodos de partida.
- `20261115100000_enforce_record_permissions.sql` — hace cumplir en RLS los permisos de ver, crear, editar y eliminar contactos, empresas y negocios (`oblicua_private.record_permission`), también en sus valores, cronología, adjuntos y archivos; `superadmin` y `admin` tienen todo. Quien solo ve lo suyo no puede ceder un registro.
- `20261116090000_user_view_filters.sql` — `user_view_filters`: filtros adicionales por usuario y por vista (pestaña «Todos»/«Mis») de contactos, empresas y negocios; propietario y fecha de creación son fijos.
- `20261117090000_search_custom_fields.sql` — los buscadores de lista también buscan en campos abiertos (texto, multilínea, número y solo dígitos, incluidos los personalizados) y en el valor de negocios; índices de trigramas (`pg_trgm`) y `custom_value_matches`. Desde 3 caracteres en campos personalizados.
- `20261118090000_user_table_columns.sql` — `user_table_columns`: columnas adicionales de la tabla por usuario y tipo de registro (botón «+» de las cabeceras).
- `20261118100000_user_table_column_order.sql` — orden de las columnas por usuario y tipo de registro (arrastre desde la cabecera; la primera queda fija).
- `20261119090000_custom_field_groups.sql` — grupos de campos por cuenta y objeto (`custom_field_groups`, `custom_fields.group_id`); cada grupo es una caja de la ficha y los campos sin grupo van en «Información clave». Los grupos de cada cuenta son datos, no código.
- `20261120090000_file_custom_fields.sql` — tipo de campo «Archivos» (`attachments.custom_field_id`: el archivo sigue siendo un adjunto del registro) y `custom_fields.position` para ordenar los campos dentro de su caja.
- `20261121090000_organization_logos_policies.sql` — corrige las políticas del bucket `organization-logos`: comparaban la carpeta con `organizations.name` y ningún logo se podía subir ni leer. Ahora la carpeta debe ser la de la cuenta y suben `superadmin` y `admin`.
- `20261122090000_fix_apply_deal_automation.sql` — corrige `apply_deal_automation`: guardaba el resultado con `apply_deal_automation.result`, que PL/pgSQL no admite para variables del `DECLARE` («missing FROM-clause entry»), así que toda ejecución fallaba y se deshacía. La variable pasa a `v_result`.
- `20261129090000_mentions_notifications.sql` — `notifications` (campana del CRM) y trigger `activities_notify_mentions` para las menciones con @.
- `20261202090000_self_mentions_note_editing.sql` — mencionarse a uno mismo notifica; al editar, el autor de la notificación es quien edita; la política `activities_update` deja editar al autor o a un administrador.
- `20261202100000_unify_contact_document.sql` — une «Número de documento» (`numero_de_cedula`) en «Documento de identidad» (pasa a texto) y archiva el campo viejo; pausa el trigger de webhooks de valores durante el traslado.
- `20261202110000_equipo_oblicua_users.sql` — las cuentas soporte@, proyectos@ e info@oblicua.co se llaman «Equipo Oblicua».
- `20261202120000_appointment_reminders.sql` — recordatorio de citas un día antes: `notifications.task_id` y `kind = 'task_reminder'`, `task_notifications.kind = 'day_before'`, `is_appointment_type`, `enqueue_appointment_reminders` y el paso nuevo en el trabajo `task-notifications`.
- `20261205090000_disable_due_soon_emails.sql` — el trabajo `task-notifications` deja de encolar los correos «Tarea por vencer» (`due_soon`) y descarta los pendientes; siguen el aviso de asignación y el recordatorio de citas.
- `20261207090000_cash_outflows_report.sql` — egresos por sede (`cash_outflows`, `void_cash_outflow`) e informe de caja por sede (`get_location_cash_movements`); índice de facturas pagadas por `paid_on`.

Las cuatro `20261202*` se aplicaron el 2026-11-13 con psql (la CLI no conectaba
con el pooler) y quedaron registradas en `supabase_migrations.schema_migrations`.

Las migraciones 30, 33 y 35 se crearon con las versiones `20261106090000`, `20261107090000`
y `20261108090000`, que chocaban con las de la rama `calendar`. Se renumeraron
conservando el orden de dependencias y se marcaron como aplicadas con
`supabase migration repair`, porque sus objetos ya existían en la base.

`a-dev` renumeró `enforce_record_permissions` a `20261115100000` (allí
`20261115090000` es `locations_payment_methods`). La base tiene el número nuevo y
esta rama el anterior, así que `db push` se detiene aquí con «Remote migration
versions not found» hasta unir ese archivo. **No** usar el `migration repair
--status reverted` que sugiere el mensaje: marcaría como revertida una migración
aplicada. Mientras tanto, empujar desde una copia temporal de `supabase/` que
incluya el archivo de `a-dev` (`supabase db push --linked --workdir <copia>`).

Para aplicar: `supabase db push --linked`. Una migración aplicada no se edita:
los cambios van en una migración nueva.

## Pruebas y verificación

```sh
npm run build
npm run lint
npm run test:integrations
for t in account_registration contact_module contact_owner activities company_module \
         contact_company_association last_activity deal_module associations attachments association_activities \
         server_side_lists meeting_activities call_activities timeline_import email_messages \
         task_isolation record_permissions user_view_filters user_table_columns custom_field_groups file_custom_fields search_custom_fields task_progress google_calendar google_calendar_sync task_reassign task_notifications \
         product_catalog invoice_module invoice_presets locations_payment_methods organization_logos webhooks_api visafacil_deal_automation sales_reports report_exports \
         notes_mentions_reminders; do
  DO_NOT_TRACK=1 supabase db query --linked --file supabase/tests/$t.sql
done
```

Cada prueba SQL corre en una transacción que se revierte y termina con una fila
`PASS: …`. Toda regla nueva de la base debe venir con su prueba.

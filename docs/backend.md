# Backend y cuentas

## Implementado

El proyecto remoto está enlazado con la CLI de Supabase. Las migraciones se
generaron mediante `supabase migration new`, se aplicaron mediante
`supabase db query --linked --file ...` y se registran en el historial con
`supabase migration repair ... --status applied --linked`. Se usó la API
administrativa porque la primera conexión directa de `db push` quedó esperando.
El conector MCP no tiene acceso a este proyecto; la CLI sí.

- `organizations`: cuenta de la empresa usuaria, nombre, NIT único, ruta del
  logo, auditoría de creación y campos `deleted_at`/`deleted_by`.
- `profiles`: un perfil por `auth.users.id`, con `organization_id NOT NULL`,
  nombre, apellidos, cargo, rol y borrado lógico. En esta primera versión cada
  usuario pertenece a una empresa, tal como requiere el producto.
- Trigger privado sobre `auth.users`: crea empresa y perfil en la misma
  transacción del alta. Valida campos mediante restricciones y asigna siempre
  `superadmin` al fundador. Ignora cualquier `organization_id` o `role` enviado
  en `user_metadata`; la metadata no se utiliza para autorizar.
- Cada registro público abre una empresa nueva. Agregar usuarios a empresas
  existentes requerirá un flujo de invitaciones separado; conocer su NIT no
  permite unirse ni convertirse en administrador.
- RLS en ambas tablas. El usuario lee su perfil activo y la empresa asociada;
  solo puede editar sus nombres, apellidos y cargo. Las columnas de rol,
  organización y archivo no tienen permiso UPDATE para el cliente.
- El fundador puede actualizar la ruta del logo de su empresa. No puede editar
  otras empresas ni hacer DELETE de organizaciones o perfiles.
- Storage privado `organization-logos`, 204800 bytes, MIME image/jpeg o
  image/png. Lectura restringida a la empresa; suben el superadmin y los admin
  (`20261121090000_organization_logos_policies.sql`).
  Los objetos se guardan bajo el UUID de empresa. No se conceden políticas de
  UPDATE ni DELETE de archivos; al reemplazar un logo se conserva el anterior.
- Las URLs firmadas de lectura del logo duran 60 segundos.

El logo se selecciona en el wizard y se guarda después de tener sesión
confirmada. IndexedDB conserva el archivo pendiente por identificador de
usuario, sin contraseñas. La pantalla de bienvenida permite volver a elegirlo,
reintentar una subida fallida o continuar sin logo.

## Configuración de Auth

Confirmación de correo activada; contraseñas de mínimo ocho caracteres.
Site URL local `http://localhost:5173` y redirects exactos de bienvenida y
recuperación para localhost y 127.0.0.1. Al publicar, configurar el dominio real.
Se conservaron los ajustes anteriores de TOTP, OTP y límites de correo.

La aplicación observa cambios de sesión sin consultas asíncronas dentro del
callback de Auth. Una sesión solo abre el CRM cuando carga un perfil y una
empresa activos. Al cambiar de usuario, el estado comercial se desmonta;
no se reutilizan registros en memoria de otra cuenta.

El navegador guarda la sesión de Supabase en su almacenamiento local y renueva
automáticamente el token de acceso. La aplicación conserva cada sesión hasta
30 días desde el inicio de sesión y cierra la sesión local al vencer ese plazo.
El plazo se asocia al `session_id`, por lo que renovar el token durante la
jornada no lo reinicia. Borrar los datos del navegador o cerrar sesión antes
de tiempo requiere volver a ingresar.

## Borrado lógico y siguientes entidades

Organizaciones y perfiles disponen de campos de archivo desde el inicio.
No hay interfaz para archivar cuentas todavía; no se autorizó DELETE al
cliente. Los objetos de Storage anteriores también se conservan. Archivar un
perfil bloquea el acceso por RLS incluso si todavía existe un access token.
Archivar una empresa bloquea su lectura y su almacenamiento por las políticas.

Las entidades comerciales futuras deben llevar `organization_id`, UUID,
`created_at`, `updated_at`, auditoría y `deleted_at`/`deleted_by`. Sus relaciones
deben pertenecer a la misma empresa usando claves foráneas compuestas.
`companies` seguirá representando empresas comerciales gestionadas por una
cuenta, distinto de `organizations`.

Diseñar lectura, archivo, papelera y restauración juntas. Las políticas UPDATE
necesitan SELECT compatible y condiciones USING/WITH CHECK. No usar cascadas de
borrado físico ni `.delete()` para registros persistidos. Impedir cambios de
organización y escalamiento de rol. La numeración de cotizaciones deberá ser
única por empresa y no reutilizar números archivados; importes con `numeric`.

Los otros módulos comerciales siguen en memoria, vacíos al abrir una cuenta.
Los permisos del prototipo no son la fuente de autorización del backend.

## Contactos

`contacts` guarda los cuatro campos base, la empresa dueña, creador y fechas de
auditoría. `custom_fields` define campos por empresa y tipo de objeto; para
contactos se guardan los valores en `contact_custom_values`. Las opciones de
listas, números y casillas se validan en Postgres. Las tres tablas tienen RLS,
claves que impiden cruzar empresas y columnas de borrado lógico. El cliente no
tiene permiso de `DELETE`. El superadministrador puede archivar campos y
consultar los archivados para una futura restauración; la interfaz consulta
solo los activos.

Los contactos y sus campos personalizados ya se leen y escriben en Supabase.
La lista muestra hasta cinco filtros de campos cerrados en la barra superior;
los siguientes se configuran en un panel lateral con grupos «Y» y «O». La
ficha presenta datos y acciones pendientes a la izquierda, cronología en el
centro y asociaciones desplegables a la derecha. La cronología, empresas,
negocios y archivos adjuntos todavía no están persistidos como relaciones de
contacto; esas integraciones quedan para los siguientes módulos.

## Verificación

`supabase/tests/account_registration.sql` crea usuarios ficticios dentro de
una transacción y la revierte al terminar. No conserva cuentas ni envía correo.
Comprueba asignación de superadmin sin confiar en metadata, NIT duplicado,
rechazo de usuarios sin empresa, aislamiento entre dos empresas, edición del
perfil propio, bloqueo de cambios de rol/empresa y DELETE, y archivo/restauración.
Los validadores locales comprueban NIT, formato y límite exacto del logo.
`supabase/tests/contact_module.sql` comprueba campos, valores, aislamiento entre
empresas y borrado lógico en una transacción reversible. Se probó el registro,
confirmación de correo, inicio de sesión y persistencia de sesión con una cuenta
real en el navegador. La revisión automática de seguridad de la CLI quedó
pendiente porque el comando no respondió; las políticas de contactos se probaron
con SQL transaccional.

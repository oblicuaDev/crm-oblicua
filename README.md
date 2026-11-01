# Oblicua CRM

CRM a medida para Oblicua y otras empresas. Frontend en React 19, TypeScript,
Vite 8, React Router 7 y Tailwind CSS 4, con Supabase Auth, Postgres y Storage
para cuentas, empresas usuarias, perfiles, logos y contactos.

## Ejecutar

Node.js 22.12+ y npm. Para las pruebas con eliminación de tipos, usar Node.js
22.18+ (verificado con 22.23.1).

```sh
npm ci
# Solo si no existe: copiar .env.example a .env.local y completar los valores.
npm run dev
```

Configurar en `.env.local`, sin prefijo `VITE_`:

```env
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
```

El archivo está excluido de Git. Únicamente estos dos valores públicos se
incorporan al navegador mediante una lista explícita en Vite. No colocar claves
secretas ni `service_role` en variables del cliente. Reiniciar Vite al cambiarlas.
En despliegue, configurarlas antes de compilar y redirigir las rutas de la SPA
hacia `index.html`.

## Cuentas implementadas

- Sin registro público (`enable_signup = false`): `/register` redirige a `/login`.
  Una empresa nueva se da de alta con `npm run account:create` (clave de servicio
  en `SUPABASE_SECRET_KEY`); su fundador recibe una invitación y elige la
  contraseña en `/reset-password`. Los demás miembros los invita un admin desde
  Configuración → Equipo y completan su perfil en `/join`.
- Alta atómica de usuario, empresa y perfil. El servidor asigna al fundador
  el rol `superadmin`; no acepta empresa ni rol elegidos en el cliente.
- Cada perfil pertenece obligatoriamente a una empresa. Los NIT se normalizan,
  y no se permite duplicar una cuenta agregando o quitando el dígito de
  verificación.
- `/login`: correo y contraseña reales mediante Supabase Auth. Ya no se acepta
  cualquier contraseña ni se utiliza el acceso demo de `sessionStorage`.
- Confirmación de correo, recuperación y restablecimiento de contraseña,
  restauración de sesión y cierre de sesión.
- Rutas del CRM protegidas por sesión, perfil y empresa activa.
- Logos JPG/PNG de máximo 200 KB (204800 bytes), con vista previa, validación de
  firma y tipo en cliente y límites de tamaño/MIME en Storage privado.
- Si el registro requiere confirmar el correo, el logo se conserva localmente
  en IndexedDB y se sube al ingresar. Si se cambia de navegador, puede elegirse
  de nuevo. Nunca se conserva la contraseña del wizard.
- Perfil personal editable y persistente. El logo y nombre de empresa se
  muestran en la cabecera.

La configuración remota de Auth está preparada para `localhost:5173` y
`127.0.0.1:5173`. Al desplegar, agregar las URLs reales de `/welcome` y
`/reset-password` a los redirects autorizados de Supabase y cambiar Site URL.
La confirmación de la primera cuenta se probó con un correo real. La entrega de
mensajes de recuperación todavía depende del servicio de correo configurado en
Supabase y queda por probar.

## Módulos comerciales del prototipo

Dashboard, contactos, empresas comerciales, negocios con tablero, tareas,
actividades y comentarios, cotizaciones con productos/descuentos/IVA, búsqueda
global y campos personalizados.

**Los contactos y sus campos personalizados se guardan en Supabase por empresa.**
La lista incluye filtros de campos cerrados y la ficha muestra la cronología y
las asociaciones. Las notas, actividades, empresas comerciales, negocios,
adjuntos y otros módulos comerciales siguen en memoria o pendientes de
integración; sus cambios se pierden al recargar. Los datos de `src/data/seed.ts`
se conservan como referencia del prototipo, sin cargar registros comerciales en
las cuentas nuevas. Las invitaciones de equipo y la administración persistente
de permisos aún no están implementadas.

## Arquitectura

```text
src/context/AuthContext.tsx  Sesión y perfil/empresa autorizados
src/context/CrmContext.tsx   Estado de contactos y módulos del prototipo
src/lib/contactRepository.ts Persistencia de contactos y campos
src/lib/supabase.ts          Cliente único de Supabase
src/pages/Register.tsx      Wizard de registro
src/pages/Welcome.tsx       Finalización del logo después de confirmar correo
supabase/migrations/        Esquema, políticas, trigger y bucket privado
supabase/tests/             Pruebas transaccionales de autorización
```

Consultar [estado de cada módulo y esquema de base de datos](docs/estado-actual.md)
y [decisiones del backend](docs/backend.md).

## Comprobaciones

```sh
npm run build
npm run lint
npm run test:config
npm run test:auth
npm run supabase:check
supabase db query --linked --file supabase/tests/account_registration.sql
supabase db query --linked --file supabase/tests/contact_module.sql
```

Las pruebas SQL se revierten al terminar y no envían correos. Comprueban registro
atómico, fundador superadmin, NIT único, aislamiento entre empresas, edición de
perfil, bloqueo de cambios de rol/empresa, bloqueo de DELETE y pérdida y
restauración de acceso por soft delete, campos y valores de contactos y bloqueo
de acceso entre empresas. Build y pruebas locales pasan; lint conserva advertencias
por exportar componentes junto con utilidades. Vite advierte que el bundle
principal supera 500 KB; su división queda pendiente.

## Próximas etapas

Persistir las entidades comerciales restantes con `organization_id`, políticas
RLS y borrado lógico; incorporar invitaciones y roles; sustituir fechas fijas del dashboard y
tareas; definir numeración y redondeo monetario; completar pruebas del correo y
las operaciones comerciales.

# Despliegue del frontend

El CRM es una aplicación estática: `npm run build` genera `dist/` (HTML, JS y CSS)
y un servidor web la sirve. Todo lo de servidor (base de datos, autenticación,
archivos, funciones de Google Calendar, invitaciones, notificaciones y API) vive en
Supabase, así que no hace falta Node.js en el hosting.

> **Pendiente:** este proyecto todavía no tiene despliegue automático ni hosting
> definido. Ningún push publica nada. Cuando se defina, documentarlo aquí.

## Qué hace cada pieza

| Pieza | Función |
|---|---|
| `public/.htaccess` | Vite lo copia a `dist/`. Para hosting con Apache: fuerza HTTPS, manda las rutas del CRM (`/invoices/123`, `/reset-password`…) a `index.html`, da 404 a archivos de build que ya no existen, bloquea archivos ocultos, guarda `/assets/` un año y revalida `index.html` en cada visita. |
| `scripts/verify-site.mjs` | Comprueba el sitio publicado: `npm run verify:site` con `DEPLOY_URL` en `.env.local`. |

## Marca

Las imágenes, textos y colores de cada cliente están en `brands/<BRAND>/` (sin la
variable `BRAND`, la de Oblicua). Para publicar el CRM con la marca de otro cliente,
ver `docs/marca-blanca.md`.

## Buscadores y vista previa de enlaces

El CRM es privado y tiene datos de clientes: el objetivo es que **no aparezca en
buscadores**, que cada pestaña tenga un título claro y que un enlace compartido
(WhatsApp, Slack, correo) se vea bien.

- **No indexar:** `<meta name="robots" content="noindex, nofollow, noarchive">` en
  `index.html` y la cabecera `X-Robots-Tag` en el `.htaccess` (cubre también JS,
  imágenes y adjuntos). `public/robots.txt` **no** bloquea el rastreo a propósito: si
  lo hiciera, Google no leería el `noindex` y podría listar la dirección si alguien la
  enlaza.
- **Títulos por pantalla:** `src/components/PageTitle.tsx` («Facturas · Oblicua CRM»).
  Al agregar una ruta nueva, agregarla también ahí.
- **Vista previa:** etiquetas Open Graph en `index.html` con la imagen
  `og-image.png` de la marca (1200×630, isotipo de los logos oficiales sobre el fondo
  oscuro de la marca y Montserrat). `og:url` y `og:image` se completan al compilar con
  `DEPLOY_URL` (`vite.config.ts`), porque deben ser absolutas. WhatsApp guarda la
  vista previa en caché: un cambio de imagen puede tardar en verse en enlaces ya
  compartidos.
- **Ícono en iPhone:** `apple-touch-icon.png` de la marca (180×180). Igual que los
  íconos de la PWA (`pwa-*.png`): isotipo en blanco sobre negro `#111114`, para
  distinguir el CRM de las otras apps de Oblicua instaladas en el mismo celular.
- Si Google ya hubiera listado la dirección, en Search Console → Eliminaciones se
  pide quitarla; el `noindex` evita que vuelva.

## Aplicación instalable (PWA)

El CRM se puede instalar en el celular o el computador como una aplicación propia
(ícono en la pantalla de inicio, sin barra del navegador).

- **Piezas:** `manifest.webmanifest`, que `config/brand.mjs` genera con los datos de la marca, y
  `public/sw.js` (service worker), registrado en `src/lib/pwa.ts` solo en producción.
- **Qué guarda el service worker:** únicamente la aplicación (el `index.html` y los
  archivos de `/assets/`). Nunca datos de clientes: las consultas a Supabase van
  directo a la red. Sin conexión abre la última versión guardada, pero los datos no
  cargan hasta recuperar la conexión.
- **Actualizaciones:** cada despliegue se ve al recargar, porque las páginas se piden
  primero a la red. Si se cambia la estrategia de caché de `sw.js`, subir `VERSION`
  para descartar las cachés anteriores.
- **Instalar:** en Chrome, Edge y Android aparece «Instalar aplicación» en el menú del
  usuario (arriba a la derecha). En iPhone: Safari → Compartir → «Agregar a inicio».
- Requiere HTTPS (el `.htaccess` ya lo fuerza).

## Rendimiento

- **Código por pantalla:** el inicio de sesión va en el paquete principal; el CRM
  (`src/layouts/ProtectedApp.tsx`) y cada pantalla se descargan aparte. Tras entrar,
  las pantallas se precargan en segundo plano (menos Informes, que trae las gráficas).
  Una pantalla nueva se agrega en `ProtectedApp.tsx` con `page(() => import(...))`.
- **Caché** (`.htaccess`): `/assets/` un año (nombres con hash, incluidos los logos);
  íconos de la raíz una semana; `index.html`, `sw.js` y el manifiesto siempre se
  revalidan.
- **Fuentes:** la hoja de Google Fonts se carga sin bloquear el primer dibujo.
- Medición de referencia (Lighthouse, móvil, inicio de sesión, build local): 98,
  con el primer contenido a 1,8 s.

## Configuración inicial (una sola vez)

### 1. Valores para compilar

`npm run build` necesita estos valores (en `.env.local` o como variables del entorno
donde se compile):

| Nombre | Valor |
|---|---|
| `SUPABASE_URL` | URL del proyecto de Supabase de este CRM |
| `SUPABASE_PUBLISHABLE_KEY` | Su clave publicable (es pública; **nunca** una clave `service_role` ni `sb_secret_`) |
| `DEPLOY_URL` | Dirección del sitio, p. ej. `https://crm.midominio.com` (para la vista previa de enlaces y para verificar) |
| `BRAND` | Carpeta de `brands/` (vacío = oblicua). Ver `docs/marca-blanca.md` |

### 2. Supabase (producción)

Hoy todo apunta a `localhost:5173`. Sin estos cambios, el CRM carga pero los correos y
Google Calendar mandan de vuelta a localhost.

1. **Authentication → URL Configuration**
   - *Site URL*: `https://crm.midominio.com`
   - *Redirect URLs*: agregar `https://crm.midominio.com/welcome`,
     `https://crm.midominio.com/reset-password` y `https://crm.midominio.com/join`
     (dejar las de localhost para seguir trabajando en local).
2. **Secretos de las Edge Functions** (orígenes permitidos para Google Calendar y la
   dirección de los correos de tareas):

   ```bash
   npx supabase secrets set --project-ref <project-ref> \
     "APP_ORIGINS=https://crm.midominio.com,http://localhost:5173,http://127.0.0.1:5173" \
     "APP_URL=https://crm.midominio.com"
   ```

   `APP_ORIGINS` reemplaza la lista completa: incluir siempre los orígenes de desarrollo.

`supabase/config.toml` solo aplica al entorno local; en producción se configura en el panel.

## Publicar

Pendiente de definir el hosting. Mientras tanto, a mano:

1. `npm run build` con los valores del paso 1.
2. Publicar el contenido de `dist/` (incluido `.htaccess`) en la carpeta del sitio.
3. `npm run verify:site` para comprobarlo.

Los cambios de base de datos (migraciones) se aplican aparte: publicar el frontend no
los aplica ni los revierte.

## Problemas comunes

| Síntoma | Causa probable |
|---|---|
| Recargar `/invoices` da 404 | El `.htaccess` no llegó o el servidor no lo lee: revisar que exista en la carpeta del sitio. |
| Error 500 en todo el sitio | Una directiva del `.htaccess` no está permitida en el hosting; ver el registro de errores del servidor y quitar ese bloque. |
| «HTTP redirige a HTTPS» falla | El sitio aún no tiene certificado SSL. |
| Enlaces de correos llevan a localhost | Falta el paso 2.1. |
| «Conectar Google Calendar» falla con origen no permitido | Falta el dominio en `APP_ORIGINS` (paso 2.2). |
| Pantalla en blanco y error de Supabase en la consola | `SUPABASE_URL` o `SUPABASE_PUBLISHABLE_KEY` faltaban o eran incorrectos al compilar. |

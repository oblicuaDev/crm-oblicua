# Marca blanca: el CRM con la piel de otro cliente

El mismo código sirve para varios clientes. Cada uno tiene una carpeta en `brands/`
con su nombre, textos, colores, tipografías e imágenes, y la variable `BRAND` elige
cuál se compila. Sin `BRAND` se usa `brands/oblicua/`, la marca por defecto.

```text
brands/
  oblicua/            ← marca por defecto
    brand.json        ← textos, colores y tipografías
    logo-menu.webp    ← imágenes (lista completa abajo)
    …
  cliente-nuevo/
    brand.json
    …
```

El plugin de `config/brand.mjs` lee la carpeta al compilar. Con eso completa
`index.html` (título, descripción, color de la barra del navegador, vista previa de
enlaces), genera `manifest.webmanifest` (la app instalable), publica las imágenes en
la raíz del sitio y aplica los colores como variables CSS. Si falta algo, el build
se detiene con un mensaje que dice qué falta.

## Crear la marca de un cliente

1. Copiar `brands/oblicua/` a `brands/<id>/`. El `<id>` va en minúsculas, con
   números y guiones (p. ej. `visa-facil`).
2. Editar `brand.json` (campos abajo).
3. Reemplazar las imágenes por las del cliente, con el mismo nombre y tamaño.
4. Probar en local: `BRAND=<id> npm run dev` (PowerShell: `$env:BRAND='<id>'; npm run dev`).
5. Publicar: en el repositorio o servidor de ese cliente, definir la variable de
   GitHub `BRAND=<id>` (Settings → Secrets and variables → Actions → Variables).
   El workflow `deploy.yml` ya la pasa al build.

Cada cliente tiene además su propio proyecto de Supabase y su propio hosting:
`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `DEPLOY_URL` y los datos de FTP son los de
ese cliente (ver `docs/despliegue.md`).

## brand.json

| Campo | Para qué |
| --- | --- |
| `name` | Nombre completo: título de la pestaña («Facturas · Nombre»), app instalada, vista previa. |
| `shortName` | Nombre bajo el ícono en el celular (máx. ~12 caracteres). |
| `company` | Nombre de la empresa (texto alternativo del logo). |
| `description` | Descripción para buscadores y la app instalada. |
| `shareDescription` | Texto de la vista previa al compartir un enlace. |
| `lang`, `locale` | Idioma (`es-CO`) y región para la vista previa (`es_CO`). |
| `fonts.sans` | Tipografía de toda la interfaz (nombre de Google Fonts). |
| `fonts.serif` | Tipografía de títulos destacados; igual a `sans` si la marca usa una sola. |
| `fonts.stylesheet` | Dirección de Google Fonts que carga esas tipografías. |
| `colors` | Colores de la piel (tabla siguiente). Solo hexadecimales `#rrggbb`. |
| `appIcon.background` | Fondo de la pantalla de carga de la app instalada (igual al fondo del ícono). |

### Colores

Cada clave de `colors` reemplaza la variable `--color-<clave>` de `src/index.css`.
Los valores que no se definen usan el de `index.css`. Las tres primeras son
obligatorias.

| Clave | Dónde se ve |
| --- | --- |
| `header` | Barra superior. También es el color de la barra del navegador y del sistema en el celular. |
| `sidebar` | Menú lateral y barras oscuras (editor de factura, ventana de notas). |
| `primary` | Botones de acción principal («Agregar», «Crear», «Iniciar sesión»). |
| `header-text`, `header-hover`, `header-border` | Texto e íconos de la barra superior, fondo al pasar el mouse, línea inferior. |
| `sidebar-text`, `sidebar-hover` | Texto del menú y fondo al pasar el mouse. |
| `sidebar-active`, `sidebar-active-text` | Sección actual del menú. |
| `primary-hover`, `primary-text` | Botón principal al pasar el mouse y su texto. |
| `surface` | Fondo del área de trabajo, bajo las tarjetas blancas. |
| `auth` | Fondo de inicio de sesión, registro y recuperación de contraseña. |
| `accent-500`, `accent-50` | Pestaña activa y resaltados suaves. |
| `navy-700`, `navy-500`, `navy-300` | Texto principal, secundario y de ayuda. |
| `border`, `border-light`, `canvas` | Bordes y fondos de apoyo dentro de tarjetas. |
| `link-500`, `link-600` | Enlaces. |

Como en HubSpot, la barra superior usa el mismo fondo que el menú lateral
(`header` = `sidebar`, `header-hover` = `sidebar-hover`).

El **color de marca de la cuenta** (Configuración → Marca, `organizations.brand_color`)
reemplaza en tiempo de ejecución `primary`, `brand-*`, `link-*`, `accent-*` y
`sidebar-active` (`applyBrandColor` en `src/lib/theme.ts`), en claro y en oscuro;
sin color propio se usan los de `brand.json`.

Si la barra superior es oscura, `header-text` debe ser claro (y al revés). El estilo
de la barra de estado del iPhone se elige solo según lo claro u oscuro de `header`.
Revisar que el texto tenga buen contraste (4.5:1) sobre su fondo.

Los colores de estado (éxito, error, advertencia) y los de las gráficas de informes
no cambian por marca: están elegidos para que se distingan con daltonismo.

### Modo oscuro

Cada usuario lo activa con el botón sol/luna de la barra superior. La elección se
guarda en ese dispositivo y, mientras no elija, se sigue el tema del sistema
operativo. La paleta oscura está en `src/index.css` (`:root[data-theme='dark']`):
redefine fondos, textos, bordes, menú y barra superior, y conserva el `primary`,
`sidebar-active` y `accent` de la marca.

Para ajustarla a un cliente, `brand.json` acepta `darkColors` con las mismas claves
que `colors`, aplicadas solo en modo oscuro:

```json
"darkColors": {
  "sidebar": "#0f1a14",
  "primary": "#6a4cff"
}
```

En los componentes, los fondos de tarjetas, campos y menús usan `bg-card` (no
`bg-white`) y la opción elegida de un selector usa `bg-selected
text-selected-text`, para que ambos cambien con el tema.

## Imágenes

Todas son obligatorias y el nombre es fijo. Los logos los publica Vite en `/assets/` con
hash (caché de un año); el resto va en la raíz del sitio (caché de una semana).

| Archivo | Tamaño | Uso |
| --- | --- | --- |
| `logo-menu.webp` | 96×96 WebP, fondo transparente | Logo en el menú lateral (32px en pantalla): debe verse sobre `sidebar`. |
| `logo-login.webp` | 96×96 WebP, fondo transparente | Logo en inicio de sesión (48px en pantalla): debe verse sobre `auth`. |
| `favicon.svg` | vectorial | Ícono de la pestaña. |
| `favicon.ico` | 16, 32 y 48 px | Ícono de la pestaña en navegadores sin SVG. |
| `apple-touch-icon.png` | 180×180, sin transparencia | Ícono en la pantalla de inicio del iPhone. |
| `pwa-192.png`, `pwa-512.png` | 192×192 y 512×512 | Ícono de la app instalada (Android, computador). |
| `pwa-maskable-512.png` | 512×512 | Ícono de Android, que lo recorta en círculo o en otras formas: el logo debe caber en el 60 % central. |
| `og-image.png` | 1200×630 | Vista previa al compartir un enlace (WhatsApp, Slack). |

Para que el ícono de la app se distinga de otras apps del mismo cliente, conviene un
fondo de color sólido con el logo en blanco (así está el de Oblicua: blanco sobre
`#111114`). Los íconos de Oblicua se generaron con Inkscape a partir del SVG del
logo:

```sh
inkscape icono.svg -w 512 -h 512 -o brands/<id>/pwa-512.png
```

## Lo que no cambia con la marca

- **Correos transaccionales** (`supabase/functions/_shared/emailTemplate.ts`): el
  pie y el color de la plantilla todavía dicen Oblicua. Se configuran en las Edge
  Functions del proyecto de Supabase de cada cliente, no en este build.
- **Datos de cada empresa:** el nombre y el logo que se ven dentro del CRM (menú del
  usuario, encabezado de cotizaciones) son los de la organización registrada en la
  base, no los de la marca.

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

/*
 * Marca blanca: cada cliente tiene su carpeta brands/<id>/ con brand.json y sus
 * imágenes. La variable BRAND elige cuál se compila (por defecto «oblicua»).
 * Guía: docs/marca-blanca.md
 */

export const DEFAULT_BRAND = 'oblicua'

/** Imágenes que toda marca debe traer; se publican en la raíz del sitio con este nombre. */
export const BRAND_FILES = {
  'favicon.svg': 'image/svg+xml',
  'favicon.ico': 'image/x-icon',
  'apple-touch-icon.png': 'image/png',
  'pwa-192.png': 'image/png',
  'pwa-512.png': 'image/png',
  'pwa-maskable-512.png': 'image/png',
  'og-image.png': 'image/png',
}

/**
 * Logos que usa la interfaz. No van en la raíz: src/lib/brand.ts los importa
 * desde «@brand/…» y Vite los publica en /assets/ con hash (caché de un año) o
 * los incrusta si son pequeños.
 */
export const BRAND_LOGOS = [
  'logo-menu.webp', // sobre el color del menú lateral
  'logo-login.webp', // sobre el fondo de inicio de sesión
]

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const TOKEN = /^[a-z][a-z0-9-]*$/
// Nombres de fuente: letras, números, espacios y guiones (van dentro de CSS).
const FONT = /^[\p{L}0-9 -]+$/u

function fail(id, message) {
  throw new Error(`Marca «${id}»: ${message} (ver docs/marca-blanca.md)`)
}

/** Lee y valida brands/<id>/brand.json. */
export function loadBrand(root, id = DEFAULT_BRAND) {
  if (!TOKEN.test(id)) fail(id, 'el identificador solo admite minúsculas, números y guiones')
  const dir = path.join(root, 'brands', id)
  const file = path.join(dir, 'brand.json')
  if (!existsSync(file)) fail(id, `no existe ${path.relative(root, file)}`)
  const brand = JSON.parse(readFileSync(file, 'utf8'))

  for (const key of ['name', 'shortName', 'company', 'description', 'shareDescription', 'lang', 'locale']) {
    if (typeof brand[key] !== 'string' || !brand[key].trim()) fail(id, `falta el texto «${key}»`)
  }
  for (const group of ['colors', 'darkColors']) {
    for (const [key, value] of Object.entries(brand[group] ?? {})) {
      if (!TOKEN.test(key)) fail(id, `nombre de color inválido «${group}.${key}»`)
      if (!HEX.test(value)) fail(id, `el color «${group}.${key}» debe ser hexadecimal (#rrggbb)`)
    }
  }
  for (const key of ['header', 'sidebar', 'primary']) {
    if (!brand.colors?.[key]) fail(id, `falta el color «${key}»`)
  }
  for (const key of ['sans', 'serif']) {
    if (brand.fonts?.[key] && !FONT.test(brand.fonts[key])) fail(id, `nombre de fuente inválido en «fonts.${key}»`)
  }
  if (brand.fonts?.stylesheet && !brand.fonts.stylesheet.startsWith('https://fonts.googleapis.com/')) {
    fail(id, '«fonts.stylesheet» debe ser una dirección de Google Fonts')
  }
  for (const name of [...Object.keys(BRAND_FILES), ...BRAND_LOGOS]) {
    if (!existsSync(path.join(dir, name))) fail(id, `falta la imagen ${name}`)
  }
  return { ...brand, id, dir }
}

/** Valores que la aplicación usa en tiempo de ejecución (src/lib/brand.ts). */
export function runtimeBrand(brand) {
  return { id: brand.id, name: brand.name, company: brand.company }
}

// Luminancia relativa (WCAG) para decidir el estilo de la barra de estado del iPhone.
function isLight(hex) {
  const full = hex.length === 4 ? hex.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3') : hex.slice(0, 7)
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5
}

const fontStack = (name, fallback) => `"${name}", ${fallback}`

const declarations = (colors = {}) => Object.entries(colors).map(([key, value]) => `--color-${key}:${value}`)

/**
 * Variables CSS que reemplazan las de @theme (src/index.css). «darkColors» va con
 * un selector más específico que el modo oscuro de index.css para ganarle.
 */
export function brandCss(brand) {
  const lines = declarations(brand.colors)
  if (brand.fonts?.sans) lines.push(`--font-sans:${fontStack(brand.fonts.sans, '"Helvetica Neue", Arial, sans-serif')}`)
  if (brand.fonts?.serif) lines.push(`--font-serif:${fontStack(brand.fonts.serif, 'Georgia, "Times New Roman", serif')}`)
  const dark = declarations(brand.darkColors)
  return `:root{${lines.join(';')}}` + (dark.length ? `html:root[data-theme="dark"]{${dark.join(';')}}` : '')
}

export function brandManifest(brand) {
  const icon = { src: '/pwa-192.png', sizes: '192x192' }
  return {
    id: '/',
    name: brand.name,
    short_name: brand.shortName,
    description: brand.description,
    lang: brand.lang,
    dir: 'ltr',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: brand.appIcon?.background ?? brand.colors.header,
    theme_color: brand.colors.header,
    categories: ['business', 'productivity'],
    icons: [
      { src: '/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Contactos', url: '/contacts', icons: [icon] },
      { name: 'Negocios', url: '/deals', icons: [icon] },
      { name: 'Tareas', url: '/tasks', icons: [icon] },
    ],
  }
}

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Plugin de Vite: completa index.html con los textos y colores de la marca,
 * genera manifest.webmanifest y publica las imágenes de brands/<id>/ en la
 * raíz del sitio (en desarrollo las sirve directamente).
 */
export function brandPlugin(brand, { siteUrl } = {}) {
  const manifest = JSON.stringify(brandManifest(brand), null, 2)
  const placeholders = {
    '%BRAND_NAME%': brand.name,
    '%BRAND_SHORT_NAME%': brand.shortName,
    '%BRAND_DESCRIPTION%': brand.description,
    '%BRAND_SHARE_DESCRIPTION%': brand.shareDescription,
    '%BRAND_LOCALE%': brand.locale,
    '%BRAND_LANG%': brand.lang.split('-')[0],
    '%BRAND_THEME_COLOR%': brand.colors.header,
    '%BRAND_STATUS_BAR%': isLight(brand.colors.header) ? 'default' : 'black',
  }

  return {
    name: 'crm-brand',
    config() {
      return { resolve: { alias: { '@brand': brand.dir } } }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = (req.url ?? '').split('?')[0].slice(1)
        if (file === 'manifest.webmanifest') {
          res.setHeader('Content-Type', 'application/manifest+json')
          res.end(manifest)
        } else if (Object.hasOwn(BRAND_FILES, file)) {
          res.setHeader('Content-Type', BRAND_FILES[file])
          res.end(readFileSync(path.join(brand.dir, file)))
        } else {
          next()
        }
      })
    },
    generateBundle() {
      for (const file of Object.keys(BRAND_FILES)) {
        this.emitFile({ type: 'asset', fileName: file, source: readFileSync(path.join(brand.dir, file)) })
      }
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifest })
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        for (const [key, value] of Object.entries(placeholders)) html = html.replaceAll(key, escapeHtml(value))
        const tags = [{ tag: 'style', attrs: { id: 'brand' }, children: brandCss(brand), injectTo: 'head' }]
        if (brand.fonts?.stylesheet) {
          // Sin bloquear el primer dibujo: se pide ya (preload) y se aplica al llegar;
          // mientras tanto se ve la fuente de respaldo (display=swap).
          tags.push(
            { tag: 'link', attrs: { rel: 'preload', as: 'style', href: brand.fonts.stylesheet }, injectTo: 'head' },
            { tag: 'link', attrs: { rel: 'stylesheet', href: brand.fonts.stylesheet, media: 'print', onload: "this.media='all'" }, injectTo: 'head' },
          )
        }
        // Las vistas previas de enlaces (WhatsApp, Slack) exigen og:url y og:image absolutos.
        if (siteUrl) {
          tags.push(
            { tag: 'meta', attrs: { property: 'og:url', content: `${siteUrl}/` }, injectTo: 'head' },
            { tag: 'meta', attrs: { property: 'og:image', content: `${siteUrl}/og-image.png` }, injectTo: 'head' },
            { tag: 'meta', attrs: { property: 'og:image:type', content: 'image/png' }, injectTo: 'head' },
            { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' }, injectTo: 'head' },
            { tag: 'meta', attrs: { property: 'og:image:height', content: '630' }, injectTo: 'head' },
            { tag: 'meta', attrs: { property: 'og:image:alt', content: `${brand.name}: ${brand.shareDescription}` }, injectTo: 'head' },
          )
        }
        return { html, tags }
      },
    },
  }
}

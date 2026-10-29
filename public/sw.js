/*
 * Service worker de Oblicua CRM (PWA). Solo guarda la aplicación, nunca datos:
 * todo lo que va a Supabase (otro origen) pasa directo a la red.
 *  - Páginas: primero la red; sin conexión se abre la última versión guardada.
 *  - /assets/: llevan hash en el nombre, así que se sirven desde la caché.
 * Cambiar VERSION descarta las cachés anteriores al activarse.
 */
const VERSION = 'v1'
const SHELL_CACHE = `oblicua-shell-${VERSION}`
const ASSET_CACHE = `oblicua-assets-${VERSION}`
const MAX_ASSETS = 120

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.add('/'))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith('oblicua-') && key !== SHELL_CACHE && key !== ASSET_CACHE)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(fromNetworkKeepingShell(request))
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(fromAssetCache(request))
  }
})

async function fromNetworkKeepingShell(request) {
  const cache = await caches.open(SHELL_CACHE)
  try {
    const response = await fetch(request)
    // Toda ruta del CRM devuelve el mismo index.html: se guarda como «/».
    if (response.ok) await cache.put('/', response.clone())
    return response
  } catch {
    return (await cache.match('/')) ?? Response.error()
  }
}

async function fromAssetCache(request) {
  const cache = await caches.open(ASSET_CACHE)
  const cached = await cache.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) {
    await cache.put(request, response.clone())
    // Los builds viejos dejan archivos huérfanos: se borran los más antiguos.
    const keys = await cache.keys()
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_ASSETS)).map((key) => cache.delete(key)))
  }
  return response
}

// Cliente mínimo de la API de HubSpot para los scripts de importación. Solo lectura.
import { loadEnv } from 'vite'

const API = 'https://api.hubapi.com'
export const OUT_DIR = '.import'

const token = loadEnv('development', process.cwd(), 'HUBSPOT_').HUBSPOT_ACCESS_TOKEN
if (!token) {
  console.error('Falta HUBSPOT_ACCESS_TOKEN en .env.local.')
  process.exit(1)
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Límite de las Private Apps: 100 solicitudes cada 10 s. Se deja margen y se
// comparte entre todas las descargas que corran en paralelo.
const MIN_INTERVAL_MS = 120
let nextSlot = 0
async function throttle() {
  const now = Date.now()
  const wait = Math.max(0, nextSlot - now)
  nextSlot = Math.max(now, nextSlot) + MIN_INTERVAL_MS
  if (wait) await sleep(wait)
}

// Reintenta errores de red, tiempos de espera, 429 y 5xx.
export async function hubspot(path, init = {}, attempt = 1) {
  await throttle()
  let response
  try {
    response = await fetch(`${API}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers },
      signal: AbortSignal.timeout(60000),
    })
  } catch (error) {
    if (attempt > 5) throw error
    await sleep(2000 * attempt)
    return hubspot(path, init, attempt + 1)
  }
  if ((response.status === 429 || response.status >= 500) && attempt <= 6) {
    await sleep(1500 * attempt)
    return hubspot(path, init, attempt + 1)
  }
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(body?.message || `HTTP ${response.status}`)
    error.status = response.status
    throw error
  }
  return body
}

export async function paginate(path) {
  const results = []
  let after
  do {
    const separator = path.includes('?') ? '&' : '?'
    const page = await hubspot(`${path}${after ? `${separator}after=${after}` : ''}`)
    results.push(...page.results)
    after = page.paging?.next?.after
  } while (after)
  return results
}

export const describe = (error) => (error.status === 403 ? 'sin permiso (falta scope)' : error.message)

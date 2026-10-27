// Lógica común de webhooks y de la API, sin dependencias de Deno: se prueba
// con Node (tests/integrations.test.ts) y la usan webhook-dispatch y crm-api.

// ─── Firma de los webhooks ────────────────────────────────────────────────────

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')

/**
 * Firma de un envío: HMAC-SHA256 con el secreto del destino sobre
 * `<timestamp>.<cuerpo>`. Se envía como `X-Oblicua-Signature: v1=<hex>` junto
 * con `X-Oblicua-Timestamp` (segundos Unix); el receptor recalcula la firma y
 * rechaza marcas de tiempo viejas para evitar reenvíos.
 */
export async function signWebhook(secret: string, timestamp: number, body: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return `v1=${hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${body}`)))}`
}

/** Encabezados de un envío. */
export async function webhookHeaders(secret: string, delivery: { id: string; event: string; attempts: number }, body: string, now = Date.now()) {
  const timestamp = Math.floor(now / 1000)
  return {
    'Content-Type': 'application/json',
    'User-Agent': 'OblicuaCRM-Webhooks/1.0',
    'X-Oblicua-Event': delivery.event,
    'X-Oblicua-Delivery': delivery.id,
    'X-Oblicua-Attempt': String(delivery.attempts),
    'X-Oblicua-Timestamp': String(timestamp),
    'X-Oblicua-Signature': await signWebhook(secret, timestamp, body),
  }
}

/** Comparación en tiempo constante (secretos compartidos). */
export function sameSecret(received: string, expected: string) {
  const a = new TextEncoder().encode(received)
  const b = new TextEncoder().encode(expected)
  let difference = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) difference |= (a[i] ?? 0) ^ (b[i] ?? 0)
  return difference === 0
}

/**
 * Motivo por el que no se envía a esta URL, o null. Solo HTTPS y nunca a
 * direcciones locales o de red privada (los destinos los escribe un usuario).
 */
export function blockedTarget(url: string): string | null {
  let parsed: URL
  try { parsed = new URL(url) } catch { return 'URL inválida' }
  if (parsed.protocol !== 'https:') return 'Solo se envía a URLs https'
  if (parsed.username || parsed.password) return 'La URL no puede llevar usuario ni contraseña'
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return 'Destino de red local no permitido'
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])]
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) {
      return 'Destino de red privada no permitido'
    }
  }
  if (host.includes(':') && (host === '::1' || host === '::' || /^f[cd]/.test(host) || host.startsWith('fe80') || host.startsWith('::ffff:'))) {
    return 'Destino de red privada no permitido'
  }
  return null
}

/** Recorta la respuesta del receptor para el registro. */
export const truncate = (text: string, max = 2000) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

// ─── API: rutas, errores y validación ─────────────────────────────────────────

export type ApiScope = 'contacts:read' | 'contacts:write' | 'deals:read' | 'deals:write' | 'invoices:read'

export type ApiRoute =
  | { name: 'listContacts' | 'createContact' | 'listPipelines' | 'createDeal' | 'listInvoices'; id?: undefined }
  | { name: 'getContact' | 'getDeal' | 'updateDeal' | 'getInvoice'; id: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Permiso que exige cada ruta. */
export const ROUTE_SCOPES: Record<ApiRoute['name'], ApiScope> = {
  listContacts: 'contacts:read', getContact: 'contacts:read', createContact: 'contacts:write',
  listPipelines: 'deals:read', getDeal: 'deals:read', createDeal: 'deals:write', updateDeal: 'deals:write',
  listInvoices: 'invoices:read', getInvoice: 'invoices:read',
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/**
 * Ruta a partir del método y la ruta de la URL. La función se publica en
 * `/functions/v1/crm-api`, así que todo lo anterior a `crm-api` se ignora:
 * `GET /functions/v1/crm-api/v1/contacts/<id>` → getContact.
 */
export function matchRoute(method: string, pathname: string): ApiRoute {
  const parts = pathname.split('/').filter(Boolean)
  const start = parts.indexOf('crm-api')
  const [version, resource, id, ...rest] = start >= 0 ? parts.slice(start + 1) : parts
  if (version !== 'v1' || rest.length) throw new ApiError(404, 'not_found', 'Ruta no encontrada')
  if (id !== undefined && !UUID.test(id)) throw new ApiError(404, 'not_found', 'Identificador inválido')
  const key = `${method.toUpperCase()} ${resource ?? ''}${id ? '/:id' : ''}`
  const routes: Record<string, ApiRoute['name']> = {
    'GET contacts': 'listContacts', 'POST contacts': 'createContact', 'GET contacts/:id': 'getContact',
    'GET pipelines': 'listPipelines',
    'POST deals': 'createDeal', 'GET deals/:id': 'getDeal', 'PATCH deals/:id': 'updateDeal',
    'GET invoices': 'listInvoices', 'GET invoices/:id': 'getInvoice',
  }
  const name = routes[key]
  if (!name) {
    const known = Object.keys(routes).some((route) => route.split(' ')[1] === `${resource ?? ''}${id ? '/:id' : ''}`)
    throw known ? new ApiError(405, 'method_not_allowed', 'Método no permitido en esta ruta') : new ApiError(404, 'not_found', 'Ruta no encontrada')
  }
  return (id ? { name, id } : { name }) as ApiRoute
}

/** Error de la base → respuesta de la API (sin detalles internos). */
export function apiErrorFromDatabase(error: { code?: string; message?: string }): ApiError {
  const message = error.message ?? ''
  if (error.code === 'P0002') return new ApiError(404, 'not_found', message || 'Registro no encontrado')
  if (error.code === '23505') return new ApiError(409, 'conflict', 'Ya existe un registro con esos datos')
  if (error.code === '23503' || error.code === '23514' || error.code === '22P02' || error.code === '22007' || error.code === '22008') return new ApiError(422, 'invalid_data', 'Datos inválidos o registro relacionado inexistente')
  // Mensajes de los triggers de validación (raise exception): se muestran tal cual.
  if (error.code === 'P0001' && message) return new ApiError(422, 'invalid_data', message)
  return new ApiError(500, 'internal_error', 'Error interno')
}

const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/
type Json = Record<string, unknown>

function text(body: Json, key: string, { required = false, max = 200 } = {}): string | undefined {
  const value = body[key]
  if (value === undefined || value === null || value === '') {
    if (required) throw new ApiError(422, 'invalid_data', `Falta ${key}`)
    return undefined
  }
  if (typeof value !== 'string' || value.trim().length > max) throw new ApiError(422, 'invalid_data', `${key} debe ser texto de hasta ${max} caracteres`)
  return value.trim()
}

function idList(body: Json, key: string): string[] {
  const value = body[key]
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.length > 50 || value.some((id) => typeof id !== 'string' || !UUID.test(id))) {
    throw new ApiError(422, 'invalid_data', `${key} debe ser una lista de identificadores`)
  }
  return [...new Set(value as string[])]
}

function customFields(body: Json): Record<string, string> {
  const value = body.custom_fields
  if (value === undefined || value === null) return {}
  if (typeof value !== 'object' || Array.isArray(value)) throw new ApiError(422, 'invalid_data', 'custom_fields debe ser un objeto { clave: valor }')
  const entries = Object.entries(value as Json)
  if (entries.length > 100) throw new ApiError(422, 'invalid_data', 'Demasiados campos personalizados')
  return Object.fromEntries(entries.map(([key, raw]) => {
    if (raw !== null && !['string', 'number', 'boolean'].includes(typeof raw)) throw new ApiError(422, 'invalid_data', `custom_fields.${key} debe ser texto, número o booleano`)
    return [key, raw === null ? '' : String(raw)]
  }))
}

export type ContactInput = {
  email: string
  first_name?: string
  last_name?: string
  phone?: string
  owner_email?: string
  custom_fields: Record<string, string>
}

/** POST /v1/contacts: crea o actualiza por correo. */
export function parseContactInput(body: unknown): ContactInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, 'invalid_json', 'El cuerpo debe ser un objeto JSON')
  const data = body as Json
  const email = text(data, 'email', { required: true, max: 254 })!.toLowerCase()
  if (!EMAIL.test(email)) throw new ApiError(422, 'invalid_data', 'email inválido')
  const owner = text(data, 'owner_email', { max: 254 })?.toLowerCase()
  if (owner && !EMAIL.test(owner)) throw new ApiError(422, 'invalid_data', 'owner_email inválido')
  return {
    email,
    first_name: text(data, 'first_name', { max: 120 }),
    last_name: text(data, 'last_name', { max: 120 }),
    phone: text(data, 'phone', { max: 40 }),
    owner_email: owner,
    custom_fields: customFields(data),
  }
}

export type DealInput = {
  name?: string
  amount?: number
  /** Id o nombre del pipeline y de la etapa. */
  pipeline?: string
  stage?: string
  owner_email?: string
  contact_ids: string[]
  company_ids: string[]
  custom_fields: Record<string, string>
}

/** POST /v1/deals (todo lo obligatorio) y PATCH /v1/deals/:id (solo lo que cambia). */
export function parseDealInput(body: unknown, partial: boolean): DealInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, 'invalid_json', 'El cuerpo debe ser un objeto JSON')
  const data = body as Json
  const amount = data.amount
  if (amount !== undefined && (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 0 || amount > 999999999999999)) {
    throw new ApiError(422, 'invalid_data', 'amount debe ser un entero mayor o igual a 0 (COP)')
  }
  const owner = text(data, 'owner_email', { max: 254 })?.toLowerCase()
  if (owner && !EMAIL.test(owner)) throw new ApiError(422, 'invalid_data', 'owner_email inválido')
  const input: DealInput = {
    name: text(data, 'name', { required: !partial }),
    amount: amount as number | undefined,
    pipeline: text(data, 'pipeline', { required: !partial, max: 120 }),
    stage: text(data, 'stage', { max: 120 }),
    owner_email: owner,
    contact_ids: idList(data, 'contact_ids'),
    company_ids: idList(data, 'company_ids'),
    custom_fields: customFields(data),
  }
  if (partial && (input.contact_ids.length || input.company_ids.length)) {
    throw new ApiError(422, 'invalid_data', 'Las asociaciones solo se envían al crear el negocio')
  }
  if (partial && input.pipeline && !input.stage) throw new ApiError(422, 'invalid_data', 'Al cambiar de pipeline indica también la etapa')
  return input
}

/** Paginación de las listas: limit 1–100 (50 por defecto) y offset ≥ 0. */
export function pageParams(params: URLSearchParams) {
  const limit = params.has('limit') ? Number(params.get('limit')) : 50
  const offset = params.has('offset') ? Number(params.get('offset')) : 0
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0) {
    throw new ApiError(422, 'invalid_data', 'limit debe estar entre 1 y 100 y offset ser mayor o igual a 0')
  }
  return { limit, offset }
}

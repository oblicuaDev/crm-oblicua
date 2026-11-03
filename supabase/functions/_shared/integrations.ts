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
  const host = targetHost(parsed)
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return 'Destino de red local no permitido'
  if (privateAddress(host)) return 'Destino de red privada no permitido'
  return null
}

const targetHost = (url: URL) => url.hostname.toLowerCase().replace(/^\[|\]$/g, '')

/** Dirección IP local, privada, reservada o de multidifusión. Un nombre de dominio devuelve false. */
export function privateAddress(host: string) {
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])]
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19))
  }
  return host.includes(':') && (host === '::1' || host === '::' || /^f[cd]/.test(host) || host.startsWith('fe80') || host.startsWith('ff') || host.startsWith('::ffff:'))
}

export type ResolveDns = (host: string, type: 'A' | 'AAAA') => Promise<string[]>

/**
 * Igual que blockedTarget, y además resuelve el dominio: un nombre que apunta a
 * una IP privada (p. ej. 127.0.0.1.nip.io) tampoco se acepta. `resolve` es
 * Deno.resolveDns en la función.
 */
export async function blockedResolvedTarget(url: string, resolve: ResolveDns): Promise<string | null> {
  const blocked = blockedTarget(url)
  if (blocked) return blocked
  const host = targetHost(new URL(url))
  if (/^[\d.]+$/.test(host) || host.includes(':')) return null
  const addresses = (await Promise.all((['A', 'AAAA'] as const).map((type) => resolve(host, type).catch(() => [] as string[])))).flat()
  if (!addresses.length) return 'No se pudo resolver el dominio'
  if (addresses.some((address) => privateAddress(address.toLowerCase()))) return 'El dominio apunta a una red privada'
  return null
}

/** Recorta la respuesta del receptor para el registro. */
export const truncate = (text: string, max = 2000) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

// ─── API: rutas, errores y validación ─────────────────────────────────────────

export type ApiScope = 'contacts:read' | 'contacts:write' | 'deals:read' | 'deals:write' | 'notes:write' | 'tasks:write'
  | 'invoices:read' | 'invoices:write' | 'quotes:read' | 'quotes:write'

export type ApiRoute =
  | {
    name: 'listContacts' | 'createContact' | 'listPipelines' | 'createDeal' | 'searchDeals' | 'createNotes' | 'createTask'
      | 'listProducts' | 'listInvoices' | 'createInvoice' | 'listQuotes' | 'createQuote'
    id?: undefined
  }
  | { name: 'getContact' | 'updateContact' | 'getDeal' | 'updateDeal' | 'listDealAttachments' | 'getInvoice' | 'getQuote'; id: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Permiso que exige cada ruta. */
export const ROUTE_SCOPES: Record<ApiRoute['name'], ApiScope> = {
  listContacts: 'contacts:read', getContact: 'contacts:read', createContact: 'contacts:write', updateContact: 'contacts:write',
  listPipelines: 'deals:read', getDeal: 'deals:read', searchDeals: 'deals:read', listDealAttachments: 'deals:read',
  createDeal: 'deals:write', updateDeal: 'deals:write',
  createNotes: 'notes:write', createTask: 'tasks:write',
  listProducts: 'invoices:read', listInvoices: 'invoices:read', getInvoice: 'invoices:read', createInvoice: 'invoices:write',
  listQuotes: 'quotes:read', getQuote: 'quotes:read', createQuote: 'quotes:write',
}

/** Segmentos fijos que ocupan el lugar del id (POST /v1/deals/search). */
const ACTIONS = new Set(['deals/search'])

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
  const [version, resource, id, sub, ...rest] = start >= 0 ? parts.slice(start + 1) : parts
  if (version !== 'v1' || rest.length) throw new ApiError(404, 'not_found', 'Ruta no encontrada')
  const action = id !== undefined && ACTIONS.has(`${resource}/${id}`)
  if (id !== undefined && !action && !UUID.test(id)) throw new ApiError(404, 'not_found', 'Identificador inválido')
  const path = `${resource ?? ''}${id === undefined ? '' : action ? `/${id}` : '/:id'}${sub === undefined ? '' : `/${sub}`}`
  const routes: Record<string, ApiRoute['name']> = {
    'GET contacts': 'listContacts', 'POST contacts': 'createContact', 'GET contacts/:id': 'getContact', 'PATCH contacts/:id': 'updateContact',
    'GET pipelines': 'listPipelines',
    'POST deals': 'createDeal', 'POST deals/search': 'searchDeals', 'GET deals/:id': 'getDeal', 'PATCH deals/:id': 'updateDeal',
    'GET deals/:id/attachments': 'listDealAttachments',
    'POST notes': 'createNotes', 'POST tasks': 'createTask',
    'GET products': 'listProducts', 'GET invoices': 'listInvoices', 'POST invoices': 'createInvoice', 'GET invoices/:id': 'getInvoice',
    'GET quotes': 'listQuotes', 'POST quotes': 'createQuote', 'GET quotes/:id': 'getQuote',
  }
  const name = routes[`${method.toUpperCase()} ${path}`]
  if (!name) {
    const known = Object.keys(routes).some((route) => route.split(' ')[1] === path)
    throw known ? new ApiError(405, 'method_not_allowed', 'Método no permitido en esta ruta') : new ApiError(404, 'not_found', 'Ruta no encontrada')
  }
  return (id && !action ? { name, id } : { name }) as ApiRoute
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

/** null o "" vacían el campo (la base archiva el valor). */
function customFields(body: Json): Record<string, string | null> {
  const value = body.custom_fields
  if (value === undefined || value === null) return {}
  if (typeof value !== 'object' || Array.isArray(value)) throw new ApiError(422, 'invalid_data', 'custom_fields debe ser un objeto { clave: valor }')
  const entries = Object.entries(value as Json)
  if (entries.length > 100) throw new ApiError(422, 'invalid_data', 'Demasiados campos personalizados')
  return Object.fromEntries(entries.map(([key, raw]) => {
    if (raw !== null && !['string', 'number', 'boolean'].includes(typeof raw)) throw new ApiError(422, 'invalid_data', `custom_fields.${key} debe ser texto, número o booleano`)
    return [key, raw === null || raw === '' ? null : String(raw)]
  }))
}

function object(body: unknown): Json {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, 'invalid_json', 'El cuerpo debe ser un objeto JSON')
  return body as Json
}

function email(body: Json, key: string): string | undefined {
  const value = text(body, key, { max: 254 })?.toLowerCase()
  if (value && !EMAIL.test(value)) throw new ApiError(422, 'invalid_data', `${key} inválido`)
  return value
}

function number(body: Json, key: string, { min, max, required = false }: { min: number; max: number; required?: boolean }): number | undefined {
  const value = body[key]
  if (value === undefined || value === null || value === '') {
    if (required) throw new ApiError(422, 'invalid_data', `Falta ${key}`)
    return undefined
  }
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  if (typeof parsed !== 'number' || !Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new ApiError(422, 'invalid_data', `${key} debe ser un número entre ${min} y ${max}`)
  }
  return parsed
}

const MIN_TIME = Date.UTC(2000, 0, 1)
const MAX_TIME = Date.UTC(2100, 0, 1)

/**
 * Fecha y hora en ISO 8601: acepta milisegundos Unix (número o texto, como los
 * envían HubSpot y Retell) o una fecha ISO.
 */
export function instant(value: unknown, key: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  const digits = typeof value === 'string' && /^\d{12,13}$/.test(value.trim())
  const time = typeof value === 'number' || digits ? Number(value) : typeof value === 'string' ? Date.parse(value) : NaN
  if (!Number.isFinite(time) || time < MIN_TIME || time > MAX_TIME) {
    throw new ApiError(422, 'invalid_data', `${key} debe ser una fecha ISO 8601 o milisegundos Unix`)
  }
  return new Date(time).toISOString()
}

const bogotaDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' })

/** Día (YYYY-MM-DD) tal cual, o el día en Bogotá de una fecha y hora (ISO o milisegundos). */
export function calendarDay(value: unknown, key: string): string | undefined {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const day = value.trim()
    if (Number.isNaN(Date.parse(`${day}T00:00:00Z`))) throw new ApiError(422, 'invalid_data', `${key} no es una fecha válida`)
    return day
  }
  const time = instant(value, key)
  return time && bogotaDay.format(new Date(time))
}

export type ContactInput = {
  email: string
  first_name?: string
  last_name?: string
  phone?: string
  owner_email?: string
  custom_fields: Record<string, string | null>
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

/** PATCH /v1/contacts/:id: solo lo que cambia (también el correo). */
export function parseContactPatch(body: unknown): Partial<ContactInput> & { custom_fields: Record<string, string | null> } {
  const data = object(body)
  const input = {
    email: email(data, 'email'),
    first_name: text(data, 'first_name', { max: 120 }),
    last_name: text(data, 'last_name', { max: 120 }),
    phone: text(data, 'phone', { max: 40 }),
    owner_email: email(data, 'owner_email'),
    custom_fields: customFields(data),
  }
  if (!Object.values(input).some((value) => value !== undefined && (typeof value !== 'object' || Object.keys(value).length))) {
    throw new ApiError(422, 'invalid_data', 'No hay cambios: envía al menos un campo')
  }
  return input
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
  custom_fields: Record<string, string | null>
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

// ─── Notas ────────────────────────────────────────────────────────────────────

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
const URL_IN_TEXT = /https?:\/\/[^\s<>"]+/g

/**
 * Texto plano → HTML de la cronología (solo p, br y a: lo que admite el
 * saneador de la interfaz, src/lib/richText.ts). Escapa todo; las URL quedan
 * como enlaces y las líneas en blanco separan párrafos.
 */
export function textToHtml(value: string): string {
  const line = (raw: string) => {
    let html = ''
    let last = 0
    for (const match of raw.matchAll(URL_IN_TEXT)) {
      // La puntuación final («…/audio.mp3.») no es parte del enlace.
      const url = match[0].replace(/[.,;:!?)\]]+$/, '')
      html += escapeHtml(raw.slice(last, match.index)) + `<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`
      last = match.index! + url.length
    }
    return html + escapeHtml(raw.slice(last))
  }
  return value.replace(/\r\n?/g, '\n').trim().split(/\n{2,}/)
    .map((paragraph) => `<p>${paragraph.split('\n').map(line).join('<br>')}</p>`).join('')
}

type Targets = { contact_ids: string[]; company_ids: string[]; deal_ids: string[] }

function targets(data: Json, { required }: { required: boolean }): Targets {
  const result = { contact_ids: idList(data, 'contact_ids'), company_ids: idList(data, 'company_ids'), deal_ids: idList(data, 'deal_ids') }
  const count = result.contact_ids.length + result.company_ids.length + result.deal_ids.length
  if (required && !count) throw new ApiError(422, 'invalid_data', 'Indica al menos un registro en contact_ids, company_ids o deal_ids')
  if (count > 20) throw new ApiError(422, 'invalid_data', 'Máximo 20 registros asociados')
  return result
}

export type NoteInput = Targets & { body_html: string; created_at?: string }

/** POST /v1/notes: una nota en la cronología de cada registro indicado (como una nota de HubSpot con varias asociaciones). */
export function parseNoteInput(body: unknown): NoteInput {
  const data = object(body)
  const raw = text(data, 'body', { required: true, max: 15000 })!
  const html = textToHtml(raw)
  if (html.length > 20000) throw new ApiError(422, 'invalid_data', 'body es demasiado largo')
  return { body_html: html, created_at: instant(data.timestamp, 'timestamp'), ...targets(data, { required: true }) }
}

// ─── Tareas ───────────────────────────────────────────────────────────────────

const PRIORITIES: Record<string, string> = { HIGH: 'Alta', MEDIUM: 'Media', LOW: 'Baja', ALTA: 'Alta', MEDIA: 'Media', BAJA: 'Baja' }

export type TaskInput = Targets & {
  title: string
  description?: string
  /** Id, clave de sistema (call, email, meeting) o nombre del tipo; sin tipo, el primero de la cuenta. */
  type?: string
  due_at?: string
  assignee_emails: string[]
}

/** POST /v1/tasks. La prioridad no es un campo del CRM: queda al final de la descripción, como en la importación de HubSpot. */
export function parseTaskInput(body: unknown): TaskInput {
  const data = object(body)
  const priorityRaw = text(data, 'priority', { max: 20 })?.toUpperCase()
  if (priorityRaw && priorityRaw !== 'NONE' && !PRIORITIES[priorityRaw]) throw new ApiError(422, 'invalid_data', 'priority debe ser HIGH, MEDIUM, LOW o NONE')
  const priority = priorityRaw && PRIORITIES[priorityRaw]
  const description = [text(data, 'description', { max: 3900 }), priority && `Prioridad: ${priority}`].filter(Boolean).join('\n\n')
  const single = email(data, 'assignee_email')
  const list = data.assignee_emails
  if (list !== undefined && list !== null && (!Array.isArray(list) || list.length > 10 || list.some((item) => typeof item !== 'string' || !EMAIL.test(item.trim())))) {
    throw new ApiError(422, 'invalid_data', 'assignee_emails debe ser una lista de hasta 10 correos')
  }
  return {
    title: text(data, 'title', { required: true })!,
    description: description || undefined,
    type: text(data, 'type', { max: 80 }),
    due_at: instant(data.due_at, 'due_at'),
    assignee_emails: [...new Set([...(single ? [single] : []), ...((list as string[] | undefined) ?? []).map((item) => item.trim().toLowerCase())])],
    ...targets(data, { required: false }),
  }
}

// ─── Facturas ─────────────────────────────────────────────────────────────────

export type InvoiceItemInput = {
  product_id?: string
  product_code?: string
  name?: string
  description?: string
  unit?: string
  quantity: number
  unit_price?: number
  discount_pct?: number
  tax_rate?: number
}

export type InvoiceInput = {
  /** Sin número, la base asigna el siguiente de la cuenta. */
  number?: string
  /** draft (borrador) o issued (emitida; en HubSpot «open»). */
  status: 'draft' | 'issued'
  issue_date?: string
  due_date?: string
  owner_email?: string
  contact_id?: string
  company_id?: string
  deal_id?: string
  notes?: string
  client_document?: string
  client_contact_info?: string
  seller_name?: string
  point_of_sale?: string
  items: InvoiceItemInput[]
}

function optionalId(data: Json, key: string): string | undefined {
  const value = data[key]
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string' || !UUID.test(value)) throw new ApiError(422, 'invalid_data', `${key} debe ser un identificador`)
  return value
}

/** Líneas de una factura o cotización: producto (id o código) o bien nombre y precio. */
function parseItems(data: Json): InvoiceItemInput[] {
  const items = data.items
  if (!Array.isArray(items) || !items.length || items.length > 100) throw new ApiError(422, 'invalid_data', 'items debe tener entre 1 y 100 líneas')
  return items.map((raw, index) => {
    const item = object(raw)
    const parsed: InvoiceItemInput = {
      product_id: optionalId(item, 'product_id'),
      product_code: text(item, 'product_code', { max: 60 }),
      name: text(item, 'name'),
      description: text(item, 'description', { max: 1000 }),
      unit: text(item, 'unit', { max: 40 }),
      quantity: number(item, 'quantity', { min: 0.001, max: 999999999, required: true })!,
      unit_price: number(item, 'unit_price', { min: 0, max: 9999999999999 }),
      discount_pct: number(item, 'discount_pct', { min: 0, max: 100 }),
      tax_rate: number(item, 'tax_rate', { min: 0, max: 100 }),
    }
    if (!parsed.product_id && !parsed.product_code && (!parsed.name || parsed.unit_price === undefined)) {
      throw new ApiError(422, 'invalid_data', `items[${index}]: indica product_id o product_code, o bien name y unit_price`)
    }
    return parsed
  })
}

/** POST /v1/invoices: borrador con sus líneas y, si se pide, emitida en la misma transacción. */
export function parseInvoiceInput(body: unknown): InvoiceInput {
  const data = object(body)
  const status = (text(data, 'status', { max: 20 }) ?? 'draft').toLowerCase()
  if (!['draft', 'issued', 'open'].includes(status)) throw new ApiError(422, 'invalid_data', 'status debe ser draft o issued')
  const input: InvoiceInput = {
    number: text(data, 'number', { max: 40 }),
    status: status === 'draft' ? 'draft' : 'issued',
    issue_date: calendarDay(data.issue_date, 'issue_date'),
    due_date: calendarDay(data.due_date, 'due_date'),
    owner_email: email(data, 'owner_email'),
    contact_id: optionalId(data, 'contact_id'),
    company_id: optionalId(data, 'company_id'),
    deal_id: optionalId(data, 'deal_id'),
    notes: text(data, 'notes', { max: 4000 }),
    client_document: text(data, 'client_document', { max: 40 }),
    client_contact_info: text(data, 'client_contact_info', { max: 300 }),
    seller_name: text(data, 'seller_name', { max: 120 }),
    point_of_sale: text(data, 'point_of_sale', { max: 120 }),
    items: parseItems(data),
  }
  if (!input.contact_id && !input.company_id) throw new ApiError(422, 'invalid_data', 'Indica contact_id o company_id (cliente de la factura)')
  if (input.issue_date && input.due_date && input.due_date < input.issue_date) throw new ApiError(422, 'invalid_data', 'due_date no puede ser anterior a issue_date')
  return input
}

// ─── Cotizaciones ─────────────────────────────────────────────────────────────

export type QuoteInput = {
  title: string
  /** draft (borrador) o sent (enviada; dispara quote.sent, el correo no lo manda la API). */
  status: 'draft' | 'sent'
  issue_date?: string
  expires_on?: string
  owner_email?: string
  contact_id?: string
  company_id?: string
  deal_id?: string
  terms?: string
  notes?: string
  items: InvoiceItemInput[]
}

/** POST /v1/quotes: borrador con sus líneas (el número lo asigna el CRM) y, si se pide, marcada como enviada. */
export function parseQuoteInput(body: unknown): QuoteInput {
  const data = object(body)
  const status = (text(data, 'status', { max: 20 }) ?? 'draft').toLowerCase()
  if (status !== 'draft' && status !== 'sent') throw new ApiError(422, 'invalid_data', 'status debe ser draft o sent')
  const input: QuoteInput = {
    title: text(data, 'title', { required: true })!,
    status,
    issue_date: calendarDay(data.issue_date, 'issue_date'),
    expires_on: calendarDay(data.expires_on, 'expires_on'),
    owner_email: email(data, 'owner_email'),
    contact_id: optionalId(data, 'contact_id'),
    company_id: optionalId(data, 'company_id'),
    deal_id: optionalId(data, 'deal_id'),
    terms: text(data, 'terms', { max: 4000 }),
    notes: text(data, 'notes', { max: 4000 }),
    items: parseItems(data),
  }
  if (!input.contact_id && !input.company_id) throw new ApiError(422, 'invalid_data', 'Indica contact_id o company_id (cliente de la cotización)')
  if (input.issue_date && input.expires_on && input.expires_on < input.issue_date) throw new ApiError(422, 'invalid_data', 'expires_on no puede ser anterior a issue_date')
  return input
}

// ─── Búsqueda de negocios (filterGroups como en HubSpot) ──────────────────────

const OPERATORS = new Set(['EQ', 'NEQ', 'LT', 'LTE', 'GT', 'GTE', 'BETWEEN', 'IN', 'NOT_IN', 'HAS_PROPERTY', 'NOT_HAS_PROPERTY', 'CONTAINS_TOKEN'])
/** Nombres de HubSpot → propiedad del CRM, para reutilizar las búsquedas de los flujos. */
const DEAL_PROPERTY_ALIASES: Record<string, string> = {
  hs_object_id: 'id', dealname: 'name', dealstage: 'stage_id', stage: 'stage_id', pipeline: 'pipeline_id',
  createdate: 'created_at', hs_lastmodifieddate: 'updated_at',
}

export type DealFilter = { property: string; operator: string; value?: string; high_value?: string; values?: string[] }
export type DealSearch = { filter_groups: { filters: DealFilter[] }[]; limit: number; offset: number }

const scalar = (value: unknown) => (['string', 'number', 'boolean'].includes(typeof value) ? String(value).trim() : undefined)

/**
 * POST /v1/deals/search: los grupos se combinan con O y los filtros de un grupo
 * con Y (máx. 5 grupos de 6 filtros, como HubSpot). Propiedades estándar
 * (id, name, amount, pipeline_id, stage_id, owner_id, created_at, updated_at) o
 * claves de campos personalizados; las fechas aceptan YYYY-MM-DD o milisegundos.
 * `after` (cursor de HubSpot) equivale a offset.
 */
export function parseDealSearch(body: unknown): DealSearch {
  const data = object(body)
  const groups = data.filterGroups ?? data.filter_groups ?? []
  if (!Array.isArray(groups) || groups.length > 5) throw new ApiError(422, 'invalid_data', 'filterGroups debe ser una lista de hasta 5 grupos')
  const filter_groups = groups.map((group, index) => {
    const filters = object(group).filters
    if (!Array.isArray(filters) || !filters.length || filters.length > 6) throw new ApiError(422, 'invalid_data', `filterGroups[${index}] debe tener entre 1 y 6 filtros`)
    return {
      filters: filters.map((raw): DealFilter => {
        const filter = object(raw)
        const name = scalar(filter.propertyName ?? filter.property)
        if (!name || !/^[a-z][a-z0-9_]{0,63}$/.test(name)) throw new ApiError(422, 'invalid_data', 'propertyName inválido')
        const operator = scalar(filter.operator)?.toUpperCase() ?? ''
        if (!OPERATORS.has(operator)) throw new ApiError(422, 'invalid_data', `Operador no admitido: ${operator || '(vacío)'}`)
        const result: DealFilter = { property: DEAL_PROPERTY_ALIASES[name] ?? name, operator }
        if (operator === 'IN' || operator === 'NOT_IN') {
          const values = filter.values
          if (!Array.isArray(values) || !values.length || values.length > 100 || values.some((value) => scalar(value) === undefined)) {
            throw new ApiError(422, 'invalid_data', `${operator} necesita values: una lista de 1 a 100 valores`)
          }
          result.values = values.map((value) => scalar(value)!)
        } else if (operator !== 'HAS_PROPERTY' && operator !== 'NOT_HAS_PROPERTY') {
          result.value = scalar(filter.value)
          if (result.value === undefined || result.value === '') throw new ApiError(422, 'invalid_data', `${operator} necesita value`)
          if (operator === 'BETWEEN') {
            result.high_value = scalar(filter.highValue ?? filter.high_value)
            if (!result.high_value) throw new ApiError(422, 'invalid_data', 'BETWEEN necesita value y highValue')
          }
        }
        return result
      }),
    }
  })
  const limit = data.limit === undefined ? 50 : Number(data.limit)
  const offset = Number(data.after ?? data.offset ?? 0)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0) {
    throw new ApiError(422, 'invalid_data', 'limit debe estar entre 1 y 100 y after/offset ser mayor o igual a 0')
  }
  return { filter_groups, limit, offset }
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

import { supabase } from './supabase'

/** Objetos con los eventos de HubSpot (creation, deletion, restore, propertyChange…). */
export type WebhookObject = 'contact' | 'company' | 'deal' | 'product'

/**
 * Catálogo de eventos de los webhooks, agrupado para la interfaz. Mismos tipos
 * de suscripción que HubSpot, más los propios de etapas, facturas y tareas.
 * Réplica de oblicua_private.webhook_event_types (migración 20261113090000_webhooks_hubspot_events.sql).
 */
export const WEBHOOK_EVENT_GROUPS: { label: string; object?: WebhookObject; events: { value: string; label: string }[] }[] = [
  { label: 'Contactos', object: 'contact', events: [
    { value: 'contact.creation', label: 'Contacto creado' }, { value: 'contact.propertyChange', label: 'Cambio de propiedad del contacto' },
    { value: 'contact.associationChange', label: 'Cambio de asociación del contacto' },
    { value: 'contact.deletion', label: 'Contacto archivado' }, { value: 'contact.restore', label: 'Contacto restaurado' },
  ] },
  { label: 'Empresas', object: 'company', events: [
    { value: 'company.creation', label: 'Empresa creada' }, { value: 'company.propertyChange', label: 'Cambio de propiedad de la empresa' },
    { value: 'company.associationChange', label: 'Cambio de asociación de la empresa' },
    { value: 'company.deletion', label: 'Empresa archivada' }, { value: 'company.restore', label: 'Empresa restaurada' },
  ] },
  { label: 'Negocios', object: 'deal', events: [
    { value: 'deal.creation', label: 'Negocio creado' }, { value: 'deal.propertyChange', label: 'Cambio de propiedad del negocio' },
    { value: 'deal.associationChange', label: 'Cambio de asociación del negocio' },
    { value: 'deal.deletion', label: 'Negocio archivado' }, { value: 'deal.restore', label: 'Negocio restaurado' },
    { value: 'deal.stage_changed', label: 'Cambio de etapa' }, { value: 'deal.won', label: 'Negocio ganado' }, { value: 'deal.lost', label: 'Negocio perdido' },
  ] },
  { label: 'Productos', object: 'product', events: [
    { value: 'product.creation', label: 'Producto creado' }, { value: 'product.propertyChange', label: 'Cambio de propiedad del producto' },
    { value: 'product.deletion', label: 'Producto archivado' }, { value: 'product.restore', label: 'Producto restaurado' },
  ] },
  { label: 'Facturas', events: [
    { value: 'invoice.issued', label: 'Factura emitida' }, { value: 'invoice.paid', label: 'Factura pagada' }, { value: 'invoice.cancelled', label: 'Factura anulada' },
  ] },
  { label: 'Cotizaciones', events: [
    { value: 'quote.sent', label: 'Cotización enviada' }, { value: 'quote.accepted', label: 'Cotización aceptada' }, { value: 'quote.rejected', label: 'Cotización rechazada' },
  ] },
  { label: 'Tareas', events: [{ value: 'task.created', label: 'Tarea creada' }, { value: 'task.completed', label: 'Tarea terminada' }] },
]

export const WEBHOOK_EVENT_LABELS: Record<string, string> = {
  'webhook.test': 'Evento de prueba',
  ...Object.fromEntries(WEBHOOK_EVENT_GROUPS.flatMap((group) => group.events.map((event) => [event.value, event.label]))),
}

/**
 * Propiedades estándar que disparan `<objeto>.propertyChange` (réplica de los
 * argumentos de los triggers *_webhooks). Los campos personalizados se
 * suscriben por su clave.
 */
export const WEBHOOK_STANDARD_PROPERTIES: Record<WebhookObject, { value: string; label: string }[]> = {
  contact: [
    { value: 'first_name', label: 'Nombre' }, { value: 'last_name', label: 'Apellido' }, { value: 'email', label: 'Correo' },
    { value: 'phone', label: 'Teléfono' }, { value: 'owner_id', label: 'Propietario' },
  ],
  company: [{ value: 'name', label: 'Nombre' }, { value: 'domain', label: 'Dominio' }, { value: 'owner_id', label: 'Propietario' }],
  deal: [
    { value: 'name', label: 'Nombre' }, { value: 'amount', label: 'Valor' }, { value: 'pipeline_id', label: 'Pipeline' },
    { value: 'stage_id', label: 'Etapa' }, { value: 'owner_id', label: 'Propietario' },
  ],
  product: [
    { value: 'name', label: 'Nombre' }, { value: 'code', label: 'Código' }, { value: 'description', label: 'Descripción' },
    { value: 'unit', label: 'Unidad' }, { value: 'unit_price', label: 'Precio unitario' }, { value: 'tax_rate', label: 'IVA' },
    { value: 'is_active', label: 'Activo' },
  ],
}

/** Permisos de las llaves (réplica de oblicua_private.api_scopes). */
export const API_SCOPES: { value: string; label: string }[] = [
  { value: 'contacts:read', label: 'Leer contactos' },
  { value: 'contacts:write', label: 'Crear y actualizar contactos' },
  { value: 'deals:read', label: 'Leer y buscar negocios, pipelines y adjuntos' },
  { value: 'deals:write', label: 'Crear y mover negocios' },
  { value: 'notes:write', label: 'Registrar notas' },
  { value: 'tasks:write', label: 'Crear tareas' },
  { value: 'invoices:read', label: 'Leer facturas y productos' },
  { value: 'invoices:write', label: 'Registrar facturas' },
  { value: 'quotes:read', label: 'Leer cotizaciones' },
  { value: 'quotes:write', label: 'Crear cotizaciones' },
]

/** URL base de la API para los servicios externos. */
export const API_BASE_URL = `${__SUPABASE_URL__}/functions/v1/crm-api/v1`

/** `properties`: '<objeto>.<propiedad>' suscritas a propertyChange (p. ej. 'deal.amount', 'contact.documento'). */
export type WebhookEndpoint = { id: string; name: string; url: string; events: string[]; properties: string[]; active: boolean; createdAt: string }
export type DeliveryStatus = 'pending' | 'success' | 'failed'
export type WebhookDelivery = {
  id: string; endpointId: string; event: string; status: DeliveryStatus; attempts: number
  nextAttemptAt: string; lastAttemptAt?: string; responseStatus?: number; responseBody?: string; error?: string
  durationMs?: number; deliveredAt?: string; createdAt: string; payload?: unknown
}
export type ApiKey = { id: string; name: string; prefix: string; scopes: string[]; lastUsedAt?: string; createdAt: string; createdBy: string; revokedAt?: string }
export type ApiRequest = { id: string; apiKeyId: string; method: string; path: string; status: number; error?: string; durationMs?: number; createdAt: string }

/** Mensaje legible para los errores de la base en integraciones. */
export function integrationErrorMessage(cause: unknown): string {
  const error = cause as { code?: string; message?: string }
  const message = error?.message ?? ''
  if (error?.code === '42501') return 'Solo los administradores de la cuenta administran las integraciones.'
  if (error?.code === '23505') return 'Ya existe un destino con ese nombre.'
  if (error?.code === '23514') return 'Revisa los datos: la URL debe empezar por https://, hay que elegir al menos un evento y cada cambio de propiedad necesita al menos una propiedad.'
  if (message.includes('Solo se reintentan')) return 'Solo se reintentan envíos fallidos de destinos activos.'
  if (message.includes('desactivado')) return 'El destino está desactivado.'
  return 'No se pudo completar la acción. Revisa la conexión.'
}

// El secreto no se lee con SELECT (sin permiso de columna): se revela con webhook_endpoint_secret.
const ENDPOINT_COLUMNS = 'id,name,url,events,properties,is_active,created_at'
type EndpointRow = { id: string; name: string; url: string; events: string[]; properties: string[]; is_active: boolean; created_at: string }
const endpointFromRow = (row: EndpointRow): WebhookEndpoint => ({
  id: row.id, name: row.name, url: row.url, events: row.events, properties: row.properties, active: row.is_active, createdAt: row.created_at,
})

export async function loadEndpoints() {
  const { data, error } = await supabase.from('webhook_endpoints').select(ENDPOINT_COLUMNS).is('deleted_at', null).order('created_at')
  if (error) throw error
  return (data as EndpointRow[]).map(endpointFromRow)
}

export type EndpointInput = Pick<WebhookEndpoint, 'name' | 'url' | 'events' | 'properties' | 'active'>

export async function createEndpoint(organizationId: string, userId: string, input: EndpointInput) {
  const { data, error } = await supabase.from('webhook_endpoints').insert({
    organization_id: organizationId, created_by: userId, name: input.name.trim(), url: input.url.trim(), events: input.events,
    properties: input.properties, is_active: input.active,
  }).select(ENDPOINT_COLUMNS).single()
  if (error) throw error
  return endpointFromRow(data as EndpointRow)
}

export async function updateEndpoint(id: string, input: EndpointInput) {
  const { data, error } = await supabase.from('webhook_endpoints')
    .update({ name: input.name.trim(), url: input.url.trim(), events: input.events, properties: input.properties, is_active: input.active })
    .eq('id', id).select(ENDPOINT_COLUMNS).single()
  if (error) throw error
  return endpointFromRow(data as EndpointRow)
}

/** Eliminar es borrado lógico; sus envíos pendientes se cierran como fallidos. */
export async function archiveEndpoint(id: string, userId: string) {
  const { error } = await supabase.from('webhook_endpoints').update({ deleted_at: new Date().toISOString(), deleted_by: userId }).eq('id', id)
  if (error) throw error
}

async function rpc<T>(name: string, args: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw error
  return data as T
}

export const revealSecret = (id: string) => rpc<string>('webhook_endpoint_secret', { p_endpoint_id: id })
export const rotateSecret = (id: string) => rpc<string>('rotate_webhook_secret', { p_endpoint_id: id })
export const sendTest = (id: string) => rpc<string>('send_webhook_test', { p_endpoint_id: id })
export const retryDelivery = (id: string) => rpc<null>('retry_webhook_delivery', { p_delivery_id: id })

type DeliveryRow = {
  id: string; endpoint_id: string; event: string; status: DeliveryStatus; attempts: number; next_attempt_at: string
  last_attempt_at: string | null; response_status: number | null; response_body: string | null; error: string | null
  duration_ms: number | null; delivered_at: string | null; created_at: string; payload: unknown
}

/** Registro de envíos, del más reciente al más viejo. */
export async function loadDeliveries(filter: { status?: DeliveryStatus; endpointId?: string }, offset: number, limit: number) {
  let query = supabase.from('webhook_deliveries')
    .select('id,endpoint_id,event,status,attempts,next_attempt_at,last_attempt_at,response_status,response_body,error,duration_ms,delivered_at,created_at,payload', { count: 'exact' })
  if (filter.status) query = query.eq('status', filter.status)
  if (filter.endpointId) query = query.eq('endpoint_id', filter.endpointId)
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(offset, offset + limit - 1)
  if (error) throw error
  return {
    total: count ?? 0,
    rows: (data as DeliveryRow[]).map((row): WebhookDelivery => ({
      id: row.id, endpointId: row.endpoint_id, event: row.event, status: row.status, attempts: row.attempts, nextAttemptAt: row.next_attempt_at,
      lastAttemptAt: row.last_attempt_at ?? undefined, responseStatus: row.response_status ?? undefined, responseBody: row.response_body ?? undefined,
      error: row.error ?? undefined, durationMs: row.duration_ms ?? undefined, deliveredAt: row.delivered_at ?? undefined, createdAt: row.created_at,
      payload: row.payload ?? undefined,
    })),
  }
}

type ApiKeyRow = { id: string; name: string; prefix: string; scopes: string[]; last_used_at: string | null; created_at: string; created_by: string; deleted_at: string | null }

export async function loadApiKeys() {
  const { data, error } = await supabase.from('api_keys').select('id,name,prefix,scopes,last_used_at,created_at,created_by,deleted_at').order('created_at', { ascending: false })
  if (error) throw error
  return (data as ApiKeyRow[]).map((row): ApiKey => ({
    id: row.id, name: row.name, prefix: row.prefix, scopes: row.scopes, lastUsedAt: row.last_used_at ?? undefined,
    createdAt: row.created_at, createdBy: row.created_by, revokedAt: row.deleted_at ?? undefined,
  }))
}

/** Crea la llave; la llave completa solo se devuelve esta vez. */
export async function createApiKey(name: string, scopes: string[]) {
  const [row] = await rpc<{ id: string; prefix: string; api_key: string }[]>('create_api_key', { p_name: name.trim(), p_scopes: scopes })
  return { id: row.id, prefix: row.prefix, apiKey: row.api_key }
}

export async function revokeApiKey(id: string, userId: string) {
  const { error } = await supabase.from('api_keys').update({ deleted_at: new Date().toISOString(), deleted_by: userId }).eq('id', id)
  if (error) throw error
}

type ApiRequestRow = { id: string; api_key_id: string; method: string; path: string; status: number; error: string | null; duration_ms: number | null; created_at: string }

export async function loadApiRequests(offset: number, limit: number) {
  const { data, error, count } = await supabase.from('api_request_log')
    .select('id,api_key_id,method,path,status,error,duration_ms,created_at', { count: 'exact' })
    .order('created_at', { ascending: false }).range(offset, offset + limit - 1)
  if (error) throw error
  return {
    total: count ?? 0,
    rows: (data as ApiRequestRow[]).map((row): ApiRequest => ({
      id: row.id, apiKeyId: row.api_key_id, method: row.method, path: row.path, status: row.status,
      error: row.error ?? undefined, durationMs: row.duration_ms ?? undefined, createdAt: row.created_at,
    })),
  }
}

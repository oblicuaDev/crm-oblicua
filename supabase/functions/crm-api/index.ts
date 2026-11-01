// API REST del CRM para servicios externos (formularios, plataformas de pago,
// automatizaciones). Se autentica con una llave de la cuenta
// (Authorization: Bearer ocrm_…), creada en Configuración → Webhooks y API;
// se despliega con verify_jwt = false porque no hay sesión de usuario.
//
// Todo se limita a la cuenta de la llave y a sus permisos (scopes). Las
// escrituras son funciones de la base (integration_*), una transacción cada una,
// a nombre de quien creó la llave. Cada petición queda en api_request_log.
// Referencia de rutas y errores: docs/webhooks-api.md.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.49.4'
import {
  ApiError, ROUTE_SCOPES, apiErrorFromDatabase, matchRoute, pageParams, parseContactInput, parseContactPatch, parseDealInput, parseDealSearch,
  parseInvoiceInput, parseNoteInput, parseQuoteInput, parseTaskInput, type ApiRoute,
} from '../_shared/integrations.ts'

/** Vigencia de los enlaces firmados de los adjuntos (segundos): 1 hora por defecto, hasta 7 días con ?expires_in=. */
const ATTACHMENT_URL_TTL = 3600
const ATTACHMENT_URL_MAX_TTL = 7 * 24 * 3600

type KeyContext = { api_key_id: string; organization_id: string; user_id: string; scopes: string[] }

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function env(name: string) {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Falta el secreto ${name}`)
  return value
}

/** Lanza el error de la base como respuesta de la API. */
function check<T>(result: { data: T; error: { code?: string; message?: string } | null }): T {
  if (result.error) throw apiErrorFromDatabase(result.error)
  return result.data
}

async function readBody(request: Request) {
  try { return await request.json() } catch { throw new ApiError(400, 'invalid_json', 'El cuerpo debe ser JSON válido') }
}

/** Registros completos (misma forma que el `data` de los webhooks), en el orden de los ids. */
async function objects(admin: SupabaseClient, key: KeyContext, type: string, ids: string[]) {
  if (!ids.length) return []
  return check(await admin.rpc('integration_objects', { p_organization_id: key.organization_id, p_object_type: type, p_ids: ids })) as unknown[]
}

async function one(admin: SupabaseClient, key: KeyContext, type: string, id: string) {
  const [found] = await objects(admin, key, type, [id])
  if (!found) throw new ApiError(404, 'not_found', 'Registro no encontrado')
  return found
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`)

async function handle(admin: SupabaseClient, key: KeyContext, route: ApiRoute, request: Request, url: URL): Promise<[number, unknown]> {
  const org = key.organization_id
  switch (route.name) {
    case 'listContacts': {
      const { limit, offset } = pageParams(url.searchParams)
      let query = admin.from('contacts').select('id', { count: 'exact' }).eq('organization_id', org).is('deleted_at', null)
      const email = url.searchParams.get('email')?.trim()
      if (email) query = query.ilike('email', escapeLike(email))
      const result = await query.order('created_at', { ascending: false }).range(offset, offset + limit - 1)
      const page = check(result) as { id: string }[]
      return [200, { data: await objects(admin, key, 'contact', page.map((row) => row.id)), meta: { limit, offset, total: result.count ?? 0 } }]
    }
    case 'getContact':
      return [200, { data: await one(admin, key, 'contact', route.id) }]
    case 'updateContact': {
      const input = parseContactPatch(await readBody(request))
      return [200, { data: check(await admin.rpc('integration_update_contact', { p_organization_id: org, p_user_id: key.user_id, p_contact_id: route.id, p_input: input })) }]
    }
    case 'createContact': {
      const input = parseContactInput(await readBody(request))
      const [row] = check(await admin.rpc('integration_upsert_contact', { p_organization_id: org, p_user_id: key.user_id, p_input: input })) as { contact: unknown; created: boolean }[]
      return [row.created ? 201 : 200, { data: row.contact, created: row.created }]
    }
    case 'listPipelines': {
      const rows = check(await admin.from('pipelines').select('id,name,position,pipeline_stages(id,name,position,outcome,deleted_at)')
        .eq('organization_id', org).is('deleted_at', null).order('position')) as { id: string; name: string; position: number; pipeline_stages: { id: string; name: string; position: number; outcome: string; deleted_at: string | null }[] }[]
      return [200, {
        data: rows.map((pipeline) => ({
          id: pipeline.id, name: pipeline.name,
          stages: pipeline.pipeline_stages.filter((stage) => !stage.deleted_at).sort((a, b) => a.position - b.position)
            .map((stage) => ({ id: stage.id, name: stage.name, outcome: stage.outcome })),
        })),
      }]
    }
    case 'createDeal': {
      const input = parseDealInput(await readBody(request), false)
      return [201, { data: check(await admin.rpc('integration_create_deal', { p_organization_id: org, p_user_id: key.user_id, p_input: input })) }]
    }
    case 'getDeal':
      return [200, { data: await one(admin, key, 'deal', route.id) }]
    case 'updateDeal': {
      const input = parseDealInput(await readBody(request), true)
      return [200, { data: check(await admin.rpc('integration_update_deal', { p_organization_id: org, p_user_id: key.user_id, p_deal_id: route.id, p_input: input })) }]
    }
    case 'searchDeals': {
      const search = parseDealSearch(await readBody(request))
      const rows = check(await admin.rpc('integration_search_deals', { p_organization_id: org, p_search: search })) as { deal_id: string; total: number }[]
      const total = Number(rows[0]?.total ?? 0)
      const next = search.offset + rows.length < total ? search.offset + rows.length : null
      return [200, {
        data: await objects(admin, key, 'deal', rows.map((row) => row.deal_id)),
        meta: { limit: search.limit, offset: search.offset, total, next_after: next },
      }]
    }
    case 'listDealAttachments': {
      const ttl = url.searchParams.has('expires_in') ? Number(url.searchParams.get('expires_in')) : ATTACHMENT_URL_TTL
      if (!Number.isInteger(ttl) || ttl < 60 || ttl > ATTACHMENT_URL_MAX_TTL) {
        throw new ApiError(422, 'invalid_data', `expires_in debe estar entre 60 y ${ATTACHMENT_URL_MAX_TTL} segundos`)
      }
      const rows = check(await admin.rpc('integration_deal_attachments', { p_organization_id: org, p_deal_id: route.id })) as {
        id: string; file_name: string; mime_type: string; size_bytes: number; storage_path: string; created_at: string; hubspot_property: string | null
      }[]
      const signed = rows.length
        ? check(await admin.storage.from('record-attachments').createSignedUrls(rows.map((row) => row.storage_path), ttl))
        : []
      const urls = new Map(signed.map((item) => [item.path, item.signedUrl]))
      const expires = new Date(Date.now() + ttl * 1000).toISOString()
      return [200, {
        data: rows.map(({ storage_path, ...row }) => ({ ...row, url: urls.get(storage_path) ?? null, url_expires_at: expires })),
      }]
    }
    case 'createNotes': {
      const input = parseNoteInput(await readBody(request))
      return [201, { data: check(await admin.rpc('integration_create_notes', { p_organization_id: org, p_user_id: key.user_id, p_input: input })) }]
    }
    case 'createTask': {
      const input = parseTaskInput(await readBody(request))
      return [201, { data: check(await admin.rpc('integration_create_task', { p_organization_id: org, p_user_id: key.user_id, p_input: input })) }]
    }
    case 'listProducts': {
      const { limit, offset } = pageParams(url.searchParams)
      let query = admin.from('products').select('id', { count: 'exact' }).eq('organization_id', org).is('deleted_at', null)
      const code = url.searchParams.get('code')?.trim()
      if (code) query = query.ilike('code', escapeLike(code))
      if (url.searchParams.get('active') === 'true') query = query.eq('is_active', true)
      const result = await query.order('name').range(offset, offset + limit - 1)
      const page = check(result) as { id: string }[]
      return [200, { data: await objects(admin, key, 'product', page.map((row) => row.id)), meta: { limit, offset, total: result.count ?? 0 } }]
    }
    case 'createInvoice': {
      const input = parseInvoiceInput(await readBody(request))
      return [201, { data: check(await admin.rpc('integration_create_invoice', { p_organization_id: org, p_user_id: key.user_id, p_input: input })) }]
    }
    case 'listInvoices': {
      const { limit, offset } = pageParams(url.searchParams)
      let query = admin.from('invoices').select('id', { count: 'exact' }).eq('organization_id', org).is('deleted_at', null)
      const params = url.searchParams
      if (params.get('number')) query = query.ilike('number', escapeLike(params.get('number')!.trim()))
      if (params.get('status')) query = query.eq('status', params.get('status')!)
      for (const column of ['contact_id', 'company_id', 'deal_id']) if (params.get(column)) query = query.eq(column, params.get(column)!)
      if (params.get('issued_from')) query = query.gte('issue_date', params.get('issued_from')!)
      if (params.get('issued_to')) query = query.lte('issue_date', params.get('issued_to')!)
      const result = await query.order('issue_date', { ascending: false }).order('created_at', { ascending: false }).range(offset, offset + limit - 1)
      const page = check(result) as { id: string }[]
      return [200, { data: await objects(admin, key, 'invoice', page.map((row) => row.id)), meta: { limit, offset, total: result.count ?? 0 } }]
    }
    case 'getInvoice':
      return [200, { data: await one(admin, key, 'invoice', route.id) }]
    case 'createQuote': {
      const input = parseQuoteInput(await readBody(request))
      return [201, { data: check(await admin.rpc('integration_create_quote', { p_organization_id: org, p_user_id: key.user_id, p_input: input })) }]
    }
    case 'listQuotes': {
      const { limit, offset } = pageParams(url.searchParams)
      let query = admin.from('quotes').select('id', { count: 'exact' }).eq('organization_id', org).is('deleted_at', null)
      const params = url.searchParams
      if (params.get('number')) query = query.ilike('number', escapeLike(params.get('number')!.trim()))
      if (params.get('status')) query = query.eq('status', params.get('status')!)
      for (const column of ['contact_id', 'company_id', 'deal_id']) if (params.get(column)) query = query.eq(column, params.get(column)!)
      const result = await query.order('issue_date', { ascending: false }).order('created_at', { ascending: false }).range(offset, offset + limit - 1)
      const page = check(result) as { id: string }[]
      return [200, { data: await objects(admin, key, 'quote', page.map((row) => row.id)), meta: { limit, offset, total: result.count ?? 0 } }]
    }
    case 'getQuote':
      return [200, { data: await one(admin, key, 'quote', route.id) }]
  }
}

Deno.serve(async (request) => {
  const started = Date.now()
  const url = new URL(request.url)
  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
  let key: KeyContext | undefined
  let status = 500
  let body: unknown
  try {
    const token = request.headers.get('Authorization')?.match(/^Bearer\s+(ocrm_[0-9a-f]{8}_[0-9a-f]{48})$/)?.[1]
    if (!token) throw new ApiError(401, 'unauthorized', 'Falta la llave de la API (Authorization: Bearer ocrm_…)')
    const { data, error } = await admin.rpc('authenticate_api_key', { p_key: token })
    if (error) throw new ApiError(500, 'internal_error', 'Error interno')
    key = (data as KeyContext[])[0]
    if (!key) throw new ApiError(401, 'unauthorized', 'Llave inválida o revocada')
    const route = matchRoute(request.method, url.pathname)
    if (!key.scopes.includes(ROUTE_SCOPES[route.name])) throw new ApiError(403, 'forbidden', `La llave no tiene el permiso ${ROUTE_SCOPES[route.name]}`)
    ;[status, body] = await handle(admin, key, route, request, url)
  } catch (cause) {
    const error = cause instanceof ApiError ? cause : new ApiError(500, 'internal_error', 'Error interno')
    if (!(cause instanceof ApiError)) console.error('crm-api', request.method, url.pathname, cause instanceof Error ? cause.message : cause)
    status = error.status
    body = { error: { code: error.code, message: error.message } }
  }
  // Registro de ejecución (sin cuerpos: pueden traer datos personales).
  if (key) {
    const path = url.pathname.slice(url.pathname.indexOf('/crm-api') + '/crm-api'.length) || '/'
    const { error } = await admin.from('api_request_log').insert({
      organization_id: key.organization_id, api_key_id: key.api_key_id, method: request.method, path: path.slice(0, 500), status,
      error: status >= 400 ? (body as { error: { message: string } }).error.message.slice(0, 1000) : null, duration_ms: Date.now() - started,
    })
    if (error) console.error('crm-api: registro', error.message)
  }
  return json(status, body)
})

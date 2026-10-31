// Dispara un flujo de Dapta con el cuerpo que recibiría en producción: el webhook
// del CRM (flujos 1 y 4), la respuesta de Retell (2, 3 y 7) o la llamada de
// «Envío cotizaciones» (8). Los datos salen de un negocio y un contacto reales
// del CRM (GET por la API), para que los nodos que luego consultan o escriben
// en el CRM funcionen. Guía de los flujos: docs/dapta-migracion.md.
//
//   npm run dapta:test -- <prueba> [--deal <id>] [--contact <id>] [--set ruta=valor]… [--ver]
//
// Ojo: el flujo hace lo que haría con un cliente real (llamadas de Retell,
// correos, notas, tareas y facturas en el CRM). Usar un contacto de prueba.
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { loadEnv } from 'vite'

// Etapas del pipeline «Proceso de Visa» (tabla de docs/dapta-migracion.md).
const STAGES = {
  estudio: '2a95713c-441f-53e2-9bd7-8c9b6993acc5',
  cita: 'c4af998c-3ff5-5f78-9cff-9c2d1eb5ce6e',
  aprobada: '6286db96-2905-5fc8-94db-403071f19d11',
}

const TESTS = {
  documentos: { flow: 'VISA_APROBADA', help: 'Flujo 1: el negocio pasa a Cita Consular (llamada de documentos)', build: (ctx) => stageChange(ctx, STAGES.cita) },
  calificacion: { flow: 'VISA_APROBADA', help: 'Flujo 1: el negocio pasa a Visa Aprobada (llamada de calificación)', build: (ctx) => stageChange(ctx, STAGES.aprobada) },
  'recepcion-documentos': { flow: 'RECEPCION_VISA_APROBADA', help: 'Flujo 2: respuesta de Retell de la llamada de documentos', build: (ctx) => visaCall(ctx, STAGES.cita) },
  'recepcion-calificacion': { flow: 'RECEPCION_VISA_APROBADA', help: 'Flujo 2: respuesta de Retell de la llamada de calificación', build: (ctx) => visaCall(ctx, STAGES.aprobada) },
  'recepcion-vigencia': { flow: 'RECEPCION_VIGENCIA', help: 'Flujo 3: respuesta de Retell de la llamada de vencimiento', build: (ctx) => retell(ctx, { deal_id: ctx.deal.id, contact_id: ctx.contact.id }, {}) },
  bienvenida: { flow: 'BIENVENIDA', help: 'Flujo 4: se asocia el contacto al negocio (correo de bienvenida)', build: association },
  'recepcion-llamada': { flow: 'RECEPCION_LLAMADA', help: 'Flujo 7: respuesta de Retell de la primera llamada (lead «Nuevo»; --set …hs_lead_status=Abierto para la otra rama)', build: firstCall },
  cotizacion: { flow: 'COTIZACION', help: 'Flujo 8: envío de una cotización', build: quote },
}

const usage = `Uso: npm run dapta:test -- <prueba> [opciones]

Pruebas:
${Object.entries(TESTS).map(([name, test]) => `  ${name.padEnd(24)} ${test.help}`).join('\n')}

Opciones:
  --deal <id>         Negocio del CRM (por defecto DAPTA_TEST_DEAL_ID)
  --contact <id>      Contacto del CRM (por defecto DAPTA_TEST_CONTACT_ID o el primero del negocio)
  --set ruta=valor    Cambia un valor del cuerpo, p. ej. --set call.call_analysis.custom_analysis_data.calificacion_del_servicio=3
                      («null», «true», «false» y números se envían con su tipo). Se puede repetir
  --ver               Solo muestra el cuerpo, sin enviarlo

Variables en .env.local: CRM_API_KEY (llave ocrm_ con contacts:read y deals:read),
DAPTA_URL_<FLUJO> (URL del flujo con su ?x-api-key=; flujos: ${[...new Set(Object.values(TESTS).map((test) => test.flow))].join(', ')}),
y opcionales CRM_API_URL, DAPTA_TEST_DEAL_ID, DAPTA_TEST_CONTACT_ID.`

function fail(message) {
  console.error(message)
  process.exit(1)
}

// Sobre de webhook-dispatch: mismos campos de primer nivel que HubSpot.
function envelope(event, objectId, data, extra) {
  const now = new Date()
  return { id: randomUUID(), event, created_at: now.toISOString(), occurredAt: now.getTime(), objectId, data, ...extra }
}

function stageChange({ deal }, stageId) {
  const data = { ...deal, stage: { ...deal.stage, id: stageId } }
  return envelope('deal.propertyChange', deal.id, data, { propertyName: 'stage_id', propertyValue: stageId, previousValue: deal.stage?.id ?? null })
}

function association({ deal, contact }) {
  return envelope('deal.associationChange', deal.id, deal, {
    associationType: 'DEAL_TO_CONTACT', fromObjectId: deal.id, toObjectId: contact.id, associationRemoved: false, isPrimaryAssociation: false,
  })
}

// Retell → Dapta: los flujos leen la llamada en «call» y el estado en «data».
function retell({ contact }, variables, analysis) {
  const call = {
    call_id: `prueba_${randomUUID()}`,
    call_status: 'ended',
    to_number: contact.phone,
    start_timestamp: Date.now() - 120_000,
    end_timestamp: Date.now(),
    disconnection_reason: 'user_hangup',
    recording_url: 'https://example.com/grabacion-de-prueba.wav',
    dynamic_variables: variables,
    call_analysis: { call_summary: 'Llamada de prueba enviada desde npm run dapta:test.', call_successful: true, custom_analysis_data: analysis },
  }
  return { event: 'call_analyzed', call, data: { call_status: 'ended', call } }
}

function visaCall(ctx, stageId) {
  return retell(ctx, { deal_id: ctx.deal.id, contact_id: ctx.contact.id, deal_stage: stageId }, { calificacion_del_servicio: '5' })
}

function firstCall(ctx) {
  const { deal, contact } = ctx
  return retell(ctx, {
    record_id: contact.id,
    hs_lead_status: 'Nuevo',
    contact_name: [contact.first_name, contact.last_name].filter(Boolean).join(' '),
  }, {
    correo_capturado: contact.email ?? '',
    pais_interes: deal.custom_fields?.pais_del_tramite ?? 'Estados Unidos',
    tipo_visa: deal.custom_fields?.tipo_de_visa_servicio ?? 'VISA DE TURISMO',
  })
}

function quote({ contact }) {
  return {
    destinatario: contact.email,
    asunto: 'Cotización de prueba',
    cuerpoHtml: '<p>Cotización de prueba enviada desde npm run dapta:test.</p>',
    contactId: contact.id,
    ownerEmail: contact.owner?.email ?? null,
  }
}

function parseValue(text) {
  if (text === 'null') return null
  if (text === 'true' || text === 'false') return text === 'true'
  if (text !== '' && !Number.isNaN(Number(text))) return Number(text)
  return text
}

function setPath(target, path, value) {
  const keys = path.split('.')
  let node = target
  for (const key of keys.slice(0, -1)) node = node[key] ??= {}
  node[keys.at(-1)] = value
}

async function crm(baseUrl, apiKey, path) {
  const response = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15000) })
  const body = await response.json().catch(() => null)
  if (!response.ok) fail(`CRM ${path}: HTTP ${response.status} ${body?.error?.message ?? ''}`)
  return body.data
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { deal: { type: 'string' }, contact: { type: 'string' }, set: { type: 'string', multiple: true }, ver: { type: 'boolean' } },
})
const test = TESTS[positionals[0]]
if (!test) fail(usage)

const env = loadEnv('development', process.cwd(), ['CRM_', 'DAPTA_', 'SUPABASE_URL'])
const apiKey = env.CRM_API_KEY?.trim()
const apiUrl = (env.CRM_API_URL?.trim() || (env.SUPABASE_URL && `${new URL(env.SUPABASE_URL).origin}/functions/v1/crm-api/v1`) || '').replace(/\/+$/, '')
const flowUrl = env[`DAPTA_URL_${test.flow}`]?.trim()
const dealId = values.deal || env.DAPTA_TEST_DEAL_ID?.trim()
if (!apiKey || !apiUrl) fail('Completa CRM_API_KEY (y SUPABASE_URL o CRM_API_URL) en .env.local.')
if (!flowUrl && !values.ver) fail(`Completa DAPTA_URL_${test.flow} en .env.local con la URL del flujo en Dapta.`)
if (!dealId) fail('Indica el negocio de prueba con --deal <id> o DAPTA_TEST_DEAL_ID en .env.local.')

const deal = await crm(apiUrl, apiKey, `/deals/${encodeURIComponent(dealId)}`)
const contactId = values.contact || env.DAPTA_TEST_CONTACT_ID?.trim() || deal.contact_ids?.[0]
if (!contactId) fail('El negocio no tiene contacto: indica uno con --contact <id>.')
const contact = await crm(apiUrl, apiKey, `/contacts/${encodeURIComponent(contactId)}`)

const body = test.build({ deal, contact })
for (const assignment of values.set ?? []) {
  const at = assignment.indexOf('=')
  if (at < 1) fail(`--set espera ruta=valor: ${assignment}`)
  setPath(body, assignment.slice(0, at), parseValue(assignment.slice(at + 1)))
}

console.log(`Negocio: ${deal.name} (${deal.id}) · etapa ${deal.stage?.name ?? '—'}`)
console.log(`Contacto: ${[contact.first_name, contact.last_name].filter(Boolean).join(' ')} · ${contact.email ?? 'sin correo'} · ${contact.phone ?? 'sin teléfono'}`)
console.log(JSON.stringify(body, null, 2))
if (values.ver) process.exit(0)

const headers = { 'Content-Type': 'application/json' }
if (body.event && body.objectId) Object.assign(headers, { 'User-Agent': 'OblicuaCRM-Webhooks/1.0', 'X-Oblicua-Event': body.event })
const response = await fetch(flowUrl, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) })
console.log(`\nDapta (${test.flow}): HTTP ${response.status}`)
console.log((await response.text()).slice(0, 2000))
if (!response.ok) process.exitCode = 1

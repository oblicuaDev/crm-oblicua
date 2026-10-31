// Transforma la descarga de HubSpot (.import/raw/) al modelo del CRM sin usar la red ni la base.
// Genera en .import/carga/ un CSV por tabla de staging (lo carga load.sql), el archivo
// histórico con cada registro de origen, los ajustes hechos y un reporte.
//
// Regla general: ningún dato se pierde. Lo que no cumple una restricción del CRM se
// completa o se recorta dejando el valor original en hubspot_archive.adjustments, y lo
// que no tiene destino (p. ej. notas sin asociación) queda en hubspot_archive.records.
// Los IDs son UUID v5 del ID de HubSpot: repetir la carga no duplica registros.
// Los IDs dependen de la empresa destino: la salida solo sirve para cargar en esa empresa.
// Uso: `npm run hubspot:transform -- --org <uuid de la empresa>` (después de hubspot:files y hubspot:compress).
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { DECISIONS, FILE_LIMIT_BYTES, uuidFor } from './shared.mjs'

const OUT_DIR = '.import'
const RAW_DIR = `${OUT_DIR}/raw`
const FILES_DIR = `${OUT_DIR}/archivos`
const COMPRESSED_DIR = `${OUT_DIR}/archivos-comprimidos`
const LOAD_DIR = `${OUT_DIR}/carga`

const MAX_BODY = 19900
const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'pdf', 'zip', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'])
const MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf',
  zip: 'application/zip', doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}
// Mismas expresiones que las restricciones de la base (supabase/migrations).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DOMAIN_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const FREE_DOMAIN_RE = new RegExp('^(gmail|googlemail|yahoo|ymail|rocketmail|hotmail|outlook|live|msn|passport'
  + '|icloud|me|mac|aol|aim|proton|protonmail|pm|tutanota|tuta|gmx|mail|email|inbox|web'
  + '|yandex|ya|zohomail|qq|163|126|sina|naver|daum|hanmail|rediffmail|fastmail|hey|hushmail'
  + '|lycos|rambler|seznam|libero|virgilio|wanadoo|laposte|t-online|freenet|uol|bol'
  + ')\\.[a-z]{2,6}(\\.[a-z]{2})?$')
const FREE_DOMAINS = new Set(['une.net.co', 'etb.net.co', 'emcali.net.co', 'epm.net.co', 'telmex.net.co',
  'cable.net.co', 'colomsat.net.co', 'prodigy.net.mx', 'terra.com.br', 'terra.com.co'])
// Propiedades de HubSpot que guardan archivos: cada archivo es un adjunto del registro,
// enlazado al campo de tipo «Archivos» con la misma clave (p. ej. la «Carpeta digital»).
const FILE_PROPERTIES = {
  contacts: ['foto_del_pasaporte'],
  deals: ['archivo_asesoria_premium', 'comprobante_de_pago', 'formularios_del_pais', 'otros_documentos', 'soporte_pago_aranceles'],
}
const LIFECYCLE = {
  subscriber: 'Suscriptor', lead: 'Lead', marketingqualifiedlead: 'Lead calificado por marketing',
  salesqualifiedlead: 'Lead calificado por ventas', opportunity: 'Oportunidad', customer: 'Cliente',
  evangelist: 'Promotor', other: 'Otro',
}
const LEAD_STATUS = {
  NEW: 'Nuevo', OPEN: 'Abierto', IN_PROGRESS: 'En curso', OPEN_DEAL: 'Negocio abierto', UNQUALIFIED: 'No calificado',
  ATTEMPTED_TO_CONTACT: 'Intento de contacto', CONNECTED: 'Conectado', BAD_TIMING: 'Mal momento',
}
const TASK_PRIORITY = { HIGH: 'Alta', MEDIUM: 'Media', LOW: 'Baja', NONE: 'Ninguna' }
const DEAL_TYPE = { newbusiness: 'Cliente nuevo', existingbusiness: 'Cliente existente' }
const DEAL_PRIORITY = { high: 'Alta', medium: 'Media', low: 'Baja' }
// Solo administradores: el CRM los oculta al resto y no salen en API, webhooks ni búsqueda.
const ADMIN_ONLY_PROPERTIES = new Set(['contrasena_del_cliente'])
// Caja de la ficha donde va un campo nuevo (si el CRM ya lo tiene, se respeta el suyo).
const FIELD_GROUPS = { contact: 'Datos Visa Fácil', company: 'Datos Visa Fácil', deal: 'Datos Visa Fácil' }

const org = process.argv[process.argv.indexOf('--org') + 1]
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org ?? '')) {
  console.error('Uso: npm run hubspot:transform -- --org <uuid de la empresa destino>')
  process.exit(1)
}
const idFor = (kind, id) => uuidFor(`${org.toLowerCase()}:${kind}`, id)

const blank = (value) => value == null || String(value).trim() === ''
const clean = (value) => (blank(value) ? '' : String(value).trim())
const fmt = (n) => n.toLocaleString('es-CO')

const bogota = new Intl.DateTimeFormat('en-CA', {
  timeZone: DECISIONS.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
function localParts(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const parts = Object.fromEntries(bogota.formatToParts(date).map((part) => [part.type, part.value]))
  return parts
}
// Fecha local (Bogotá) de un instante de HubSpot; las propiedades de tipo fecha vienen a medianoche UTC
// y se toman tal cual para no correrlas un día.
const localDate = (value) => {
  const parts = !blank(value) && localParts(value)
  return parts ? `${parts.year}-${parts.month}-${parts.day}` : null
}
const localDateTime = (value) => {
  const parts = !blank(value) && localParts(value)
  return parts ? `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}` : null
}
const isoOrNull = (value) => {
  if (blank(value)) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}
const normalizeName = (value) => clean(value).normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/\s+/g, ' ')
const escapeHtml = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
// Texto enriquecido de HubSpot a texto plano: cada párrafo o salto queda en su propia línea.
const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const htmlToText = (value) => clean(value)
  .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
  .replace(/<\/?[a-z][a-z0-9]*(\s[^>]*)?\/?>/gi, '')
  .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entity, code) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? entity
    return String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1)))
  })
  .split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n')

// Corta un texto largo en partes que caben en la base, sin partir una etiqueta HTML.
function splitBody(text) {
  const parts = []
  let rest = text
  while (rest.length > MAX_BODY) {
    let cut = MAX_BODY
    const open = rest.lastIndexOf('<', cut)
    if (open > MAX_BODY - 2000 && rest.indexOf('>', open) >= cut) cut = open
    parts.push(rest.slice(0, cut))
    rest = rest.slice(cut)
  }
  parts.push(rest)
  return parts
}

// ---------------------------------------------------------------- escritura
// CSV para COPY de Postgres: vacío sin comillas es NULL y "" es texto vacío.
const pgCell = (value) => {
  if (value == null) return ''
  if (Array.isArray(value)) value = `{${value.join(',')}}`
  else if (typeof value === 'object') value = JSON.stringify(value)
  const text = String(value)
  return text === '' || /[",\r\n\\]/.test(text) || text.trim() !== text ? `"${text.replaceAll('"', '""')}"` : text
}

class Table {
  constructor(name, columns) {
    this.name = name
    this.columns = columns
    this.rows = 0
    this.stream = createWriteStream(`${LOAD_DIR}/${name}.csv`)
    this.stream.write(`${columns.join(',')}\n`)
  }

  async add(row) {
    this.rows++
    const line = `${this.columns.map((column) => pgCell(row[column])).join(',')}\n`
    if (!this.stream.write(line)) await once(this.stream, 'drain')
  }

  async close() {
    this.stream.end()
    await once(this.stream, 'finish')
  }
}

async function* records(object) {
  const lines = createInterface({ input: createReadStream(`${RAW_DIR}/${object}.jsonl`), crlfDelay: Infinity })
  for await (const line of lines) if (line) yield JSON.parse(line)
}
async function* optionalRecords(object) {
  try {
    await readFile(`${RAW_DIR}/${object}.done`)
  } catch {
    return
  }
  yield* records(object)
}
async function readAll(object) {
  const result = []
  try {
    for await (const record of records(object)) result.push(record)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  return result
}
function readCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === ',') { row.push(cell); cell = '' }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += char
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  const [header, ...body] = rows
  return body.filter((r) => r.length === header.length).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])))
}

// ---------------------------------------------------------------- contexto
const inventory = JSON.parse(await readFile(`${OUT_DIR}/hubspot-inventory.json`, 'utf8'))
const owners = new Map((Array.isArray(inventory.owners) ? inventory.owners : []).map((owner) => [String(owner.id), owner]))
// Correos de HubSpot que pertenecen a la misma persona (p. ej. Gmail y corporativo): se asignan
// al usuario del CRM de la primera columna de .import/usuarios-a-crear.csv.
const userAliases = new Map()
try {
  for (const row of readCsv((await readFile(`${OUT_DIR}/usuarios-a-crear.csv`, 'utf8')).replace(/^﻿/, ''))) {
    const [main, , others] = Object.values(row)
    for (const alias of String(others ?? '').split(';').map((e) => e.trim().toLowerCase()).filter(Boolean)) userAliases.set(alias, main.trim().toLowerCase())
  }
} catch {
  console.warn('Sin .import/usuarios-a-crear.csv: cada correo de HubSpot se asigna por separado.')
}
const crmUser = (email) => (blank(email) ? null : userAliases.get(email.trim().toLowerCase()) ?? email.trim().toLowerCase())
const ownerEmail = (id) => (blank(id) ? null : crmUser(owners.get(String(id))?.email))
const ownerLabel = (id) => {
  const owner = !blank(id) && owners.get(String(id))
  if (!owner) return blank(id) ? '' : `Propietario ${id} (no existe en HubSpot)`
  return `${[owner.firstName, owner.lastName].filter(Boolean).join(' ')} <${owner.email}>${owner.archived ? ' (archivado)' : ''}`
}

await rm(LOAD_DIR, { recursive: true, force: true })
await mkdir(LOAD_DIR, { recursive: true })

const T = {
  customFields: new Table('custom_fields', ['id', 'object_type', 'field_key', 'label', 'field_type', 'options', 'description',
    'group_name', 'admin_only']),
  contacts: new Table('contacts', ['id', 'hubspot_id', 'first_name', 'last_name', 'email', 'phone', 'owner_email', 'created_at', 'updated_at']),
  companies: new Table('companies', ['id', 'hubspot_id', 'name', 'domain', 'owner_email', 'created_at', 'updated_at']),
  values: new Table('custom_values', ['object_type', 'record_id', 'field_key', 'value']),
  contactCompanies: new Table('contact_companies', ['contact_id', 'company_id', 'created_at']),
  pipelines: new Table('pipelines', ['id', 'name', 'position']),
  stages: new Table('pipeline_stages', ['id', 'pipeline_id', 'name', 'position', 'outcome']),
  deals: new Table('deals', ['id', 'hubspot_id', 'name', 'amount', 'pipeline_id', 'stage_id', 'owner_email', 'created_at', 'updated_at']),
  dealContacts: new Table('deal_contacts', ['deal_id', 'contact_id', 'created_at']),
  dealCompanies: new Table('deal_companies', ['deal_id', 'company_id', 'created_at']),
  activities: new Table('activities', ['id', 'hubspot_object', 'hubspot_id', 'activity_type', 'contact_id', 'company_id', 'deal_id',
    'title', 'body_html', 'occurred_at', 'call_direction', 'participant_contact_ids', 'owner_email', 'created_at']),
  taskTypes: new Table('task_types', ['type_key', 'name', 'system_key']),
  tasks: new Table('tasks', ['id', 'hubspot_id', 'title', 'description', 'type_key', 'status', 'due_at', 'completed_at',
    'owner_email', 'created_at', 'updated_at']),
  taskLinks: new Table('task_links', ['task_id', 'record_type', 'record_id', 'created_at']),
  products: new Table('products', ['id', 'hubspot_id', 'name', 'code', 'description', 'unit_price', 'tax_rate', 'created_at', 'updated_at']),
  invoices: new Table('invoices', ['id', 'hubspot_id', 'number', 'status', 'issue_date', 'due_date', 'paid_on', 'owner_email',
    'contact_id', 'company_id', 'notes', 'client_document', 'client_contact_info', 'seller_name', 'point_of_sale', 'created_at', 'updated_at']),
  invoiceItems: new Table('invoice_items', ['id', 'hubspot_id', 'invoice_id', 'product_id', 'position', 'name', 'description',
    'quantity', 'unit_price', 'discount_pct', 'tax_rate', 'created_at']),
  attachments: new Table('attachments', ['id', 'file_id', 'contact_id', 'company_id', 'deal_id', 'activity_id', 'bucket',
    'object_path', 'file_name', 'mime_type', 'size_bytes', 'upload_mode', 'source_file', 'owner_email', 'created_at', 'field_key']),
  archive: new Table('archive', ['object_type', 'hubspot_id', 'properties', 'associations', 'crm_table', 'crm_id', 'status', 'reason']),
  adjustments: new Table('adjustments', ['object_type', 'hubspot_id', 'field', 'rule', 'original_value']),
}

const summary = { objects: {}, rules: new Map() }
const tally = (object, key, n = 1) => {
  summary.objects[object] ??= {}
  summary.objects[object][key] = (summary.objects[object][key] ?? 0) + n
}
async function adjust(object, hubspotId, field, rule, original) {
  summary.rules.set(`${object}|${field}|${rule}`, (summary.rules.get(`${object}|${field}|${rule}`) ?? 0) + 1)
  await T.adjustments.add({ object_type: object, hubspot_id: hubspotId, field, rule, original_value: original ?? null })
}
async function archive(object, record, crmTable, crmId, reason = null) {
  await T.archive.add({
    object_type: object, hubspot_id: record.id, properties: record.properties, associations: record.associations ?? {},
    crm_table: crmTable, crm_id: crmId, status: crmId ? 'importado' : 'solo_archivo', reason,
  })
  tally(object, crmId ? 'importados' : 'solo archivo')
}

// ---------------------------------------------------------------- campos personalizados
// Las propiedades personalizadas de HubSpot conservan su nombre interno. El tipo se
// confirma con los datos: si un valor no cabe en el tipo previsto, el campo pasa a texto.
const fieldDefinitions = new Map()
function defineField(objectType, key, label, type, options = [], description = null, { group = FIELD_GROUPS[objectType], adminOnly = false } = {}) {
  fieldDefinitions.set(`${objectType}|${key}`, { objectType, key, label, type, options, description, group, adminOnly })
}
const CRM_OBJECT = { contacts: 'contact', companies: 'company', deals: 'deal' }

function planCustomFields(object, sample) {
  const properties = Array.isArray(inventory.customProperties?.[object]) ? inventory.customProperties[object] : []
  const plans = []
  for (const property of properties) {
    if (FILE_PROPERTIES[object]?.includes(property.name)) continue
    const labels = property.optionValues ?? {}
    const values = sample.map((record) => record.properties[property.name]).filter((value) => !blank(value)).map(String)
    let type = 'text'
    let options = []
    if (property.type === 'number') type = values.every((v) => /^-?[0-9]+(\.[0-9]+)?$/.test(v.trim())) ? 'number' : 'text'
    else if (property.type === 'date') type = 'date'
    else if (property.type === 'bool' || property.fieldType === 'booleancheckbox') type = 'checkbox'
    else if (property.type === 'enumeration') {
      const extra = [...new Set(values.filter((v) => !(v in labels)))]
      options = [...new Set([...Object.values(labels), ...extra])]
      type = options.length <= 100 && values.every((v) => !v.includes(';')) && options.every((o) => o.length <= 200) ? 'select' : 'text'
    } else if (values.some((v) => v.length > 255 || v.includes('\n'))) type = 'textarea'
    plans.push({ property, type, options: type === 'select' ? options : [], labels })
    defineField(CRM_OBJECT[object], property.name, property.label.slice(0, 120), type, type === 'select' ? options : [],
      `Propiedad «${property.name}» de HubSpot.`, { adminOnly: ADMIN_ONLY_PROPERTIES.has(property.name) })
  }
  return plans
}
// Propiedades que van a un campo que ya existe en el CRM cuando el valor cumple su formato;
// las que no (p. ej. pasaportes con letras) se conservan en el campo de HubSpot.
const FIELD_TARGETS = {
  contacts: {
    numero_de_cedula: { key: 'documento_de_identidad', strip: /[s.|​-‍⁠﻿]/g, accept: /^[0-9]+$/ },
  },
}
async function addCustomValues(object, record, crmId, plans) {
  for (const { property, type, labels } of plans) {
    const raw = record.properties[property.name]
    if (blank(raw)) continue
    let value = String(raw).trim()
    if (type === 'select') value = labels[value] ?? value
    else if (type === 'date') value = value.slice(0, 10)
    else if (property.type === 'datetime') value = localDateTime(value) ?? value
    else if (type === 'checkbox') value = value === 'true' ? 'true' : 'false'
    if (value.length > 4000) {
      await adjust(object, record.id, property.name, 'recortado a 4.000 caracteres', value)
      value = value.slice(0, 4000)
    }
    const target = FIELD_TARGETS[object]?.[property.name]
    if (target) {
      const normalized = value.replace(target.strip, '')
      if (target.accept.test(normalized)) {
        if (normalized !== value) await adjust(object, record.id, property.name, `limpiado para «${target.key}»`, value)
        await T.values.add({ object_type: CRM_OBJECT[object], record_id: crmId, field_key: target.key, value: normalized })
        continue
      }
    }
    await T.values.add({ object_type: CRM_OBJECT[object], record_id: crmId, field_key: property.name, value })
  }
}
async function addValue(objectType, recordId, key, value) {
  if (blank(value)) return
  await T.values.add({ object_type: objectType, record_id: recordId, field_key: key, value: String(value).slice(0, 4000) })
}
for (const objectType of ['contact', 'company', 'deal']) {
  defineField(objectType, 'hubspot_id', 'ID de HubSpot', 'digits', [], 'Identificador del registro en HubSpot (migración).')
  defineField(objectType, 'propietario_hubspot', 'Propietario en HubSpot', 'text', [],
    'Propietario que tenía el registro en HubSpot, aunque no tenga usuario en el CRM.')
  defineField(objectType, 'datos_completados', 'Datos completados al importar', 'text', [],
    'Campos obligatorios que no venían de HubSpot y se llenaron con un valor provisional.')
}
defineField('contact', 'etapa_del_ciclo_de_vida', 'Etapa del ciclo de vida', 'select', Object.values(LIFECYCLE))
defineField('contact', 'estado_del_lead', 'Estado del lead', 'select', Object.values(LEAD_STATUS))
defineField('contact', 'telefono_movil', 'Teléfono móvil', 'text')
defineField('contact', 'correos_adicionales', 'Correos adicionales', 'text')
defineField('contact', 'documento_de_identidad', 'Documento de identidad', 'digits')
defineField('contact', 'valor_original_hubspot', 'Valores originales de HubSpot', 'textarea', [],
  'Valores de HubSpot que se recortaron o reemplazaron al importar.')
for (const [object, keys] of Object.entries(FILE_PROPERTIES)) {
  const properties = Array.isArray(inventory.customProperties?.[object]) ? inventory.customProperties[object] : []
  for (const key of keys) {
    const label = properties.find((property) => property.name === key)?.label ?? key
    defineField(CRM_OBJECT[object], key, label.slice(0, 120), 'file', [], `Archivos de la propiedad «${key}» de HubSpot.`,
      { group: object === 'deals' ? 'Carpeta digital' : FIELD_GROUPS[CRM_OBJECT[object]] })
  }
}
// Pestaña «Información» del contacto: propiedades estándar de HubSpot (en «Información clave»).
const CONTACT_INFO = [['company', 'empresa', 'Nombre de la empresa'], ['address', 'direccion', 'Dirección'],
  ['city', 'ciudad', 'Ciudad'], ['zip', 'codigo_postal', 'Código postal'], ['state', 'estado_region', 'Estado o región']]
for (const [, key, label] of CONTACT_INFO) defineField('contact', key, label, 'text', [], null, { group: null })
// Caja «Acerca de este objeto» del negocio.
defineField('deal', 'ultimo_contacto', 'Último contacto', 'date', [], null, { group: 'Acerca de este objeto' })
defineField('deal', 'tipo_de_negocio', 'Tipo de negocio', 'select', Object.values(DEAL_TYPE), null, { group: 'Acerca de este objeto' })
defineField('deal', 'prioridad', 'Prioridad', 'select', Object.values(DEAL_PRIORITY), null, { group: 'Acerca de este objeto' })
defineField('deal', 'motivo_de_cierres_perdidos', 'Motivo de cierres perdidos', 'textarea', [], null, { group: 'Acerca de este objeto' })
defineField('deal', 'fecha_de_cierre', 'Fecha de cierre', 'date')
defineField('deal', 'moneda', 'Moneda', 'select', ['COP', 'USD'])
defineField('deal', 'contacto_por_nombre', 'Contacto vinculado por nombre', 'checkbox', [],
  'El contacto se vinculó al importar porque el nombre del negocio coincide con un único contacto.')

// ---------------------------------------------------------------- propietarios y pipelines
const pipelineIds = new Map()
const stageIds = new Map()
let unknownStageId = null
for (const [index, pipeline] of (Array.isArray(inventory.pipelines?.deals) ? inventory.pipelines.deals : []).entries()) {
  const id = idFor('pipeline', pipeline.id)
  pipelineIds.set(pipeline.id, id)
  await T.pipelines.add({ id, name: pipeline.label, position: index })
  for (const stage of pipeline.stages) {
    const closed = String(stage.isClosed) === 'true'
    const outcome = closed ? (Number(stage.probability) >= 1 ? 'won' : 'lost') : 'open'
    const stageId = idFor('stage', stage.id)
    stageIds.set(stage.id, { pipelineId: id, stageId })
    await T.stages.add({ id: stageId, pipeline_id: id, name: stage.label, position: stage.displayOrder, outcome })
  }
}
const defaultPipeline = [...pipelineIds.values()][0]
async function stageFor(record) {
  const known = stageIds.get(record.properties.dealstage)
  if (known && pipelineIds.get(record.properties.pipeline) === known.pipelineId) return known
  await adjust('deals', record.id, 'dealstage', 'etapa inexistente: va a «Sin etapa en HubSpot»',
    `${record.properties.pipeline ?? ''} / ${record.properties.dealstage ?? ''}`)
  if (!unknownStageId) {
    unknownStageId = idFor('stage', 'sin-etapa')
    await T.stages.add({ id: unknownStageId, pipeline_id: defaultPipeline, name: 'Sin etapa en HubSpot', position: 999, outcome: 'open' })
  }
  return { pipelineId: defaultPipeline, stageId: unknownStageId }
}

// ---------------------------------------------------------------- contactos
const contacts = await readAll('contacts')
const contactPlans = planCustomFields('contacts', contacts)
const contactIds = new Map()
const contactsByName = new Map()
for (const record of contacts) {
  const p = record.properties
  const id = idFor('contact', record.id)
  contactIds.set(record.id, id)
  const completed = []
  const originals = []

  let firstName = clean(p.firstname)
  let lastName = clean(p.lastname)
  if (!firstName) { firstName = '(Sin nombre)'; completed.push('nombre'); await adjust('contacts', record.id, 'firstname', 'vacío: «(Sin nombre)»', null) }
  if (!lastName) { lastName = '(Sin apellido)'; completed.push('apellido'); await adjust('contacts', record.id, 'lastname', 'vacío: «(Sin apellido)»', null) }
  for (const [field, value, set] of [['firstname', firstName, (v) => { firstName = v }], ['lastname', lastName, (v) => { lastName = v }]]) {
    if (value.length > 80) { set(value.slice(0, 80)); originals.push(`${field}: ${value}`); await adjust('contacts', record.id, field, 'recortado a 80 caracteres', value) }
  }

  let email = clean(p.email).toLowerCase()
  if (!email || !EMAIL_RE.test(email)) {
    if (email) { originals.push(`correo: ${p.email}`); await adjust('contacts', record.id, 'email', 'correo inválido reemplazado', p.email) }
    else await adjust('contacts', record.id, 'email', 'vacío: correo provisional .invalid', null)
    email = `sin-correo.${record.id}@${DECISIONS.placeholderEmailDomain}`
    completed.push('correo')
  }

  let phone = clean(p.phone)
  const mobile = clean(p.mobilephone)
  if (!phone && mobile) { phone = mobile; await adjust('contacts', record.id, 'phone', 'vacío: se usa el móvil', null) }
  if (!phone) { phone = DECISIONS.placeholderPhone; completed.push('teléfono'); await adjust('contacts', record.id, 'phone', `vacío: «${DECISIONS.placeholderPhone}»`, null) }
  if (phone.length < 3) { originals.push(`teléfono: ${phone}`); await adjust('contacts', record.id, 'phone', 'menos de 3 caracteres', phone); phone = DECISIONS.placeholderPhone; completed.push('teléfono') }
  if (phone.length > 40) { originals.push(`teléfono: ${phone}`); await adjust('contacts', record.id, 'phone', 'recortado a 40 caracteres', phone); phone = phone.slice(0, 40) }

  await T.contacts.add({
    id, hubspot_id: record.id, first_name: firstName, last_name: lastName, email, phone,
    owner_email: ownerEmail(p.hubspot_owner_id), created_at: isoOrNull(p.createdate) ?? record.createdAt,
    updated_at: record.updatedAt,
  })
  await addValue('contact', id, 'hubspot_id', record.id)
  await addValue('contact', id, 'propietario_hubspot', ownerLabel(p.hubspot_owner_id))
  await addValue('contact', id, 'datos_completados', completed.join(', '))
  await addValue('contact', id, 'etapa_del_ciclo_de_vida', LIFECYCLE[p.lifecyclestage] ?? (blank(p.lifecyclestage) ? null : p.lifecyclestage))
  await addValue('contact', id, 'estado_del_lead', LEAD_STATUS[p.hs_lead_status] ?? (blank(p.hs_lead_status) ? null : p.hs_lead_status))
  if (mobile && mobile !== phone) await addValue('contact', id, 'telefono_movil', mobile)
  await addValue('contact', id, 'correos_adicionales', clean(p.hs_additional_emails).replaceAll(';', ', '))
  await addValue('contact', id, 'valor_original_hubspot', originals.join('\n'))
  for (const [property, key] of CONTACT_INFO) await addValue('contact', id, key, clean(p[property]))
  await addCustomValues('contacts', record, id, contactPlans)
  await archive('contacts', record, 'contacts', id)

  const fullName = normalizeName(`${p.firstname ?? ''} ${p.lastname ?? ''}`)
  if (fullName) contactsByName.set(fullName, [...(contactsByName.get(fullName) ?? []), id])
}
// Valores de etapa y estado que no están en la lista conocida se agregan como opción.
for (const [key, source, labels] of [['etapa_del_ciclo_de_vida', 'lifecyclestage', LIFECYCLE], ['estado_del_lead', 'hs_lead_status', LEAD_STATUS]]) {
  const definition = fieldDefinitions.get(`contact|${key}`)
  for (const record of contacts) {
    const value = record.properties[source]
    if (!blank(value) && !labels[value] && !definition.options.includes(value)) definition.options.push(value)
  }
}

// ---------------------------------------------------------------- empresas
const companies = await readAll('companies')
const companyPlans = planCustomFields('companies', companies)
const companyIds = new Map()
const usedDomains = new Set()
for (const record of companies) {
  const p = record.properties
  const id = idFor('company', record.id)
  companyIds.set(record.id, id)
  const completed = []
  let domain = clean(p.domain).toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0].replace(/\.$/, '')
  const validDomain = domain && DOMAIN_RE.test(domain) && domain.length <= 253 && !FREE_DOMAIN_RE.test(domain)
    && !FREE_DOMAINS.has(domain) && !usedDomains.has(domain)
  if (!validDomain) {
    const reason = !domain ? 'vacío' : usedDomains.has(domain) ? 'repetido' : FREE_DOMAIN_RE.test(domain) || FREE_DOMAINS.has(domain) ? 'correo gratuito' : 'inválido'
    await adjust('companies', record.id, 'domain', `dominio ${reason}: dominio provisional .invalid`, p.domain)
    domain = `hubspot-${record.id}.invalid`
    completed.push('dominio')
  }
  usedDomains.add(domain)
  let name = clean(p.name)
  if (!name) {
    name = validDomain ? domain : `Empresa sin nombre (HubSpot ${record.id})`
    completed.push('nombre')
    await adjust('companies', record.id, 'name', 'vacío: se usa el dominio', null)
  }
  if (name.length > 160) { await adjust('companies', record.id, 'name', 'recortado a 160 caracteres', name); name = name.slice(0, 160) }
  await T.companies.add({
    id, hubspot_id: record.id, name, domain, owner_email: ownerEmail(p.hubspot_owner_id),
    created_at: isoOrNull(p.createdate) ?? record.createdAt, updated_at: record.updatedAt,
  })
  await addValue('company', id, 'hubspot_id', record.id)
  await addValue('company', id, 'propietario_hubspot', ownerLabel(p.hubspot_owner_id))
  await addValue('company', id, 'datos_completados', completed.join(', '))
  await addCustomValues('companies', record, id, companyPlans)
  await archive('companies', record, 'companies', id)
}

// ---------------------------------------------------------------- negocios
const deals = await readAll('deals')
const dealPlans = planCustomFields('deals', deals)
const dealIds = new Map()
const pairs = { dealContacts: new Map(), dealCompanies: new Map(), contactCompanies: new Map() }
const addPair = (map, a, b, createdAt) => {
  const key = `${a}|${b}`
  if (!map.has(key)) map.set(key, createdAt)
}
for (const record of contacts) {
  for (const companyId of record.associations?.companies ?? []) {
    if (companyIds.has(companyId)) addPair(pairs.contactCompanies, contactIds.get(record.id), companyIds.get(companyId), record.createdAt)
  }
}
for (const record of deals) {
  const p = record.properties
  const id = idFor('deal', record.id)
  dealIds.set(record.id, id)
  let name = clean(p.dealname)
  if (!name) { name = `(Negocio sin nombre ${record.id})`; await adjust('deals', record.id, 'dealname', 'vacío', null) }
  if (name.length > 200) { await adjust('deals', record.id, 'dealname', 'recortado a 200 caracteres', name); name = name.slice(0, 200) }
  const currency = clean(p.deal_currency_code).toUpperCase()
  let amount = 0
  if (!blank(p.amount)) {
    const value = Number(p.amount)
    if (currency && currency !== 'COP') await adjust('deals', record.id, 'amount', `valor en ${currency}: queda en 0 y el original en el archivo`, p.amount)
    else if (!Number.isFinite(value) || value < 0) await adjust('deals', record.id, 'amount', 'valor inválido o negativo', p.amount)
    else {
      amount = Math.round(value)
      if (amount !== value) await adjust('deals', record.id, 'amount', 'redondeado a pesos enteros', p.amount)
    }
  }
  const { pipelineId, stageId } = await stageFor(record)
  await T.deals.add({
    id, hubspot_id: record.id, name, amount, pipeline_id: pipelineId, stage_id: stageId,
    owner_email: ownerEmail(p.hubspot_owner_id) ?? crmUser(clean(p.email_del_asesor)),
    created_at: isoOrNull(p.createdate) ?? record.createdAt, updated_at: record.updatedAt,
  })
  await addValue('deal', id, 'hubspot_id', record.id)
  await addValue('deal', id, 'propietario_hubspot', ownerLabel(p.hubspot_owner_id))
  await addValue('deal', id, 'fecha_de_cierre', localDate(p.closedate))
  await addValue('deal', id, 'moneda', currency || null)
  await addValue('deal', id, 'ultimo_contacto', localDate(p.notes_last_contacted))
  // Las opciones del CRM son fijas: un valor desconocido queda en los ajustes, no en el campo.
  for (const [property, key, labels] of [['dealtype', 'tipo_de_negocio', DEAL_TYPE], ['hs_priority', 'prioridad', DEAL_PRIORITY]]) {
    if (blank(p[property])) continue
    if (labels[p[property]]) await addValue('deal', id, key, labels[p[property]])
    else await adjust('deals', record.id, property, 'valor sin opción en el CRM', p[property])
  }
  await addValue('deal', id, 'motivo_de_cierres_perdidos', clean(p.closed_lost_reason))
  await addCustomValues('deals', record, id, dealPlans)

  const linkedContacts = (record.associations?.contacts ?? []).filter((contactId) => contactIds.has(contactId))
  for (const contactId of linkedContacts) addPair(pairs.dealContacts, id, contactIds.get(contactId), record.createdAt)
  for (const companyId of record.associations?.companies ?? []) {
    if (companyIds.has(companyId)) addPair(pairs.dealCompanies, id, companyIds.get(companyId), record.createdAt)
  }
  // Vínculo deducido: «Nombre Apellidos - Negocio» con un único contacto del mismo nombre.
  if (!linkedContacts.length && DECISIONS.linkDealsByName) {
    const candidates = contactsByName.get(normalizeName(clean(p.dealname).split(' - ')[0])) ?? []
    if (candidates.length === 1) {
      addPair(pairs.dealContacts, id, candidates[0], record.createdAt)
      await addValue('deal', id, 'contacto_por_nombre', 'true')
      await adjust('deals', record.id, 'contacts', 'contacto vinculado por nombre', null)
      tally('deals', 'contacto vinculado por nombre')
    } else {
      tally('deals', candidates.length ? 'nombre con varios contactos (sin vincular)' : 'sin contacto (nombre sin coincidencia)')
    }
  }
  await archive('deals', record, 'deals', id)
}
for (const definition of [fieldDefinitions.get('deal|moneda')]) {
  for (const record of deals) {
    const value = clean(record.properties.deal_currency_code).toUpperCase()
    if (value && !definition.options.includes(value)) definition.options.push(value)
  }
}

// ---------------------------------------------------------------- actividades
// Una actividad del CRM pertenece a un solo registro: negocio, si no contacto, si no empresa.
// Los demás registros asociados se vinculan entre sí para no perder la relación.
const activityIds = new Map()
function targetOf(record) {
  const deal = (record.associations?.deals ?? []).find((hs) => dealIds.has(hs))
  const contact = (record.associations?.contacts ?? []).find((hs) => contactIds.has(hs))
  const company = (record.associations?.companies ?? []).find((hs) => companyIds.has(hs))
  if (deal) return { deal_id: dealIds.get(deal), contact_id: null, company_id: null, contact, company }
  if (contact) return { deal_id: null, contact_id: contactIds.get(contact), company_id: null, contact, company }
  if (company) return { deal_id: null, contact_id: null, company_id: companyIds.get(company), contact, company }
  return null
}
async function keepRelations(object, record, target) {
  const dealId = target.deal_id
  for (const hs of record.associations?.contacts ?? []) {
    if (!contactIds.has(hs)) continue
    if (dealId) addPair(pairs.dealContacts, dealId, contactIds.get(hs), record.createdAt)
    for (const company of record.associations?.companies ?? []) {
      if (companyIds.has(company)) addPair(pairs.contactCompanies, contactIds.get(hs), companyIds.get(company), record.createdAt)
    }
  }
  if (dealId) {
    for (const hs of record.associations?.companies ?? []) {
      if (companyIds.has(hs)) addPair(pairs.dealCompanies, dealId, companyIds.get(hs), record.createdAt)
    }
  }
  const extra = (record.associations?.contacts?.length ?? 0) + (record.associations?.companies?.length ?? 0)
    + (record.associations?.deals?.length ?? 0)
  if (extra > 1) tally(object, 'asociada a varios registros (relación conservada)')
}
const contactParticipants = (record) => (record.associations?.contacts ?? []).filter((hs) => contactIds.has(hs))
  .map((hs) => contactIds.get(hs)).slice(0, 100)

async function importActivities(object, type, build) {
  for await (const record of optionalRecords(object)) {
    const target = targetOf(record)
    if (!target) {
      await archive(object, record, null, null, 'sin contacto, empresa ni negocio asociado')
      continue
    }
    const built = await build(record, target)
    if (!built) {
      await archive(object, record, null, null, 'sin datos mínimos para el CRM')
      continue
    }
    const parts = splitBody(built.body)
    if (parts.length > 1) await adjust(object, record.id, 'body', `texto dividido en ${parts.length} partes`, null)
    let firstId = null
    for (const [index, part] of parts.entries()) {
      const id = idFor(`activity:${object}`, index ? `${record.id}:${index + 1}` : record.id)
      firstId ??= id
      const suffix = parts.length > 1 ? `<p><em>(Parte ${index + 1} de ${parts.length})</em></p>` : ''
      await T.activities.add({
        id, hubspot_object: object, hubspot_id: record.id, activity_type: type,
        contact_id: target.contact_id, company_id: target.company_id, deal_id: target.deal_id,
        title: built.title ?? null, body_html: part + suffix, occurred_at: built.occurredAt ?? null,
        call_direction: built.direction ?? null, participant_contact_ids: built.participants ?? [],
        owner_email: ownerEmail(record.properties.hubspot_owner_id), created_at: built.createdAt,
      })
    }
    activityIds.set(`${object}:${record.id}`, { id: firstId, createdAt: built.createdAt, ...target })
    await keepRelations(object, record, target)
    await archive(object, record, 'activities', firstId)
  }
}
const timestampOf = (record) => isoOrNull(record.properties.hs_timestamp) ?? isoOrNull(record.properties.hs_createdate) ?? record.createdAt

await importActivities('notes', 'note', async (record) => {
  let body = clean(record.properties.hs_note_body)
  if (!body) { body = '<p>(Nota sin texto en HubSpot)</p>'; await adjust('notes', record.id, 'hs_note_body', 'nota vacía', null) }
  return { body, createdAt: timestampOf(record) }
})
await importActivities('meetings', 'meeting', async (record) => {
  const p = record.properties
  let title = clean(p.hs_meeting_title)
  if (!title) { title = 'Reunión'; await adjust('meetings', record.id, 'hs_meeting_title', 'vacío: «Reunión»', null) }
  const extra = []
  if (!blank(p.hs_meeting_end_time)) extra.push(`Fin: ${localDateTime(p.hs_meeting_end_time)}`)
  if (!blank(p.hs_meeting_outcome)) extra.push(`Resultado en HubSpot: ${escapeHtml(p.hs_meeting_outcome)}`)
  const body = clean(p.hs_meeting_body) + (extra.length ? `<p>${extra.join('<br>')}</p>` : '')
  return {
    title: title.slice(0, 200), body, createdAt: timestampOf(record), participants: contactParticipants(record),
    occurredAt: isoOrNull(p.hs_meeting_start_time) ?? timestampOf(record),
  }
})
// Llamadas y WhatsApp exigen exactamente un contacto participante y una dirección.
async function oneToOne(object, record, body) {
  const participants = contactParticipants(record).slice(0, 1)
  if (!participants.length) return null
  const raw = clean(record.properties.hs_call_direction || record.properties.hs_communication_direction).toUpperCase()
  const direction = raw === 'INBOUND' ? 'inbound' : raw === 'OUTBOUND' ? 'outbound' : null
  if (!direction) await adjust(object, record.id, 'direction', `sin dirección: «${DECISIONS.defaultDirection}»`, raw || null)
  return {
    body: body || '<p>(Sin texto en HubSpot)</p>', createdAt: timestampOf(record), participants,
    occurredAt: timestampOf(record), direction: direction ?? DECISIONS.defaultDirection,
  }
}
await importActivities('calls', 'call', (record) => oneToOne('calls', record,
  [clean(record.properties.hs_call_title) && `<p><strong>${escapeHtml(record.properties.hs_call_title)}</strong></p>`,
    clean(record.properties.hs_call_body)].filter(Boolean).join('')))
await importActivities('communications', 'whatsapp', (record) => oneToOne('communications', record,
  clean(record.properties.hs_communication_body)))
await importActivities('emails', 'email', async (record) => {
  const p = record.properties
  const subject = clean(p.hs_email_subject)
  const body = clean(p.hs_email_html) || (clean(p.hs_email_text) && `<pre>${escapeHtml(p.hs_email_text)}</pre>`)
    || `<p>${escapeHtml(subject || '(Correo sin texto en HubSpot)')}</p>`
  return { title: subject ? subject.slice(0, 200) : null, body, createdAt: timestampOf(record) }
})

// ---------------------------------------------------------------- tareas
const taskTypes = new Map([['CALL', 'call'], ['EMAIL', 'email'], ['MEETING', 'meeting']])
await T.taskTypes.add({ type_key: 'call', name: 'Llamada', system_key: 'call' })
await T.taskTypes.add({ type_key: 'email', name: 'Correo', system_key: 'email' })
await T.taskTypes.add({ type_key: 'meeting', name: 'Reunión', system_key: 'meeting' })
await T.taskTypes.add({ type_key: 'todo', name: 'Por hacer', system_key: null })
for await (const record of records('tasks')) {
  const p = record.properties
  const id = idFor('task', record.id)
  let title = clean(p.hs_task_subject)
  let description = clean(p.hs_task_body)
  if (!title) { title = '(Tarea sin asunto)'; await adjust('tasks', record.id, 'hs_task_subject', 'vacío', null) }
  if (title.length > 200) {
    await adjust('tasks', record.id, 'hs_task_subject', 'recortado a 200 caracteres; completo en la descripción', title)
    description = `${title}\n\n${description}`.trim()
    title = `${title.slice(0, 197)}...`
  }
  const footer = []
  if (!blank(p.hs_task_priority) && p.hs_task_priority !== 'NONE') footer.push(`Prioridad en HubSpot: ${TASK_PRIORITY[p.hs_task_priority] ?? p.hs_task_priority}`)
  const ownerMail = ownerEmail(p.hubspot_owner_id)
  if (!blank(p.hubspot_owner_id)) footer.push(`Responsable en HubSpot: ${ownerLabel(p.hubspot_owner_id)}`)
  const footerText = footer.length ? `\n\n${footer.join('\n')}` : ''
  if (description.length + footerText.length > 4000) {
    await adjust('tasks', record.id, 'hs_task_body', 'recortado a 4.000 caracteres; completo en el archivo', description)
    description = `${description.slice(0, 4000 - footerText.length - 30)}\n(texto recortado)`
  }
  description = `${description}${footerText}`.trim() || null
  const done = p.hs_task_status === 'COMPLETED'
  await T.tasks.add({
    id, hubspot_id: record.id, title, description, type_key: taskTypes.get(p.hs_task_type) ?? 'todo',
    status: done ? 'done' : 'todo', due_at: isoOrNull(p.hs_timestamp),
    completed_at: done ? (isoOrNull(p.hs_task_completion_date) ?? isoOrNull(p.hs_lastmodifieddate) ?? record.updatedAt) : null,
    owner_email: ownerMail, created_at: isoOrNull(p.hs_createdate) ?? record.createdAt, updated_at: record.updatedAt,
  })
  for (const [type, ids, map] of [['contact', record.associations?.contacts, contactIds], ['company', record.associations?.companies, companyIds], ['deal', record.associations?.deals, dealIds]]) {
    for (const hs of ids ?? []) if (map.has(hs)) await T.taskLinks.add({ task_id: id, record_type: type, record_id: map.get(hs), created_at: record.createdAt })
  }
  await archive('tasks', record, 'tasks', id)
}

// ---------------------------------------------------------------- productos y facturas
const productIds = new Map()
for await (const record of records('products')) {
  const p = record.properties
  const id = idFor('product', record.id)
  productIds.set(record.id, id)
  let description = clean(p.description) || null
  if (description && description.length > 2000) { await adjust('products', record.id, 'description', 'recortado a 2.000 caracteres', description); description = description.slice(0, 2000) }
  const price = Number(p.price)
  if (blank(p.price) || !Number.isFinite(price) || price < 0) await adjust('products', record.id, 'price', 'sin precio válido: 0', p.price)
  await T.products.add({
    id, hubspot_id: record.id, name: (clean(p.name) || `Producto ${record.id}`).slice(0, 200),
    code: clean(p.hs_sku).slice(0, 60) || null, description,
    unit_price: Number.isFinite(price) && price >= 0 ? price.toFixed(2) : '0.00', tax_rate: '0',
    created_at: isoOrNull(p.createdate) ?? record.createdAt, updated_at: record.updatedAt,
  })
  await archive('products', record, 'products', id)
}

const lineItems = new Map((await readAll('line_items')).map((record) => [record.id, record]))
const usedLineItems = new Set()
const INVOICE_STATUS = { paid: 'paid', voided: 'cancelled', open: 'issued', draft: 'draft' }
// Cédula, correo y teléfono, vendedor y punto de venta tienen columna propia; el resto va a las notas.
const INVOICE_EXTRA = [
  ['nombre_cliente', 'Nombre del cliente'], ['direccion_cliente', 'Dirección del cliente'], ['metodo_de_pago', 'Método de pago'],
  ['revisar_comisiones', 'Revisar comisiones'],
]
const invoiceLabels = Object.fromEntries((inventory.customProperties?.invoices ?? []).map((p) => [p.name, p.optionValues ?? {}]))
for await (const record of records('invoices')) {
  const p = record.properties
  const id = idFor('invoice', record.id)
  let contactId = (record.associations?.contacts ?? []).map((hs) => contactIds.get(hs)).find(Boolean) ?? null
  const companyId = (record.associations?.companies ?? []).map((hs) => companyIds.get(hs)).find(Boolean) ?? null
  // Una factura necesita cliente: si HubSpot no lo tiene, se crea el contacto con los datos de la factura.
  if (!contactId && !companyId) {
    contactId = idFor('invoice-client', record.id)
    const [first, ...rest] = (clean(p.nombre_cliente) || 'Cliente sin identificar').split(/\s+/)
    const email = clean(p.correo_cliente).toLowerCase()
    const phone = clean(p.telefono_cliente).slice(0, 40)
    await T.contacts.add({
      id: contactId, hubspot_id: null, first_name: first.slice(0, 80), last_name: (rest.join(' ') || '(Sin apellido)').slice(0, 80),
      email: EMAIL_RE.test(email) ? email : `sin-correo.factura-${record.id}@${DECISIONS.placeholderEmailDomain}`,
      phone: phone.length >= 3 ? phone : DECISIONS.placeholderPhone,
      owner_email: ownerEmail(p.hubspot_owner_id), created_at: record.createdAt, updated_at: record.updatedAt,
    })
    await addValue('contact', contactId, 'datos_completados', 'creado desde una factura de HubSpot sin cliente')
    await adjust('invoices', record.id, 'contacts', 'sin cliente: contacto creado con los datos de la factura', p.nombre_cliente)
  }
  const issueDate = localDate(p.hs_invoice_date) ?? localDate(record.createdAt)
  let dueDate = localDate(p.hs_due_date)
  if (dueDate && dueDate < issueDate) { await adjust('invoices', record.id, 'hs_due_date', 'vencimiento anterior a la emisión: vacío', p.hs_due_date); dueDate = null }
  const status = INVOICE_STATUS[p.hs_invoice_status] ?? 'issued'
  if (!INVOICE_STATUS[p.hs_invoice_status]) await adjust('invoices', record.id, 'hs_invoice_status', 'estado desconocido: emitida', p.hs_invoice_status)
  let paidOn = status === 'paid' ? localDate(p.hs_payment_date) : null
  if (status === 'paid' && !paidOn) { paidOn = issueDate; await adjust('invoices', record.id, 'hs_payment_date', 'pagada sin fecha de pago: fecha de emisión', null) }
  const notes = []
  if (htmlToText(p.hs_comments)) notes.push(htmlToText(p.hs_comments))
  for (const [key, label] of INVOICE_EXTRA) if (!blank(p[key])) notes.push(`${label}: ${invoiceLabels[key]?.[p[key]] ?? p[key]}`)
  if (clean(p.hs_currency) && p.hs_currency !== 'COP') notes.push(`Moneda en HubSpot: ${p.hs_currency}`)
  notes.push(`Factura de HubSpot ${clean(p.hs_number)} (ID ${record.id}).`)
  let notesText = notes.join('\n')
  if (notesText.length > 4000) { await adjust('invoices', record.id, 'notes', 'recortado a 4.000 caracteres', notesText); notesText = notesText.slice(0, 4000) }
  let number = clean(p.hs_number) || `HS-${record.id}`
  if (number.length > 40) number = number.slice(0, 40)
  // «Correo y teléfono del cliente» en HubSpot; el teléfono aparte se agrega si no está ya.
  const contactInfo = [clean(p.correo_cliente), clean(p.correo_cliente).includes(clean(p.telefono_cliente)) ? '' : clean(p.telefono_cliente)]
    .filter(Boolean).join(' ')
  await T.invoices.add({
    id, hubspot_id: record.id, number, status, issue_date: issueDate, due_date: dueDate, paid_on: paidOn,
    owner_email: ownerEmail(p.hubspot_owner_id), contact_id: contactId, company_id: companyId, notes: notesText,
    client_document: clean(p.cedula_cliente).slice(0, 40) || null, client_contact_info: contactInfo.slice(0, 300) || null,
    seller_name: clean(p.vendedor).slice(0, 120) || null, point_of_sale: (invoiceLabels.punto_de_venta?.[p.punto_de_venta] ?? clean(p.punto_de_venta)).slice(0, 120) || null,
    created_at: isoOrNull(p.hs_createdate) ?? record.createdAt, updated_at: record.updatedAt,
  })
  let position = 0
  for (const lineId of record.associations?.line_items ?? []) {
    const line = lineItems.get(lineId)
    if (!line) continue
    usedLineItems.add(lineId)
    const l = line.properties
    let quantity = Number(l.quantity)
    let price = Number(l.price)
    if (!Number.isFinite(quantity) || quantity <= 0) { await adjust('line_items', line.id, 'quantity', 'cantidad vacía o no positiva: 1', l.quantity); quantity = 1 }
    if (!Number.isFinite(price) || price < 0) { await adjust('line_items', line.id, 'price', 'precio inválido: 0', l.price); price = 0 }
    let discount = Number(l.hs_discount_percentage)
    if (!Number.isFinite(discount) || discount <= 0) {
      const absolute = Number(l.discount)
      discount = Number.isFinite(absolute) && absolute > 0 && quantity * price > 0 ? (absolute / (quantity * price)) * 100 : 0
    }
    discount = Math.min(100, Math.max(0, Math.round(discount * 100) / 100))
    const tax = Math.min(100, Math.max(0, Number(l.hs_tax_rate) || 0))
    let description = clean(l.description) || null
    if (description && description.length > 1000) { await adjust('line_items', line.id, 'description', 'recortado a 1.000 caracteres', description); description = description.slice(0, 1000) }
    await T.invoiceItems.add({
      id: idFor('line_item', line.id), hubspot_id: line.id, invoice_id: id,
      product_id: productIds.get(clean(l.hs_product_id)) ?? null, position: position++,
      name: (clean(l.name) || 'Línea sin nombre').slice(0, 200), description,
      quantity: String(quantity), unit_price: price.toFixed(2), discount_pct: String(discount), tax_rate: String(tax),
      created_at: isoOrNull(l.createdate) ?? line.createdAt,
    })
    await archive('line_items', line, 'invoice_items', idFor('line_item', line.id))
  }
  await archive('invoices', record, 'invoices', id)
}
for (const [lineId, line] of lineItems) {
  if (!usedLineItems.has(lineId)) await archive('line_items', line, null, null, 'línea sin factura en HubSpot')
}

// ---------------------------------------------------------------- relaciones
for (const [key, createdAt] of pairs.contactCompanies) {
  const [contactId, companyId] = key.split('|')
  await T.contactCompanies.add({ contact_id: contactId, company_id: companyId, created_at: createdAt })
}
for (const [key, createdAt] of pairs.dealContacts) {
  const [dealId, contactId] = key.split('|')
  await T.dealContacts.add({ deal_id: dealId, contact_id: contactId, created_at: createdAt })
}
for (const [key, createdAt] of pairs.dealCompanies) {
  const [dealId, companyId] = key.split('|')
  await T.dealCompanies.add({ deal_id: dealId, company_id: companyId, created_at: createdAt })
}

// ---------------------------------------------------------------- archivos
// Archivos que el bucket de adjuntos no admite: otro formato va dentro de un .zip;
// más de 20 MB o sin registro destino va al bucket del archivo histórico.
let fileIndex = []
let fileReferences = []
try {
  fileIndex = readCsv((await readFile(`${FILES_DIR}/indice.csv`, 'utf8')).replace(/^﻿/, ''))
  fileReferences = readCsv((await readFile(`${FILES_DIR}/referencias.csv`, 'utf8')).replace(/^﻿/, ''))
} catch {
  console.warn('No hay archivos descargados (npm run hubspot:files); se omiten los adjuntos.')
}
const files = new Map(fileIndex.map((file) => [file.file_id, file]))
// Versión liviana de compress.mjs, si existe; si no, el original.
const compressed = new Map()
try {
  for (const row of readCsv((await readFile(`${COMPRESSED_DIR}/compresion.csv`, 'utf8')).replace(/^﻿/, ''))) compressed.set(row.file_id, row)
} catch {
  console.warn('Sin compresión de archivos (npm run hubspot:compress); se suben los originales.')
}
const recordMaps = { contacts: contactIds, deals: dealIds }
const createdAtOf = {
  contacts: new Map(contacts.map((record) => [record.id, isoOrNull(record.properties.createdate) ?? record.createdAt])),
  deals: new Map(deals.map((record) => [record.id, isoOrNull(record.properties.createdate) ?? record.createdAt])),
}
for (const reference of fileReferences) {
  const file = files.get(reference.file_id)
  if (!file || file.estado !== 'descargado') {
    await adjust(reference.objeto, reference.hubspot_id, reference.propiedad, 'archivo no descargado de HubSpot', reference.file_id)
    continue
  }
  let target = null
  let activityId = null
  let createdAt = null
  if (recordMaps[reference.objeto]) {
    const id = recordMaps[reference.objeto].get(reference.hubspot_id)
    if (id) target = reference.objeto === 'contacts' ? { contact_id: id } : { deal_id: id }
    createdAt = createdAtOf[reference.objeto].get(reference.hubspot_id) ?? null
  } else {
    const activity = activityIds.get(`${reference.objeto}:${reference.hubspot_id}`)
    if (activity) {
      target = { contact_id: activity.contact_id, company_id: activity.company_id, deal_id: activity.deal_id }
      activityId = activity.id
      createdAt = activity.createdAt
    }
  }
  const extension = (file.extension || '').toLowerCase()
  const lighter = compressed.get(file.file_id)
  const size = Number(lighter?.bytes_final ?? file.tamano_bytes)
  const sourceFile = lighter ? `archivos-comprimidos/${file.archivo_local}` : `archivos/${file.archivo_local}`
  const baseName = (clean(file.nombre) || `archivo-${file.file_id}`).replace(/[\\/:*?"<>|]/g, '_')
  let mode = ALLOWED_EXTENSIONS.has(extension) ? 'direct' : 'zip'
  if (!target || size > FILE_LIMIT_BYTES) mode = 'archive'
  const fileName = mode === 'zip' ? `${baseName}.${extension || 'bin'}.zip` : `${baseName}.${extension || 'bin'}`
  const objectName = mode === 'zip' ? `${file.file_id}.zip` : `${file.file_id}.${extension || 'bin'}`
  const row = {
    id: idFor('attachment', file.file_id), file_id: file.file_id,
    contact_id: target?.contact_id ?? null, company_id: target?.company_id ?? null, deal_id: target?.deal_id ?? null,
    activity_id: activityId, bucket: mode === 'archive' ? 'hubspot-archive' : 'record-attachments',
    object_path: `hubspot/${objectName}`, file_name: fileName.length > 255 ? `${fileName.slice(0, 240)}.${mode === 'zip' ? 'zip' : extension}` : fileName,
    mime_type: mode === 'zip' ? 'application/zip' : (MIME[extension] ?? 'application/octet-stream'),
    size_bytes: size, upload_mode: mode, source_file: sourceFile, owner_email: null,
    created_at: createdAt,
    // Solo los archivos que van al registro (no los de una actividad ni al archivo histórico).
    field_key: FILE_PROPERTIES[reference.objeto]?.includes(reference.propiedad) && !activityId && mode !== 'archive' ? reference.propiedad : null,
  }
  if (mode !== 'direct') await adjust(reference.objeto, reference.hubspot_id, reference.propiedad,
    mode === 'zip' ? `formato .${extension} no admitido: se adjunta dentro de un .zip` : !target ? 'sin registro destino: archivo histórico' : 'más de 20 MB: archivo histórico', file.file_id)
  tally('archivos', mode === 'direct' ? 'adjunto' : mode === 'zip' ? 'adjunto en .zip' : 'archivo histórico')
  await T.attachments.add(row)
}

// ---------------------------------------------------------------- definiciones de campos
for (const definition of fieldDefinitions.values()) {
  await T.customFields.add({
    id: idFor('custom_field', `${definition.objectType}:${definition.key}`), object_type: definition.objectType,
    field_key: definition.key, label: definition.label, field_type: definition.type,
    options: definition.options.map((option) => `"${option.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`),
    description: definition.description, group_name: definition.group ?? null, admin_only: definition.adminOnly,
  })
}

const counts = {}
for (const table of Object.values(T)) {
  await table.close()
  counts[table.name] = table.rows
}

// ---------------------------------------------------------------- reporte
const md = [
  '# Transformación de HubSpot al CRM',
  '',
  `Generado: ${new Date().toISOString()}. Archivos de carga en \`${LOAD_DIR}/\`.`,
  '',
  '## Decisiones aplicadas',
  '',
  ...DECISIONS.summary.map((line) => `- ${line}`),
  '',
  '## Filas por tabla de carga',
  '',
  '| Tabla | Filas |',
  '|---|---:|',
  ...Object.entries(counts).map(([table, rows]) => `| ${table} | ${fmt(rows)} |`),
  '',
  '## Resultado por objeto de HubSpot',
  '',
  '| Objeto | Resultado | Registros |',
  '|---|---|---:|',
  ...Object.entries(summary.objects).flatMap(([object, values]) => Object.entries(values).map(([key, n]) => `| ${object} | ${key} | ${fmt(n)} |`)),
  '',
  '## Ajustes',
  '',
  'Cada ajuste queda con su valor original en `adjustments.csv` (en la base: `hubspot_archive.adjustments`).',
  '',
  '| Objeto | Campo | Regla | Registros |',
  '|---|---|---|---:|',
  ...[...summary.rules].sort((a, b) => b[1] - a[1]).map(([key, n]) => {
    const [object, field, rule] = key.split('|')
    return `| ${object} | ${field} | ${rule} | ${fmt(n)} |`
  }),
  '',
]
await writeFile(`${LOAD_DIR}/reporte-transformacion.md`, md.join('\n'))
await writeFile(`${LOAD_DIR}/resumen.json`, JSON.stringify({ generatedAt: new Date().toISOString(), org: org.toLowerCase(), counts, objects: summary.objects,
  rules: Object.fromEntries(summary.rules) }, null, 2))
console.log(Object.entries(counts).map(([table, rows]) => `${table}: ${fmt(rows)}`).join('\n'))
console.log(`\nReporte: ${LOAD_DIR}/reporte-transformacion.md`)

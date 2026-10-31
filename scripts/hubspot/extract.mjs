// Descarga de solo lectura de los objetos de HubSpot a archivos JSONL en .import/raw/.
// Trae solo las propiedades del mapeo (más las personalizadas del inventario) y las
// asociaciones. Si se interrumpe, al volver a ejecutarlo continúa donde quedó.
// Uso: `npm run hubspot:extract` (todo) o `npm run hubspot:extract -- contacts deals`.
import { appendFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { OUT_DIR, describe, hubspot } from './client.mjs'

const RAW_DIR = `${OUT_DIR}/raw`

// Propiedades que nunca se descargan, aunque estén en el inventario. «Contraseña del
// cliente» sí se descarga: en el CRM va a un campo solo para administradores.
const EXCLUDED_PROPERTIES = new Set()

const ACTIVITY_ASSOCIATIONS = ['contacts', 'companies', 'deals']

const OBJECTS = {
  contacts: {
    properties: ['firstname', 'lastname', 'email', 'phone', 'mobilephone', 'hubspot_owner_id', 'createdate',
      'lastmodifieddate', 'lifecyclestage', 'hs_lead_status', 'hs_additional_emails',
      // Pestaña «Información» de la ficha del contacto.
      'company', 'address', 'city', 'zip', 'state'],
    associations: ['companies'],
  },
  companies: {
    properties: ['name', 'domain', 'website', 'hubspot_owner_id', 'createdate', 'lastmodifieddate'],
    associations: [],
  },
  deals: {
    properties: ['dealname', 'amount', 'deal_currency_code', 'pipeline', 'dealstage', 'hubspot_owner_id',
      'createdate', 'closedate', 'lastmodifieddate',
      // Caja «Acerca de este objeto» de la ficha del negocio.
      'notes_last_contacted', 'dealtype', 'hs_priority', 'closed_lost_reason'],
    associations: ['contacts', 'companies'],
  },
  leads: {
    properties: ['hs_lead_name', 'hs_lead_type', 'hs_lead_label', 'hs_pipeline', 'hs_pipeline_stage', 'hubspot_owner_id',
      'hs_createdate', 'hs_lastmodifieddate'],
    associations: ['contacts', 'companies', 'deals'],
  },
  notes: {
    properties: ['hs_note_body', 'hs_timestamp', 'hubspot_owner_id', 'hs_created_by', 'hs_attachment_ids', 'hs_createdate'],
    associations: ACTIVITY_ASSOCIATIONS,
  },
  calls: {
    properties: ['hs_call_title', 'hs_call_body', 'hs_call_direction', 'hs_call_status', 'hs_call_duration',
      'hs_timestamp', 'hubspot_owner_id', 'hs_attachment_ids'],
    associations: ACTIVITY_ASSOCIATIONS,
  },
  meetings: {
    properties: ['hs_meeting_title', 'hs_meeting_body', 'hs_meeting_start_time', 'hs_meeting_end_time',
      'hs_meeting_outcome', 'hs_timestamp', 'hubspot_owner_id', 'hs_attachment_ids'],
    associations: ACTIVITY_ASSOCIATIONS,
  },
  emails: {
    properties: ['hs_email_subject', 'hs_email_html', 'hs_email_text', 'hs_email_direction', 'hs_email_status',
      'hs_timestamp', 'hubspot_owner_id', 'hs_attachment_ids'],
    associations: ACTIVITY_ASSOCIATIONS,
  },
  communications: {
    properties: ['hs_communication_channel_type', 'hs_communication_body', 'hs_timestamp', 'hubspot_owner_id'],
    associations: ACTIVITY_ASSOCIATIONS,
  },
  tasks: {
    properties: ['hs_task_subject', 'hs_task_body', 'hs_task_status', 'hs_task_type', 'hs_task_priority',
      'hs_timestamp', 'hs_task_completion_date', 'hubspot_owner_id'],
    associations: ACTIVITY_ASSOCIATIONS,
  },
  products: {
    properties: ['name', 'hs_sku', 'description', 'price', 'createdate'],
    associations: [],
  },
  invoices: {
    properties: ['hs_number', 'hs_invoice_status', 'hs_invoice_date', 'hs_due_date', 'hs_currency',
      'hs_amount_billed', 'hs_balance_due', 'hs_payment_date', 'hubspot_owner_id', 'hs_comments', 'hs_createdate'],
    associations: ['contacts', 'companies', 'deals', 'line_items'],
  },
  line_items: {
    properties: ['name', 'description', 'quantity', 'price', 'amount', 'hs_product_id', 'hs_discount_percentage',
      'discount', 'hs_tax_rate', 'hs_line_item_currency_code', 'createdate'],
    associations: [],
  },
}

const exists = (path) => stat(path).then(() => true, () => false)

async function customProperties() {
  try {
    const inventory = JSON.parse(await readFile(`${OUT_DIR}/hubspot-inventory.json`, 'utf8'))
    return inventory.customProperties ?? {}
  } catch {
    console.warn('No se encontró el inventario; se descargan solo las propiedades estándar.')
    return {}
  }
}

// Las claves de asociación vienen en plural y a veces con espacios ("line items").
function flattenAssociations(associations = {}) {
  const result = {}
  let truncated = false
  for (const [key, value] of Object.entries(associations)) {
    result[key.replace(/\s+/g, '_')] = [...new Set(value.results.map((item) => item.id))]
    if (value.paging?.next) truncated = true
  }
  return { result, truncated }
}

async function extract(object, { properties, associations }) {
  const dataFile = `${RAW_DIR}/${object}.jsonl`
  const cursorFile = `${RAW_DIR}/${object}.cursor`
  const doneFile = `${RAW_DIR}/${object}.done`

  if (await exists(doneFile)) {
    console.log(`${object}: ya descargado (borre ${doneFile} para repetir)`)
    return
  }
  let after = (await exists(cursorFile)) ? (await readFile(cursorFile, 'utf8')).trim() : ''
  if (!after) await rm(dataFile, { force: true })

  const query = new URLSearchParams({ limit: '100', archived: 'false', properties: properties.join(',') })
  if (associations.length) query.set('associations', associations.join(','))

  let count = 0
  let truncatedRecords = 0
  const started = Date.now()
  try {
    do {
      const page = await hubspot(`/crm/v3/objects/${object}?${query}${after ? `&after=${after}` : ''}`)
      const lines = page.results.map((record) => {
        const { result, truncated } = flattenAssociations(record.associations)
        if (truncated) truncatedRecords++
        return JSON.stringify({
          id: record.id,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
          properties: record.properties,
          associations: result,
          ...(truncated && { associationsTruncated: true }),
        })
      })
      if (lines.length) await appendFile(dataFile, `${lines.join('\n')}\n`)
      count += lines.length
      after = page.paging?.next?.after ?? ''
      // El cursor se guarda después de escribir la página: al reanudar no se duplican registros.
      await writeFile(cursorFile, after)
      if (count % 5000 < 100) {
        const seconds = Math.round((Date.now() - started) / 1000)
        console.log(`${object}: ${count} registros (${seconds} s)`)
      }
    } while (after)
  } catch (error) {
    console.error(`${object}: ${describe(error)}. Se puede reanudar ejecutando de nuevo.`)
    if (error.status === 403) await rm(cursorFile, { force: true })
    return
  }
  await rm(cursorFile, { force: true })
  await writeFile(doneFile, new Date().toISOString())
  const warning = truncatedRecords ? `; ${truncatedRecords} con asociaciones incompletas` : ''
  console.log(`${object}: listo, ${count} registros nuevos${warning}`)
}

const requested = process.argv.slice(2)
const unknown = requested.filter((object) => !OBJECTS[object])
if (unknown.length) {
  console.error(`Objetos desconocidos: ${unknown.join(', ')}. Válidos: ${Object.keys(OBJECTS).join(', ')}`)
  process.exit(1)
}

const custom = await customProperties()
await mkdir(RAW_DIR, { recursive: true })

const selected = (requested.length ? requested : Object.keys(OBJECTS)).map((object) => {
  const extra = Array.isArray(custom[object]) ? custom[object].map((property) => property.name) : []
  const properties = [...new Set([...OBJECTS[object].properties, ...extra])]
    .filter((property) => !EXCLUDED_PROPERTIES.has(property))
  return [object, { ...OBJECTS[object], properties }]
})

// Se descargan tres objetos a la vez; el límite de solicitudes lo comparte el cliente.
const queue = [...selected]
await Promise.all(Array.from({ length: 3 }, async () => {
  while (queue.length) {
    const [object, config] = queue.shift()
    await extract(object, config)
  }
}))

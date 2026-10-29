// Verifica una carga de HubSpot: compara cantidades de origen y destino, confirma que cada
// registro importado exista en su tabla, cuenta las relaciones y revisa una muestra
// aleatoria campo por campo contra los datos de HubSpot. No modifica la base.
// Salida: docs/importacion/informe-importacion-hubspot.md (solo cantidades y resultados) y
// .import/carga/verificacion-muestras.csv (con los valores comparados; datos personales).
// Uso: npm run hubspot:verify -- --org <uuid> [--muestra 20] [--db <postgresql://...>]
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { loadEnv } from 'vite'
import { psqlEnv } from './shared.mjs'

const RAW_DIR = '.import/raw'
const LOAD_DIR = '.import/carga'
const REPORT_FILE = 'docs/importacion/informe-importacion-hubspot.md'

const args = process.argv.slice(2)
const option = (name) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : undefined
}
const org = option('org')
const sampleSize = Number(option('muestra') ?? 20)
const db = option('db') ?? loadEnv('development', process.cwd(), 'HUBSPOT_').HUBSPOT_IMPORT_DB_URL
if (!/^[0-9a-f-]{36}$/i.test(org ?? '') || !db) {
  console.error('Uso: npm run hubspot:verify -- --org <uuid> [--muestra 20] [--db <postgresql://...>]')
  process.exit(1)
}

const dbEnv = await psqlEnv(db)
const fmt = (n) => Number(n).toLocaleString('es-CO')
const blank = (value) => value == null || String(value).trim() === ''
const clean = (value) => (blank(value) ? '' : String(value).trim())
const sqlList = (ids) => `array[${ids.map((id) => `'${String(id).replaceAll("'", "''")}'`).join(',')}]::text[]`

// Ejecuta una consulta que devuelve una sola fila con un JSON.
async function query(sql) {
  // La consulta va por stdin en UTF-8: en Windows los argumentos con tildes cambian de codificación.
  const psql = spawn('psql', [db, '-X', '-q', '-tA', '-v', 'ON_ERROR_STOP=1'], { env: dbEnv })
  psql.stdin.end(`select coalesce(json_agg(t), '[]') from (${sql}) t;\n`)
  let out = ''
  let err = ''
  psql.stdout.on('data', (chunk) => { out += chunk })
  psql.stderr.on('data', (chunk) => { err += chunk })
  const code = await new Promise((done) => psql.on('close', done))
  if (code !== 0) throw new Error(err || `psql terminó con código ${code}`)
  return JSON.parse(out)
}

async function* records(object) {
  try {
    for await (const line of createInterface({ input: createReadStream(`${RAW_DIR}/${object}.jsonl`), crlfDelay: Infinity })) {
      if (line) yield JSON.parse(line)
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}
// Muestreo de reservorio: N registros al azar sin cargar todo el archivo.
async function sample(object, n, accept = () => true) {
  const chosen = []
  let seen = 0
  for await (const record of records(object)) {
    if (!accept(record)) continue
    seen++
    if (chosen.length < n) chosen.push(record)
    else {
      const index = Math.floor(Math.random() * seen)
      if (index < n) chosen[index] = record
    }
  }
  return chosen
}

const ORG = `'${org}'::uuid`
const OBJECTS = ['contacts', 'companies', 'deals', 'notes', 'calls', 'meetings', 'emails', 'communications', 'tasks',
  'products', 'invoices', 'line_items']
const LABELS = {
  contacts: 'Contactos', companies: 'Empresas', deals: 'Negocios', notes: 'Notas', calls: 'Llamadas', meetings: 'Reuniones',
  emails: 'Correos', communications: 'WhatsApp', tasks: 'Tareas', products: 'Productos', invoices: 'Facturas',
  line_items: 'Líneas de factura',
}

// ---------------------------------------------------------------- cantidades
const sourceCounts = {}
for (const object of OBJECTS) {
  let n = 0
  for await (const _ of records(object)) n++
  sourceCounts[object] = n
}
const archiveCounts = await query(`
  select object_type, count(*) filter (where status = 'importado') as importados,
    count(*) filter (where status = 'solo_archivo') as solo_archivo
  from hubspot_archive.records where organization_id = ${ORG} group by object_type`)
const archiveBy = Object.fromEntries(archiveCounts.map((row) => [row.object_type, row]))

// Registros marcados como importados cuyo destino no existe (debe ser 0).
const missing = await query(`
  select a.crm_table, count(*) as faltan from hubspot_archive.records a
  where a.organization_id = ${ORG} and a.status = 'importado' and not exists (
    select 1 from public.contacts x where a.crm_table = 'contacts' and x.id = a.crm_id and x.deleted_at is null
    union all select 1 from public.companies x where a.crm_table = 'companies' and x.id = a.crm_id and x.deleted_at is null
    union all select 1 from public.deals x where a.crm_table = 'deals' and x.id = a.crm_id and x.deleted_at is null
    union all select 1 from public.activities x where a.crm_table = 'activities' and x.id = a.crm_id and x.deleted_at is null
    union all select 1 from public.tasks x where a.crm_table = 'tasks' and x.id = a.crm_id and x.deleted_at is null
    union all select 1 from public.products x where a.crm_table = 'products' and x.id = a.crm_id and x.deleted_at is null
    union all select 1 from public.invoices x where a.crm_table = 'invoices' and x.id = a.crm_id and x.deleted_at is null
    union all select 1 from public.invoice_items x where a.crm_table = 'invoice_items' and x.id = a.crm_id and x.deleted_at is null)
  group by a.crm_table`)

const [crm] = await query(`select
  (select count(*) from public.contacts where organization_id = ${ORG} and deleted_at is null) as contacts,
  (select count(*) from public.companies where organization_id = ${ORG} and deleted_at is null) as companies,
  (select count(*) from public.deals where organization_id = ${ORG} and deleted_at is null) as deals,
  (select count(*) from public.activities where organization_id = ${ORG} and deleted_at is null and activity_type in ('note', 'call', 'meeting', 'email', 'whatsapp')) as activities,
  (select count(*) from public.activities where organization_id = ${ORG} and deleted_at is null and activity_type = 'attachment') as attachment_activities,
  (select count(*) from public.tasks where organization_id = ${ORG} and deleted_at is null) as tasks,
  (select count(*) from public.task_assignees where organization_id = ${ORG} and deleted_at is null) as task_assignees,
  (select count(*) from public.products where organization_id = ${ORG} and deleted_at is null) as products,
  (select count(*) from public.invoices where organization_id = ${ORG} and deleted_at is null) as invoices,
  (select count(*) from public.invoice_items where organization_id = ${ORG} and deleted_at is null) as invoice_items,
  (select count(*) from public.attachments where organization_id = ${ORG} and deleted_at is null) as attachments,
  (select count(*) from public.contact_companies where organization_id = ${ORG} and deleted_at is null) as contact_companies,
  (select count(*) from public.deal_contacts where organization_id = ${ORG} and deleted_at is null) as deal_contacts,
  (select count(*) from public.deal_companies where organization_id = ${ORG} and deleted_at is null) as deal_companies,
  (select count(*) from public.task_contacts where organization_id = ${ORG} and deleted_at is null)
    + (select count(*) from public.task_companies where organization_id = ${ORG} and deleted_at is null)
    + (select count(*) from public.task_deals where organization_id = ${ORG} and deleted_at is null) as task_links,
  (select count(*) from public.contact_custom_values where organization_id = ${ORG} and deleted_at is null)
    + (select count(*) from public.company_custom_values where organization_id = ${ORG} and deleted_at is null)
    + (select count(*) from public.deal_custom_values where organization_id = ${ORG} and deleted_at is null) as custom_values,
  (select count(*) from storage.objects where bucket_id = 'record-attachments' and name like ${ORG}::text || '/hubspot/%') as stored_files,
  (select count(*) from storage.objects where bucket_id = 'hubspot-archive' and name like ${ORG}::text || '/hubspot/%') as archived_files,
  (select count(*) from hubspot_archive.adjustments where organization_id = ${ORG}) as adjustments,
  (select count(*) from public.deals d where d.organization_id = ${ORG} and d.deleted_at is null
    and exists (select 1 from public.deal_contacts x where x.deal_id = d.id and x.deleted_at is null)) as deals_with_contact,
  (select count(*) from public.contacts where organization_id = ${ORG} and deleted_at is null and owner_id <> created_by) as contacts_with_owner_user`)
const transformSummary = JSON.parse(await readFile(`${LOAD_DIR}/resumen.json`, 'utf8'))
const expected = transformSummary.counts
const archivedFiles = transformSummary.objects.archivos?.['archivo histórico'] ?? 0

// ---------------------------------------------------------------- muestras
const results = []
const check = (object, id, field, expectedValue, actual, adjusted) => {
  const same = String(expectedValue ?? '') === String(actual ?? '')
  results.push({ object, id, field, result: same ? 'ok' : adjusted ? 'ajustado' : 'diferente', expected: expectedValue, actual })
}
async function crmRows(object, sql, ids) {
  if (!ids.length) return new Map()
  const rows = await query(sql.replace('$IDS', sqlList(ids)))
  return new Map(rows.map((row) => [row.hubspot_id, row]))
}
async function adjustmentsFor(object, ids) {
  if (!ids.length) return new Set()
  const rows = await query(`select hubspot_id, field from hubspot_archive.adjustments
    where organization_id = ${ORG} and object_type = '${object}' and hubspot_id = any(${sqlList(ids)})`)
  return new Set(rows.map((row) => `${row.hubspot_id}|${row.field}`))
}
const inventory = JSON.parse(await readFile('.import/hubspot-inventory.json', 'utf8'))
const stageLabels = new Map((inventory.pipelines?.deals ?? []).flatMap((pipeline) => pipeline.stages.map((stage) => [stage.id, stage.label])))
const sameInstant = (a, b) => (blank(a) && blank(b)) || (!blank(a) && !blank(b) && new Date(a).getTime() === new Date(b).getTime())

{
  const chosen = await sample('contacts', sampleSize)
  const ids = chosen.map((record) => record.id)
  const rows = await crmRows('contacts', `select a.hubspot_id, c.first_name, c.last_name, c.email, c.phone, c.created_at,
      (select v.value from public.contact_custom_values v join public.custom_fields f on f.id = v.field_id
        where v.contact_id = c.id and f.field_key in ('documento_de_identidad', 'numero_de_cedula') limit 1) as cedula,
      -- Solo los del campo «foto del pasaporte»: los de negocios y notas también llevan contact_id.
      (select count(*) from public.attachments x where x.contact_id = c.id and x.deleted_at is null
        and x.deal_id is null and x.activity_id is null) as attachments
    from hubspot_archive.records a join public.contacts c on c.id = a.crm_id
    where a.organization_id = ${ORG} and a.object_type = 'contacts' and a.hubspot_id = any($IDS)`, ids)
  const adjusted = await adjustmentsFor('contacts', ids)
  for (const record of chosen) {
    const row = rows.get(record.id) ?? {}
    const p = record.properties
    check('contacts', record.id, 'nombre', clean(p.firstname), row.first_name, adjusted.has(`${record.id}|firstname`))
    check('contacts', record.id, 'apellido', clean(p.lastname), row.last_name, adjusted.has(`${record.id}|lastname`))
    check('contacts', record.id, 'correo', clean(p.email).toLowerCase(), row.email, adjusted.has(`${record.id}|email`))
    check('contacts', record.id, 'teléfono', clean(p.phone), row.phone, adjusted.has(`${record.id}|phone`))
    check('contacts', record.id, 'cédula', clean(p.numero_de_cedula) || null, row.cedula ?? null, adjusted.has(`${record.id}|numero_de_cedula`))
    check('contacts', record.id, 'fecha de creación', true, sameInstant(p.createdate, row.created_at), false)
    const files = clean(p.foto_del_pasaporte).split(';').filter(Boolean).length
    check('contacts', record.id, 'adjuntos', files, row.attachments, adjusted.has(`${record.id}|foto_del_pasaporte`))
  }
}
{
  const chosen = await sample('companies', sampleSize)
  const ids = chosen.map((record) => record.id)
  const rows = await crmRows('companies', `select a.hubspot_id, c.name, c.domain from hubspot_archive.records a
    join public.companies c on c.id = a.crm_id
    where a.organization_id = ${ORG} and a.object_type = 'companies' and a.hubspot_id = any($IDS)`, ids)
  const adjusted = await adjustmentsFor('companies', ids)
  for (const record of chosen) {
    const row = rows.get(record.id) ?? {}
    check('companies', record.id, 'nombre', clean(record.properties.name), row.name, adjusted.has(`${record.id}|name`))
    check('companies', record.id, 'dominio', clean(record.properties.domain).toLowerCase(), row.domain, adjusted.has(`${record.id}|domain`))
  }
}
{
  const chosen = await sample('deals', sampleSize)
  const ids = chosen.map((record) => record.id)
  const rows = await crmRows('deals', `select a.hubspot_id, d.name, d.amount, s.name as stage,
      (select count(*) from public.deal_contacts x where x.deal_id = d.id and x.deleted_at is null) as contacts,
      (select v.value from public.deal_custom_values v join public.custom_fields f on f.id = v.field_id
        where v.deal_id = d.id and f.field_key = 'email_del_asesor') as asesor
    from hubspot_archive.records a join public.deals d on d.id = a.crm_id join public.pipeline_stages s on s.id = d.stage_id
    where a.organization_id = ${ORG} and a.object_type = 'deals' and a.hubspot_id = any($IDS)`, ids)
  const adjusted = await adjustmentsFor('deals', ids)
  for (const record of chosen) {
    const row = rows.get(record.id) ?? {}
    const p = record.properties
    check('deals', record.id, 'nombre', clean(p.dealname), row.name, adjusted.has(`${record.id}|dealname`))
    check('deals', record.id, 'valor', blank(p.amount) ? 0 : Math.round(Number(p.amount)), row.amount, adjusted.has(`${record.id}|amount`))
    check('deals', record.id, 'etapa', stageLabels.get(p.dealstage) ?? '', row.stage, adjusted.has(`${record.id}|dealstage`))
    check('deals', record.id, 'contactos asociados', (record.associations?.contacts ?? []).length, row.contacts, adjusted.has(`${record.id}|contacts`))
    check('deals', record.id, 'correo del asesor', clean(p.email_del_asesor) || null, row.asesor ?? null, false)
  }
}
{
  const chosen = await sample('notes', sampleSize, (record) => Object.values(record.associations ?? {}).some((ids) => ids.length))
  const ids = chosen.map((record) => record.id)
  const rows = await crmRows('notes', `select a.hubspot_id, x.body_html, x.created_at, x.contact_id is not null as on_contact,
      x.deal_id is not null as on_deal, x.company_id is not null as on_company
    from hubspot_archive.records a join public.activities x on x.id = a.crm_id
    where a.organization_id = ${ORG} and a.object_type = 'notes' and a.hubspot_id = any($IDS)`, ids)
  const adjusted = await adjustmentsFor('notes', ids)
  for (const record of chosen) {
    const row = rows.get(record.id) ?? {}
    const body = clean(record.properties.hs_note_body)
    check('notes', record.id, 'texto', body.slice(0, 500), clean(row.body_html).slice(0, 500), adjusted.has(`${record.id}|hs_note_body`) || adjusted.has(`${record.id}|body`))
    check('notes', record.id, 'fecha', true, sameInstant(record.properties.hs_timestamp, row.created_at), false)
    const target = record.associations?.deals?.length ? 'on_deal' : record.associations?.contacts?.length ? 'on_contact' : 'on_company'
    check('notes', record.id, 'registro asociado', true, row[target] === true, false)
  }
}
{
  const chosen = await sample('tasks', sampleSize)
  const ids = chosen.map((record) => record.id)
  const rows = await crmRows('tasks', `select a.hubspot_id, t.title, t.status, t.due_at, t.completed_at,
      (select count(*) from public.task_contacts x where x.task_id = t.id and x.deleted_at is null) as contacts
    from hubspot_archive.records a join public.tasks t on t.id = a.crm_id
    where a.organization_id = ${ORG} and a.object_type = 'tasks' and a.hubspot_id = any($IDS)`, ids)
  const adjusted = await adjustmentsFor('tasks', ids)
  for (const record of chosen) {
    const row = rows.get(record.id) ?? {}
    const p = record.properties
    check('tasks', record.id, 'asunto', clean(p.hs_task_subject), row.title, adjusted.has(`${record.id}|hs_task_subject`))
    check('tasks', record.id, 'estado', p.hs_task_status === 'COMPLETED' ? 'done' : 'todo', row.status, false)
    check('tasks', record.id, 'vencimiento', true, sameInstant(p.hs_timestamp, row.due_at), false)
    check('tasks', record.id, 'contactos asociados', (record.associations?.contacts ?? []).length, row.contacts, false)
  }
}
{
  const chosen = await sample('invoices', sampleSize)
  const ids = chosen.map((record) => record.id)
  const rows = await crmRows('invoices', `select a.hubspot_id, i.number, i.status, i.total,
      (select count(*) from public.invoice_items x where x.invoice_id = i.id and x.deleted_at is null) as items
    from hubspot_archive.records a join public.invoices i on i.id = a.crm_id
    where a.organization_id = ${ORG} and a.object_type = 'invoices' and a.hubspot_id = any($IDS)`, ids)
  const STATUS = { paid: 'paid', voided: 'cancelled', open: 'issued', draft: 'draft' }
  for (const record of chosen) {
    const row = rows.get(record.id) ?? {}
    const p = record.properties
    check('invoices', record.id, 'número', clean(p.hs_number), row.number, false)
    check('invoices', record.id, 'estado', STATUS[p.hs_invoice_status] ?? 'issued', row.status, false)
    check('invoices', record.id, 'total', Number(p.hs_amount_billed ?? 0).toFixed(2), Number(row.total ?? 0).toFixed(2), false)
    check('invoices', record.id, 'líneas', (record.associations?.line_items ?? []).length, row.items, false)
  }
}
{
  const chosen = await sample('products', sampleSize)
  const ids = chosen.map((record) => record.id)
  const rows = await crmRows('products', `select a.hubspot_id, p.name, p.code, p.unit_price from hubspot_archive.records a
    join public.products p on p.id = a.crm_id
    where a.organization_id = ${ORG} and a.object_type = 'products' and a.hubspot_id = any($IDS)`, ids)
  const adjusted = await adjustmentsFor('products', ids)
  for (const record of chosen) {
    const row = rows.get(record.id) ?? {}
    check('products', record.id, 'nombre', clean(record.properties.name), row.name, false)
    check('products', record.id, 'código', clean(record.properties.hs_sku) || null, row.code ?? null, false)
    check('products', record.id, 'precio', Number(record.properties.price ?? 0).toFixed(2), Number(row.unit_price ?? 0).toFixed(2), adjusted.has(`${record.id}|price`))
  }
}

// ---------------------------------------------------------------- informe
const csvCell = (value) => {
  const text = value == null ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}
await writeFile(`${LOAD_DIR}/verificacion-muestras.csv`, `﻿${[
  ['objeto', 'hubspot_id', 'campo', 'resultado', 'valor_hubspot', 'valor_crm'],
  ...results.map((r) => [r.object, r.id, r.field, r.result, r.expected, r.actual]),
].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`)

const byObject = new Map()
for (const r of results) {
  const key = `${r.object}|${r.field}`
  const entry = byObject.get(key) ?? { ok: 0, ajustado: 0, diferente: 0, ids: [] }
  entry[r.result]++
  if (r.result === 'diferente') entry.ids.push(r.id)
  byObject.set(key, entry)
}
const differences = results.filter((r) => r.result === 'diferente').length
const missingTotal = missing.reduce((total, row) => total + Number(row.faltan), 0)
const comparisons = [
  ['Contactos', expected.contacts, crm.contacts],
  ['Empresas', expected.companies, crm.companies],
  ['Negocios', expected.deals, crm.deals],
  ['Actividades (notas, reuniones, correos, WhatsApp)', expected.activities, crm.activities],
  ['Tareas', expected.tasks, crm.tasks],
  ['Responsables de tareas', expected.tasks, crm.task_assignees],
  ['Productos', expected.products, crm.products],
  ['Facturas', expected.invoices, crm.invoices],
  ['Líneas de factura', expected.invoice_items, crm.invoice_items],
  ['Adjuntos', expected.attachments - archivedFiles, crm.attachments],
  ['Contacto ↔ empresa', expected.contact_companies, crm.contact_companies],
  ['Negocio ↔ contacto', expected.deal_contacts, crm.deal_contacts],
  ['Negocio ↔ empresa', expected.deal_companies, crm.deal_companies],
  ['Tarea ↔ contacto/empresa/negocio', expected.task_links, crm.task_links],
  ['Valores de campos personalizados', expected.custom_values, crm.custom_values],
]
const md = [
  '# Informe de importación de HubSpot',
  '',
  `Generado: ${new Date().toISOString()}. Empresa destino: \`${org}\`.`,
  '',
  `- Registros importados que no existen en su tabla: **${fmt(missingTotal)}** (debe ser 0).`,
  `- Diferencias en la muestra: **${fmt(differences)}** de ${fmt(results.length)} comparaciones (${sampleSize} registros por objeto).`,
  `- Ajustes documentados con su valor original: **${fmt(crm.adjustments)}** (\`hubspot_archive.adjustments\`).`,
  '',
  '## Origen y destino por objeto de HubSpot',
  '',
  'Todo registro de HubSpot queda en `hubspot_archive.records`, se haya cargado o no en las tablas del CRM.',
  '',
  '| Objeto | En HubSpot | En el archivo histórico | Cargados en el CRM | Solo en el archivo |',
  '|---|---:|---:|---:|---:|',
  ...OBJECTS.map((object) => {
    const row = archiveBy[object] ?? { importados: 0, solo_archivo: 0 }
    const archived = Number(row.importados) + Number(row.solo_archivo)
    return `| ${LABELS[object]} | ${fmt(sourceCounts[object])} | ${fmt(archived)}${archived === sourceCounts[object] ? '' : ' ⚠'} | ${fmt(row.importados)} | ${fmt(row.solo_archivo)} |`
  }),
  '',
  '## Filas en el CRM frente a la transformación',
  '',
  '| Tabla | Esperado | En el CRM | Estado |',
  '|---|---:|---:|---|',
  ...comparisons.map(([label, want, got]) => `| ${label} | ${fmt(want)} | ${fmt(got)} | ${Number(want) === Number(got) ? 'coincide' : '**revisar**'} |`),
  '',
  `- Archivos en Storage: ${fmt(crm.stored_files)} adjuntos y ${fmt(crm.archived_files)} en el bucket del archivo histórico.`,
  `- Actividades de adjunto creadas por el CRM al registrar archivos: ${fmt(crm.attachment_activities)}.`,
  `- Negocios con al menos un contacto: ${fmt(crm.deals_with_contact)} de ${fmt(crm.deals)}.`,
  `- Contactos asignados a un usuario del CRM distinto del de importación: ${fmt(crm.contacts_with_owner_user)}.`,
  '',
  '## Muestra campo por campo',
  '',
  '«Ajustado» es una diferencia esperada: la regla aplicada y el valor original están en el archivo de ajustes.',
  '',
  '| Objeto | Campo | Coincide | Ajustado | Diferente |',
  '|---|---|---:|---:|---:|',
  ...[...byObject].map(([key, entry]) => {
    const [object, field] = key.split('|')
    return `| ${LABELS[object]} | ${field} | ${entry.ok} | ${entry.ajustado} | ${entry.diferente ? `**${entry.diferente}**` : 0} |`
  }),
  '',
  'Los valores comparados están en `.import/carga/verificacion-muestras.csv` (contiene datos personales; no se versiona).',
  '',
]
await writeFile(REPORT_FILE, md.join('\n'))
console.log(md.slice(4, 7).join('\n'))
console.log(`\nInforme: ${REPORT_FILE}`)
if (missingTotal || differences) process.exitCode = 1

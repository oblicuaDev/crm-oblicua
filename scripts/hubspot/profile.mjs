// Diagnóstico de calidad de los datos descargados de HubSpot (.import/raw/*.jsonl).
// No usa la red. Genera .import/reportes/calidad-datos.md y, por cada problema,
// un CSV con los IDs de HubSpot afectados en .import/reportes/problemas/.
// Uso: `npm run hubspot:profile` (después de `npm run hubspot:extract`).
import { createReadStream } from 'node:fs'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'

const OUT_DIR = '.import'
const RAW_DIR = `${OUT_DIR}/raw`
const REPORT_DIR = `${OUT_DIR}/reportes`
const ISSUES_DIR = `${REPORT_DIR}/problemas`

// Mismas reglas que las restricciones de la base (supabase/migrations).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DOMAIN_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const MAX_BODY = 20000
const FILE_PROPERTIES = {
  contacts: ['foto_del_pasaporte'],
  deals: ['archivo_asesoria_premium', 'comprobante_de_pago', 'formularios_del_pais', 'otros_documentos', 'soporte_pago_aranceles'],
}

const blank = (value) => value == null || String(value).trim() === ''
const exists = (path) => stat(path).then(() => true, () => false)
const pct = (part, total) => (total ? `${((part / total) * 100).toFixed(1)} %` : '—')
const fmt = (n) => n.toLocaleString('es-CO')

async function* records(object) {
  const lines = createInterface({ input: createReadStream(`${RAW_DIR}/${object}.jsonl`), crlfDelay: Infinity })
  for await (const line of lines) if (line) yield JSON.parse(line)
}

function stripHtml(html) {
  return String(html ?? '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&[a-z]+;|&#\d+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeDomain(value) {
  if (blank(value)) return ''
  return String(value).trim().toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/^www\./, '')
    .split(/[/?#:]/)[0]
    .replace(/\.$/, '')
}

function percentile(sorted, p) {
  if (!sorted.length) return 0
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]
}

// Acumula un objeto: problemas (con IDs para el CSV), distribuciones y métricas sueltas.
class Section {
  constructor(object, title) {
    this.object = object
    this.title = title
    this.total = 0
    this.issues = new Map()
    this.distributions = new Map()
    this.metrics = []
  }

  issue(key, label, id, detail = '') {
    if (!this.issues.has(key)) this.issues.set(key, { label, rows: [] })
    this.issues.get(key).rows.push([id, detail])
  }

  count(distribution, value) {
    if (!this.distributions.has(distribution)) this.distributions.set(distribution, new Map())
    const map = this.distributions.get(distribution)
    const key = blank(value) ? '(vacío)' : String(value)
    map.set(key, (map.get(key) ?? 0) + 1)
  }

  metric(label, value) {
    this.metrics.push([label, value])
  }
}

function ownerCheck(section, record) {
  const owner = record.properties.hubspot_owner_id
  if (blank(owner)) section.issue('sin-propietario', 'Sin propietario', record.id)
  else if (archivedOwners.has(owner)) section.issue('propietario-archivado', 'Propietario archivado en HubSpot', record.id, owner)
  else if (!activeOwners.has(owner)) section.issue('propietario-desconocido', 'Propietario que no existe en HubSpot', record.id, owner)
}

function yearOf(value) {
  const year = blank(value) ? '' : String(value).slice(0, 4)
  return /^\d{4}$/.test(year) ? year : null
}

function countFiles(section, record, properties) {
  for (const property of properties) {
    const value = record.properties[property]
    if (blank(value)) continue
    const files = String(value).split(';').filter((part) => part.trim()).length
    section.count(`Archivos en propiedad «${property}» (registros con valor)`, 'con archivo')
    section.metrics.push([`__files_${property}`, files])
  }
}

function sumFileMetrics(section) {
  const totals = new Map()
  section.metrics = section.metrics.filter(([label, value]) => {
    if (!label.startsWith('__files_')) return true
    totals.set(label.slice(8), (totals.get(label.slice(8)) ?? 0) + value)
    return false
  })
  for (const [property, files] of totals) section.metric(`Archivos referenciados en «${property}»`, fmt(files))
}

function duplicates(section, key, label, groups) {
  let groupCount = 0
  for (const [value, ids] of groups) {
    if (ids.length < 2) continue
    groupCount++
    for (const id of ids) section.issue(key, label, id, value)
  }
  if (groupCount) section.metric(`${label}: grupos distintos`, fmt(groupCount))
}

// ---------------------------------------------------------------- contexto
const inventory = JSON.parse(await readFile(`${OUT_DIR}/hubspot-inventory.json`, 'utf8'))
const activeOwners = new Set()
const archivedOwners = new Set()
for (const owner of Array.isArray(inventory.owners) ? inventory.owners : []) {
  ;(owner.archived ? archivedOwners : activeOwners).add(String(owner.id))
}
const stages = new Map()
for (const pipeline of Array.isArray(inventory.pipelines?.deals) ? inventory.pipelines.deals : []) {
  for (const stage of pipeline.stages) {
    stages.set(stage.id, { pipeline: pipeline.label, label: stage.label, closed: String(stage.isClosed) === 'true' })
  }
}

const sections = []
const missing = []
const extracted = async (object) => {
  const ok = (await exists(`${RAW_DIR}/${object}.done`)) && (await exists(`${RAW_DIR}/${object}.jsonl`))
  if (!ok) missing.push(object)
  return ok
}

// ---------------------------------------------------------------- contactos
const contactIds = new Set()
if (await extracted('contacts')) {
  const s = new Section('contacts', 'Contactos')
  const emails = new Map()
  let importable = 0
  for await (const r of records('contacts')) {
    const p = r.properties
    s.total++
    contactIds.add(r.id)
    const email = String(p.email ?? '').trim().toLowerCase()
    const phone = blank(p.phone) ? p.mobilephone : p.phone
    let ok = true
    if (blank(p.firstname)) { s.issue('sin-nombre', 'Sin nombre', r.id); ok = false }
    else if (p.firstname.trim().length > 80) { s.issue('nombre-largo', 'Nombre de más de 80 caracteres', r.id); ok = false }
    if (blank(p.lastname)) { s.issue('sin-apellido', 'Sin apellido', r.id); ok = false }
    else if (p.lastname.trim().length > 80) { s.issue('apellido-largo', 'Apellido de más de 80 caracteres', r.id); ok = false }
    if (!email) { s.issue('sin-correo', 'Sin correo', r.id); ok = false }
    else if (!EMAIL_RE.test(email)) { s.issue('correo-invalido', 'Correo con formato inválido', r.id, email); ok = false }
    else emails.set(email, [...(emails.get(email) ?? []), r.id])
    if (blank(phone)) { s.issue('sin-telefono', 'Sin teléfono ni móvil', r.id); ok = false }
    else {
      if (blank(p.phone)) s.issue('solo-movil', 'Sin teléfono pero con móvil (se usaría el móvil)', r.id)
      const trimmed = String(phone).trim()
      if (trimmed.length < 3 || trimmed.length > 40) { s.issue('telefono-longitud', 'Teléfono de menos de 3 o más de 40 caracteres', r.id, trimmed); ok = false }
      s.count('Formato de teléfono', trimmed.startsWith('+') ? 'con indicativo (+)' : 'sin indicativo')
    }
    if (ok) importable++
    ownerCheck(s, r)
    if (!r.associations.companies?.length) s.issue('sin-empresa', 'Sin empresa asociada', r.id)
    if (!blank(p.hs_additional_emails)) s.issue('correos-adicionales', 'Con correos adicionales', r.id)
    for (const property of ['numero_de_cedula', 'tipo_de_documento', 'fecha_de_vencimiento_del_pasaporte']) {
      if (!blank(p[property])) s.count('Datos de identificación diligenciados', property)
    }
    s.count('Etapa del ciclo de vida (lifecyclestage)', p.lifecyclestage)
    s.count('Estado del lead (hs_lead_status)', p.hs_lead_status)
    s.count('Año de creación', yearOf(p.createdate))
    countFiles(s, r, FILE_PROPERTIES.contacts)
  }
  duplicates(s, 'correo-duplicado', 'Correo repetido en varios contactos', emails)
  s.metric('Cumplen todos los campos obligatorios del CRM sin ninguna regla', `${fmt(importable)} (${pct(importable, s.total)})`)
  sumFileMetrics(s)
  sections.push(s)
}

// ---------------------------------------------------------------- empresas
const companyIds = new Set()
if (await extracted('companies')) {
  const s = new Section('companies', 'Empresas')
  const domains = new Map()
  for await (const r of records('companies')) {
    const p = r.properties
    s.total++
    companyIds.add(r.id)
    if (blank(p.name)) s.issue('sin-nombre', 'Sin nombre', r.id)
    else if (p.name.trim().length > 160) s.issue('nombre-largo', 'Nombre de más de 160 caracteres', r.id)
    let domain = normalizeDomain(p.domain)
    if (!domain && !blank(p.website)) {
      domain = normalizeDomain(p.website)
      s.issue('dominio-desde-web', 'Sin dominio, pero se puede deducir del sitio web', r.id, domain)
    }
    if (!domain) s.issue('sin-dominio', 'Sin dominio ni sitio web', r.id)
    else if (!DOMAIN_RE.test(domain)) s.issue('dominio-invalido', 'Dominio inválido después de normalizar', r.id, domain)
    else domains.set(domain, [...(domains.get(domain) ?? []), r.id])
    ownerCheck(s, r)
    s.count('Año de creación', yearOf(p.createdate))
  }
  duplicates(s, 'dominio-duplicado', 'Dominio repetido en varias empresas', domains)
  sections.push(s)
}

// ---------------------------------------------------------------- negocios
const dealIds = new Set()
if (await extracted('deals')) {
  const s = new Section('deals', 'Negocios')
  for await (const r of records('deals')) {
    const p = r.properties
    s.total++
    dealIds.add(r.id)
    if (blank(p.dealname)) s.issue('sin-nombre', 'Sin nombre', r.id)
    else if (p.dealname.trim().length > 200) s.issue('nombre-largo', 'Nombre de más de 200 caracteres', r.id)
    if (blank(p.amount)) s.issue('sin-valor', 'Sin valor (se importaría como 0)', r.id)
    else {
      const amount = Number(p.amount)
      if (!Number.isFinite(amount)) s.issue('valor-invalido', 'Valor no numérico', r.id, p.amount)
      else if (amount < 0) s.issue('valor-negativo', 'Valor negativo', r.id, p.amount)
      else if (!Number.isInteger(amount)) s.issue('valor-decimal', 'Valor con decimales (se redondearía)', r.id, p.amount)
    }
    s.count('Moneda (deal_currency_code)', p.deal_currency_code)
    const stage = stages.get(p.dealstage)
    if (!stage) s.issue('etapa-desconocida', 'Etapa que no está en el pipeline del inventario', r.id, p.dealstage)
    s.count('Etapa', stage ? `${stage.pipeline} › ${stage.label}` : p.dealstage)
    if (stage?.closed && blank(p.closedate)) s.issue('cerrado-sin-fecha', 'En etapa de cierre sin fecha de cierre', r.id)
    const contacts = r.associations.contacts ?? []
    const companies = r.associations.companies ?? []
    if (!contacts.length) s.issue('sin-contacto', 'Sin contacto asociado', r.id, blank(p.nombre_del_titular) ? '' : 'tiene nombre_del_titular')
    if (!companies.length) s.issue('sin-empresa', 'Sin empresa asociada', r.id)
    if (!contacts.length && !companies.length) s.issue('huerfano', 'Sin contacto ni empresa asociados', r.id)
    if (contactIds.size && contacts.some((id) => !contactIds.has(id))) s.issue('contacto-no-descargado', 'Asociado a un contacto archivado o no descargado', r.id)
    if (contacts.length > 1) s.count('Contactos por negocio', contacts.length > 3 ? 'más de 3' : String(contacts.length))
    if (!contacts.length) s.count('Negocios sin contacto: ¿tienen «nombre_del_titular» o «email_del_asesor»?',
      [!blank(p.nombre_del_titular) && 'titular', !blank(p.email_del_asesor) && 'email asesor'].filter(Boolean).join(' + ') || 'ninguno')
    ownerCheck(s, r)
    s.count('Año de creación', yearOf(p.createdate))
    countFiles(s, r, FILE_PROPERTIES.deals)
  }
  sumFileMetrics(s)
  sections.push(s)
}

// ---------------------------------------------------------------- actividades
const ACTIVITIES = {
  notes: { title: 'Notas', body: (p) => p.hs_note_body },
  calls: { title: 'Llamadas', body: (p) => p.hs_call_body },
  meetings: { title: 'Reuniones', body: (p) => p.hs_meeting_body },
  emails: { title: 'Correos', body: (p) => p.hs_email_html || p.hs_email_text },
  communications: { title: 'Comunicaciones (WhatsApp, SMS…)', body: (p) => p.hs_communication_body },
}
for (const [object, { title, body }] of Object.entries(ACTIVITIES)) {
  if (!(await extracted(object))) continue
  const s = new Section(object, title)
  const lengths = []
  const templates = new Map()
  let attachmentIds = 0
  for await (const r of records(object)) {
    const p = r.properties
    s.total++
    const html = String(body(p) ?? '')
    const text = stripHtml(html)
    lengths.push(html.length)
    if (!text) s.issue('vacia', 'Sin contenido', r.id)
    if (html.length > MAX_BODY) s.issue('muy-larga', `Contenido de más de ${fmt(MAX_BODY)} caracteres`, r.id, String(html.length))
    const a = r.associations
    const linked = (a.contacts?.length ?? 0) + (a.companies?.length ?? 0) + (a.deals?.length ?? 0)
    if (!linked) s.issue('sin-asociacion', 'Sin contacto, empresa ni negocio asociado', r.id)
    s.count('Asociada a', ['contacts', 'companies', 'deals'].filter((key) => a[key]?.length).join(' + ') || 'nada')
    if (r.associationsTruncated) s.issue('asociaciones-incompletas', 'Con más asociaciones de las que trae el listado', r.id)
    if (!blank(p.hs_attachment_ids)) {
      const ids = String(p.hs_attachment_ids).split(';').filter(Boolean)
      attachmentIds += ids.length
      s.issue('con-adjuntos', 'Con archivos adjuntos', r.id, String(ids.length))
    }
    ownerCheck(s, r)
    s.count('Año de la actividad', yearOf(p.hs_timestamp ?? r.createdAt))
    if (object === 'calls') {
      s.count('Dirección', p.hs_call_direction)
      s.count('Estado', p.hs_call_status)
    }
    if (object === 'meetings') {
      if (blank(p.hs_meeting_title)) s.issue('sin-titulo', 'Sin título', r.id)
      if (blank(p.hs_meeting_start_time)) s.issue('sin-inicio', 'Sin hora de inicio', r.id)
    }
    if (object === 'emails') s.count('Dirección', p.hs_email_direction)
    if (object === 'communications') s.count('Canal', p.hs_communication_channel_type)
    // Texto inicial con los números enmascarados: agrupa notas generadas por plantillas o integraciones.
    if (text) {
      const key = text.slice(0, 60).replace(/\d+/g, '#')
      templates.set(key, (templates.get(key) ?? 0) + 1)
    }
  }
  lengths.sort((a, b) => a - b)
  s.metric('Longitud del contenido (caracteres): mediana / p90 / p99 / máximo',
    [50, 90, 99].map((p) => fmt(percentile(lengths, p))).concat(fmt(lengths.at(-1) ?? 0)).join(' / '))
  if (attachmentIds) s.metric('Archivos adjuntos referenciados', fmt(attachmentIds))
  const repeated = [...templates].filter(([, n]) => n >= Math.max(20, s.total * 0.005)).sort((a, b) => b[1] - a[1]).slice(0, 15)
  if (repeated.length) {
    const covered = repeated.reduce((sum, [, n]) => sum + n, 0)
    s.metric('Inicios de texto que se repiten (posibles notas automáticas)', `${fmt(covered)} registros en los ${repeated.length} más frecuentes`)
    s.templates = repeated
  }
  sections.push(s)
}

// ---------------------------------------------------------------- tareas
if (await extracted('tasks')) {
  const s = new Section('tasks', 'Tareas')
  for await (const r of records('tasks')) {
    const p = r.properties
    s.total++
    if (blank(p.hs_task_subject)) s.issue('sin-asunto', 'Sin asunto', r.id)
    else if (p.hs_task_subject.trim().length > 200) s.issue('asunto-largo', 'Asunto de más de 200 caracteres', r.id)
    if (String(p.hs_task_body ?? '').length > 4000) s.issue('descripcion-larga', 'Descripción de más de 4.000 caracteres', r.id)
    s.count('Estado', p.hs_task_status)
    s.count('Tipo', p.hs_task_type)
    s.count('Prioridad', p.hs_task_priority)
    if (p.hs_task_status === 'COMPLETED' && blank(p.hs_task_completion_date)) s.issue('completada-sin-fecha', 'Completada sin fecha de finalización', r.id)
    const a = r.associations
    if (!(a.contacts?.length || a.companies?.length || a.deals?.length)) s.issue('sin-asociacion', 'Sin contacto, empresa ni negocio asociado', r.id)
    ownerCheck(s, r)
    s.count('Año de vencimiento', yearOf(p.hs_timestamp))
  }
  sections.push(s)
}

// ---------------------------------------------------------------- productos
if (await extracted('products')) {
  const s = new Section('products', 'Productos')
  const names = new Map()
  const skus = new Map()
  for await (const r of records('products')) {
    const p = r.properties
    s.total++
    if (blank(p.name)) s.issue('sin-nombre', 'Sin nombre', r.id)
    else names.set(p.name.trim().toLowerCase(), [...(names.get(p.name.trim().toLowerCase()) ?? []), r.id])
    if (!blank(p.hs_sku)) skus.set(p.hs_sku.trim().toLowerCase(), [...(skus.get(p.hs_sku.trim().toLowerCase()) ?? []), r.id])
    else s.issue('sin-codigo', 'Sin código (hs_sku)', r.id)
    if (blank(p.price)) s.issue('sin-precio', 'Sin precio', r.id)
    else if (!Number.isFinite(Number(p.price)) || Number(p.price) < 0) s.issue('precio-invalido', 'Precio inválido o negativo', r.id, p.price)
    s.count('Generar comisiones', p.generar_comisiones)
  }
  duplicates(s, 'nombre-duplicado', 'Nombre repetido (el CRM exige nombre único)', names)
  duplicates(s, 'codigo-duplicado', 'Código repetido (el CRM exige código único)', skus)
  sections.push(s)
}

// ---------------------------------------------------------------- facturas y líneas
const invoiceLineItems = new Set()
if (await extracted('invoices')) {
  const s = new Section('invoices', 'Facturas')
  const numbers = new Map()
  for await (const r of records('invoices')) {
    const p = r.properties
    s.total++
    if (blank(p.hs_number)) s.issue('sin-numero', 'Sin número', r.id)
    else numbers.set(p.hs_number.trim().toLowerCase(), [...(numbers.get(p.hs_number.trim().toLowerCase()) ?? []), r.id])
    s.count('Estado', p.hs_invoice_status)
    s.count('Moneda', p.hs_currency)
    if (!blank(p.hs_due_date) && !blank(p.hs_invoice_date) && p.hs_due_date.slice(0, 10) < p.hs_invoice_date.slice(0, 10)) {
      s.issue('vence-antes', 'Vencimiento anterior a la emisión', r.id)
    }
    if (p.hs_invoice_status === 'paid' && blank(p.hs_payment_date)) s.issue('pagada-sin-fecha', 'Pagada sin fecha de pago', r.id)
    const a = r.associations
    if (!a.contacts?.length && !a.companies?.length) s.issue('sin-cliente', 'Sin contacto ni empresa (el CRM exige uno)', r.id)
    if (!a.deals?.length) s.issue('sin-negocio', 'Sin negocio asociado', r.id)
    if (!a.line_items?.length) s.issue('sin-lineas', 'Sin líneas', r.id)
    for (const id of a.line_items ?? []) invoiceLineItems.add(id)
    ownerCheck(s, r)
    s.count('Año de emisión', yearOf(p.hs_invoice_date))
  }
  duplicates(s, 'numero-duplicado', 'Número repetido (el CRM exige número único)', numbers)
  sections.push(s)
}
if (await extracted('line_items')) {
  const s = new Section('line_items', 'Líneas de factura')
  for await (const r of records('line_items')) {
    const p = r.properties
    s.total++
    if (blank(p.name)) s.issue('sin-nombre', 'Sin nombre', r.id)
    if (!(Number(p.quantity) > 0)) s.issue('cantidad-invalida', 'Cantidad vacía o no positiva', r.id, p.quantity ?? '')
    if (blank(p.hs_product_id)) s.issue('sin-producto', 'Sin producto del catálogo', r.id)
    if (Number(p.hs_discount_percentage) > 100) s.issue('descuento-invalido', 'Descuento mayor a 100 %', r.id)
    s.count('Moneda', p.hs_line_item_currency_code)
    if (invoiceLineItems.size && !invoiceLineItems.has(r.id)) s.issue('sin-factura', 'No pertenece a ninguna factura descargada', r.id)
  }
  sections.push(s)
}

// ---------------------------------------------------------------- reporte
await rm(ISSUES_DIR, { recursive: true, force: true })
await mkdir(ISSUES_DIR, { recursive: true })

const csvCell = (value) => `"${String(value).replaceAll('"', '""')}"`
const md = [
  '# Calidad de los datos de HubSpot',
  '',
  `Generado: ${new Date().toISOString()}. Fuente: ${RAW_DIR}/ (descarga de solo lectura).`,
  '',
  'Cada problema tiene un CSV con los IDs de HubSpot afectados en `problemas/`.',
  '',
]
if (missing.length) md.push(`**Sin datos descargados:** ${missing.join(', ')}.`, '')

for (const s of sections) {
  md.push(`## ${s.title} — ${fmt(s.total)} registros`, '')
  if (s.issues.size) {
    md.push('| Problema | Registros | % | Archivo |', '|---|---:|---:|---|')
    for (const [key, { label, rows }] of [...s.issues].sort((a, b) => b[1].rows.length - a[1].rows.length)) {
      const file = `${s.object}-${key}.csv`
      await writeFile(`${ISSUES_DIR}/${file}`, ['hubspot_id,detalle', ...rows.map(([id, d]) => `${id},${csvCell(d)}`)].join('\n'))
      md.push(`| ${label} | ${fmt(rows.length)} | ${pct(rows.length, s.total)} | ${file} |`)
    }
    md.push('')
  }
  for (const [label, value] of s.metrics) md.push(`- ${label}: **${value}**`)
  if (s.metrics.length) md.push('')
  for (const [name, map] of s.distributions) {
    const entries = [...map].sort((a, b) => b[1] - a[1])
    const shown = entries.slice(0, 20)
    md.push(`**${name}**`, '', '| Valor | Registros |', '|---|---:|')
    for (const [value, n] of shown) md.push(`| ${value.replaceAll('|', '\\|')} | ${fmt(n)} |`)
    if (entries.length > shown.length) md.push(`| (otros ${entries.length - shown.length} valores) | ${fmt(entries.slice(20).reduce((t, [, n]) => t + n, 0))} |`)
    md.push('')
  }
  if (s.templates) {
    md.push('**Inicios de texto más repetidos** (números reemplazados por #)', '', '| Texto | Registros |', '|---|---:|')
    for (const [text, n] of s.templates) md.push(`| ${text.replaceAll('|', '\\|')} | ${fmt(n)} |`)
    md.push('')
  }
}

const reportFile = `${REPORT_DIR}/calidad-datos.md`
await writeFile(reportFile, md.join('\n'))
console.log(`Reporte: ${reportFile}`)
for (const s of sections) {
  const top = [...s.issues].sort((a, b) => b[1].rows.length - a[1].rows.length).slice(0, 3)
    .map(([, { label, rows }]) => `${label}: ${fmt(rows.length)}`).join(' · ')
  console.log(`  ${s.title}: ${fmt(s.total)}${top ? ` — ${top}` : ''}`)
}
if (missing.length) console.log(`  Sin descargar: ${missing.join(', ')}`)

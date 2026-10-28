// Convierte la descarga de HubSpot (.import/raw/*.jsonl) en archivos CSV por objeto,
// revisa su integridad y documenta cantidades y limitaciones. No usa la red.
// Salida: .import/exportacion/<objeto>/ (registros y una tabla por tipo de asociación),
// .import/exportacion/referencias/, manifiesto.json y el informe en
// docs/importacion/informe-exportacion-hubspot.md (solo cantidades, sin datos personales).
// Uso: `npm run hubspot:export` (después de `hubspot:inventory` y `hubspot:extract`).
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { createInterface } from 'node:readline'

const OUT_DIR = '.import'
const RAW_DIR = `${OUT_DIR}/raw`
const EXPORT_DIR = `${OUT_DIR}/exportacion`
const FILES_DIR = `${OUT_DIR}/archivos`
const REPORT_FILE = 'docs/importacion/informe-exportacion-hubspot.md'

// Mismo orden y nombres que extract.mjs; emails queda sin descargar si falta el scope.
const OBJECTS = {
  contacts: 'Contactos',
  companies: 'Empresas',
  deals: 'Negocios',
  leads: 'Leads',
  notes: 'Notas',
  calls: 'Llamadas',
  meetings: 'Reuniones',
  emails: 'Correos',
  communications: 'Comunicaciones (WhatsApp, SMS…)',
  tasks: 'Tareas',
  products: 'Productos',
  invoices: 'Facturas',
  line_items: 'Líneas de factura',
}
// Por qué puede quedar sin descargar cada objeto que depende de la cuenta o del token.
const NOT_DOWNLOADED_NOTES = {
  emails: 'Hace falta el scope `sales-email-read` en el token.',
  leads: 'La cuenta no usa el objeto Leads (la API responde 403 aunque el token tenga `crm.objects.leads.read`). '
    + 'El cliente confirmó que sus leads son los contactos: la etapa se exporta en `lifecyclestage` y '
    + '`hs_lead_status` de cada contacto.',
}
// Propiedades que guardan referencias a archivos de HubSpot (los archivos los baja files.mjs).
const FILE_PROPERTIES = {
  contacts: ['foto_del_pasaporte'],
  deals: ['archivo_asesoria_premium', 'comprobante_de_pago', 'formularios_del_pais', 'otros_documentos', 'soporte_pago_aranceles'],
}
const EXCEL_CELL_LIMIT = 32767

const blank = (value) => value == null || String(value).trim() === ''
const exists = (path) => stat(path).then(() => true, () => false)
const fmt = (n) => n.toLocaleString('es-CO')
const csvCell = (value) => {
  if (value == null) return ''
  const text = String(value)
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

async function* records(object) {
  const lines = createInterface({ input: createReadStream(`${RAW_DIR}/${object}.jsonl`), crlfDelay: Infinity })
  let line = 0
  for await (const text of lines) {
    line++
    if (!text) continue
    try {
      yield JSON.parse(text)
    } catch {
      yield { invalidLine: line }
    }
  }
}

// CSV en UTF-8 con BOM para que Excel reconozca tildes; se calcula el SHA-256 al escribir.
class CsvWriter {
  constructor(path, columns) {
    this.path = path
    this.rows = 0
    this.hash = createHash('sha256')
    this.stream = createWriteStream(path)
    this.write(`﻿${columns.map(csvCell).join(',')}\r\n`)
  }

  async write(text) {
    this.hash.update(text)
    if (!this.stream.write(text)) await once(this.stream, 'drain')
  }

  async row(values) {
    this.rows++
    await this.write(`${values.map(csvCell).join(',')}\r\n`)
  }

  async close() {
    this.stream.end()
    await once(this.stream, 'finish')
    const { size } = await stat(this.path)
    return { file: this.path.slice(EXPORT_DIR.length + 1), rows: this.rows, bytes: size, sha256: this.hash.digest('hex') }
  }
}

// ---------------------------------------------------------------- contexto
const inventory = JSON.parse(await readFile(`${OUT_DIR}/hubspot-inventory.json`, 'utf8'))
const owners = new Map((Array.isArray(inventory.owners) ? inventory.owners : []).map((owner) => [String(owner.id), owner]))

await rm(EXPORT_DIR, { recursive: true, force: true })
await mkdir(`${EXPORT_DIR}/referencias`, { recursive: true })

// ---------------------------------------------------------------- primera pasada: revisión
// Se leen todos los objetos antes de escribir para conocer las columnas y poder
// comprobar que cada asociación apunta a un registro que también se exportó.
const review = {}
const exportedIds = {}
for (const object of Object.keys(OBJECTS)) {
  const dataFile = `${RAW_DIR}/${object}.jsonl`
  if (!(await exists(dataFile))) continue
  const doneFile = `${RAW_DIR}/${object}.done`
  const info = {
    complete: await exists(doneFile),
    downloadedAt: (await exists(doneFile)) ? (await readFile(doneFile, 'utf8')).trim() : null,
    records: 0,
    invalidLines: [],
    duplicateIds: 0,
    truncatedAssociations: 0,
    columns: new Set(),
    associationTypes: new Set(),
    fileReferences: 0,
    attachments: 0,
    unknownOwners: 0,
    overExcelLimit: 0,
  }
  const ids = new Set()
  for await (const record of records(object)) {
    if (record.invalidLine) {
      info.invalidLines.push(record.invalidLine)
      continue
    }
    info.records++
    if (ids.has(record.id)) info.duplicateIds++
    ids.add(record.id)
    if (record.associationsTruncated) info.truncatedAssociations++
    for (const [key, value] of Object.entries(record.properties)) {
      info.columns.add(key)
      if (typeof value === 'string' && value.length > EXCEL_CELL_LIMIT) info.overExcelLimit++
    }
    for (const type of Object.keys(record.associations ?? {})) info.associationTypes.add(type)
    const owner = record.properties.hubspot_owner_id
    if (!blank(owner) && !owners.has(String(owner))) info.unknownOwners++
    for (const property of FILE_PROPERTIES[object] ?? []) {
      const value = record.properties[property]
      if (!blank(value)) info.fileReferences += String(value).split(';').filter((part) => part.trim()).length
    }
    const attachments = record.properties.hs_attachment_ids
    if (!blank(attachments)) info.attachments += String(attachments).split(';').filter((part) => part.trim()).length
  }
  review[object] = info
  exportedIds[object] = ids
  console.log(`${object}: ${fmt(info.records)} registros revisados`)
}

// ---------------------------------------------------------------- segunda pasada: CSV
const manifest = {
  generatedAt: new Date().toISOString(),
  inventoryAt: inventory.generatedAt,
  objects: {},
}
for (const [object, info] of Object.entries(review)) {
  const dir = `${EXPORT_DIR}/${object}`
  await mkdir(dir, { recursive: true })
  const columns = [...info.columns].filter((column) => column !== 'hs_object_id')
  const main = new CsvWriter(`${dir}/${object}.csv`, ['hubspot_id', 'creado_en', 'actualizado_en', ...columns])
  const links = {}
  const missingTargets = {}
  for (const type of info.associationTypes) {
    links[type] = new CsvWriter(`${dir}/${object}__${type}.csv`, [`${object}_hubspot_id`, `${type}_hubspot_id`])
    missingTargets[type] = 0
  }
  const missingProducts = { count: 0 }

  for await (const record of records(object)) {
    if (record.invalidLine) continue
    await main.row([record.id, record.createdAt, record.updatedAt, ...columns.map((column) => record.properties[column])])
    for (const [type, targets] of Object.entries(record.associations ?? {})) {
      for (const target of targets) {
        await links[type].row([record.id, target])
        if (exportedIds[type] && !exportedIds[type].has(target)) missingTargets[type]++
      }
    }
    if (object === 'line_items') {
      const product = record.properties.hs_product_id
      if (!blank(product) && !exportedIds.products?.has(product)) missingProducts.count++
    }
  }

  const files = [await main.close()]
  const associations = {}
  for (const [type, writer] of Object.entries(links)) {
    const result = await writer.close()
    files.push(result)
    associations[type] = {
      links: result.rows,
      targetsNotExported: exportedIds[type] ? missingTargets[type] : null,
    }
  }
  const expected = inventory.counts?.[object]
  manifest.objects[object] = {
    label: OBJECTS[object],
    complete: info.complete,
    downloadedAt: info.downloadedAt,
    records: info.records,
    inventoryCount: typeof expected === 'number' ? expected : null,
    archivedNotExported: typeof inventory.archivedCounts?.[object] === 'number' ? inventory.archivedCounts[object] : null,
    invalidLines: info.invalidLines,
    duplicateIds: info.duplicateIds,
    truncatedAssociations: info.truncatedAssociations,
    unknownOwners: info.unknownOwners,
    fileReferences: info.fileReferences,
    attachments: info.attachments,
    valuesOverExcelLimit: info.overExcelLimit,
    ...(object === 'line_items' && { productsNotExported: missingProducts.count }),
    columns: ['hubspot_id', 'creado_en', 'actualizado_en', ...columns],
    associations,
    files,
  }
  console.log(`${object}: ${files.map((file) => file.file).join(', ')}`)
}

// ---------------------------------------------------------------- referencias
const referenceFiles = []
const ownersCsv = new CsvWriter(`${EXPORT_DIR}/referencias/propietarios.csv`,
  ['hubspot_owner_id', 'hubspot_user_id', 'nombre', 'apellido', 'correo', 'archivado'])
for (const owner of owners.values()) {
  await ownersCsv.row([owner.id, owner.userId, owner.firstName, owner.lastName, owner.email, owner.archived])
}
referenceFiles.push(await ownersCsv.close())

const stagesCsv = new CsvWriter(`${EXPORT_DIR}/referencias/pipelines-etapas.csv`,
  ['objeto', 'pipeline_id', 'pipeline', 'etapa_id', 'etapa', 'orden', 'probabilidad', 'cerrada'])
for (const [object, pipelines] of Object.entries(inventory.pipelines ?? {})) {
  if (!Array.isArray(pipelines)) continue
  for (const pipeline of pipelines) {
    for (const stage of pipeline.stages) {
      await stagesCsv.row([object, pipeline.id, pipeline.label, stage.id, stage.label, stage.displayOrder,
        stage.probability, stage.isClosed])
    }
  }
}
referenceFiles.push(await stagesCsv.close())

const propertiesCsv = new CsvWriter(`${EXPORT_DIR}/referencias/propiedades-personalizadas.csv`,
  ['objeto', 'propiedad', 'etiqueta', 'tipo', 'tipo_de_campo', 'grupo', 'opciones', 'exportada'])
for (const [object, properties] of Object.entries(inventory.customProperties ?? {})) {
  if (!Array.isArray(properties)) continue
  for (const property of properties) {
    const exported = Boolean(manifest.objects[object]?.columns.includes(property.name))
    await propertiesCsv.row([object, property.name, property.label, property.type, property.fieldType,
      property.groupName, property.options.join('; '), exported ? 'sí' : 'no'])
  }
}
referenceFiles.push(await propertiesCsv.close())
manifest.references = referenceFiles
await writeFile(`${EXPORT_DIR}/manifiesto.json`, JSON.stringify(manifest, null, 2))

// ---------------------------------------------------------------- informe
const objects = Object.entries(manifest.objects)
const notDownloaded = Object.keys(OBJECTS).filter((object) => !manifest.objects[object])
// Resultado de `hubspot:files`; sus índices se copian junto a la exportación.
const filesSummary = await readFile(`${FILES_DIR}/resumen.json`, 'utf8').then(JSON.parse, () => null)
if (filesSummary) {
  await mkdir(`${EXPORT_DIR}/archivos`, { recursive: true })
  for (const file of ['indice.csv', 'referencias.csv']) await copyFile(`${FILES_DIR}/${file}`, `${EXPORT_DIR}/archivos/${file}`)
}
const countError = (object) => inventory.counts?.[object]?.error
const md = [
  '# Informe de exportación de HubSpot',
  '',
  `Generado: ${manifest.generatedAt}. Inventario de la cuenta: ${manifest.inventoryAt}.`,
  '',
  'Los archivos están en `.import/exportacion/` (fuera del control de versiones porque contienen datos personales).',
  'Cada objeto tiene su carpeta con un CSV de registros y un CSV por cada tipo de asociación;',
  '`referencias/` tiene propietarios, pipelines y propiedades personalizadas, y `manifiesto.json`',
  'las columnas, cantidades y el SHA-256 de cada archivo. Los CSV están en UTF-8 con BOM.',
  '',
  '## Objetos y cantidades',
  '',
  '| Objeto | Exportados | En HubSpot (inventario) | Diferencia | En papelera (no exportados) | Descarga completa |',
  '|---|---:|---:|---:|---:|---|',
]
for (const [object, entry] of objects) {
  const diff = entry.inventoryCount == null ? '—' : fmt(entry.records - entry.inventoryCount)
  md.push(`| ${entry.label} (\`${object}\`) | ${fmt(entry.records)} | ${entry.inventoryCount == null ? '—' : fmt(entry.inventoryCount)} | ${diff} | ${entry.archivedNotExported == null ? '—' : fmt(entry.archivedNotExported)} | ${entry.complete ? `sí (${entry.downloadedAt?.slice(0, 16).replace('T', ' ')} UTC)` : '**no**'} |`)
}
for (const object of notDownloaded) {
  md.push(`| ${OBJECTS[object]} (\`${object}\`) | 0 | ${countError(object) ?? fmt(inventory.counts?.[object] ?? 0)} | — | — | **no exportado** |`)
}
for (const [object, count] of Object.entries(inventory.counts ?? {})) {
  if (!OBJECTS[object]) md.push(`| \`${object}\` | 0 | ${typeof count === 'number' ? fmt(count) : count.error} | — | — | no aplica |`)
}
md.push('',
  'Una diferencia distinta de cero indica registros creados o eliminados en HubSpot entre el inventario y la descarga: la cuenta sigue en uso.',
  '')

md.push('## Revisión de integridad', '',
  '| Objeto | Líneas ilegibles | IDs duplicados | Asociaciones truncadas | Propietario inexistente | Asociaciones a registros no exportados |',
  '|---|---:|---:|---:|---:|---|')
for (const [object, entry] of objects) {
  const orphanLinks = Object.entries(entry.associations)
    .filter(([, value]) => value.targetsNotExported)
    .map(([type, value]) => `${type}: ${fmt(value.targetsNotExported)}`)
    .join(', ') || '0'
  md.push(`| ${entry.label} | ${fmt(entry.invalidLines.length)} | ${fmt(entry.duplicateIds)} | ${fmt(entry.truncatedAssociations)} | ${fmt(entry.unknownOwners)} | ${orphanLinks} |`)
}
const lineItems = manifest.objects.line_items
md.push('')
if (lineItems) md.push(`- Líneas de factura con \`hs_product_id\` que no está en los productos exportados: **${fmt(lineItems.productsNotExported)}**.`)
md.push('- Una asociación a un registro no exportado suele apuntar a un registro en la papelera o a un objeto sin permiso de lectura.', '')

md.push('## Relaciones disponibles para reconstruir la información', '',
  '| Archivo | Relación | Vínculos |', '|---|---|---:|')
for (const [object, entry] of objects) {
  for (const [type, value] of Object.entries(entry.associations)) {
    md.push(`| \`${object}/${object}__${type}.csv\` | ${entry.label} → ${OBJECTS[type] ?? type} | ${fmt(value.links)} |`)
  }
}
md.push('',
  'Otras referencias que viajan como columnas: `hubspot_owner_id` (→ `referencias/propietarios.csv`),',
  '`dealstage` y `pipeline` (→ `referencias/pipelines-etapas.csv`), `hs_product_id` en las líneas (→ productos)',
  'y `email_del_asesor` en los negocios (texto libre, sin vínculo a un propietario).', '')

const fileTotals = objects.filter(([, entry]) => entry.fileReferences || entry.attachments)
const excelOver = objects.filter(([, entry]) => entry.valuesOverExcelLimit)
md.push('## Campos no exportables y limitaciones', '')
for (const object of notDownloaded) {
  const reason = countError(object) ?? 'sin descargar'
  md.push(`- **${OBJECTS[object]}**: no se exportaron (${reason}).${NOT_DOWNLOADED_NOTES[object] ? ` ${NOT_DOWNLOADED_NOTES[object]}` : ''}`)
}
md.push('- **Contraseña del cliente** (`contrasena_del_cliente`, contactos): excluida a propósito; no debe migrarse.')
if (filesSummary) {
  const failed = Object.entries(filesSummary.byStatus).filter(([status]) => status !== 'descargado')
  md.push(`- **Archivos**: se descargaron ${fmt(filesSummary.byStatus.descargado ?? 0)} de ${fmt(filesSummary.files)} archivos referenciados (${(filesSummary.bytes / 1024 ** 3).toFixed(2)} GB) en \`.import/archivos/\`; \`archivos/indice.csv\` y \`archivos/referencias.csv\` los vinculan con cada registro.${failed.length ? ` Sin descargar: ${failed.map(([status, n]) => `${fmt(n)} ${status}`).join(', ')}.` : ''}`)
  for (const [object, value] of Object.entries(filesSummary.byObject)) {
    md.push(`  - ${OBJECTS[object] ?? object}: ${fmt(value.downloaded)} de ${fmt(value.files)} archivos (${fmt(value.references)} referencias).`)
  }
} else {
  md.push('- **Archivos**: se exportan las referencias (IDs), no los archivos (`npm run hubspot:files` no se ha ejecutado):')
  for (const [, entry] of fileTotals) {
    const parts = []
    if (entry.fileReferences) parts.push(`${fmt(entry.fileReferences)} en propiedades de archivo`)
    if (entry.attachments) parts.push(`${fmt(entry.attachments)} adjuntos`)
    md.push(`  - ${entry.label}: ${parts.join(', ')}.`)
  }
}
const trashUnknown = objects.filter(([, entry]) => entry.archivedNotExported == null).map(([, entry]) => entry.label.toLowerCase())
md.push(
  `- **Papelera**: los registros eliminados en HubSpot no se exportan (columna «En papelera»).${trashUnknown.length ? ` La API no permite consultar la papelera de ${trashUnknown.join(', ')}.` : ''}`,
  '- **Historial**: se exportan los valores actuales; no el historial de cambios de cada propiedad ni la línea de tiempo de HubSpot.',
  '- **Propiedades estándar**: se exportan las del mapeo al CRM y todas las personalizadas (ver `referencias/propiedades-personalizadas.csv`); las demás propiedades internas de HubSpot (analítica, cálculos automáticos) quedan fuera.',
)
if (excelOver.length) {
  md.push(`- **Excel**: ${excelOver.map(([, entry]) => `${fmt(entry.valuesOverExcelLimit)} valores en ${entry.label.toLowerCase()}`).join(', ')} superan los ${fmt(EXCEL_CELL_LIMIT)} caracteres por celda de Excel. El CSV conserva el texto completo; al abrirlo en Excel se corta.`)
}
md.push('',
  '## Registros incompletos', '',
  'El detalle por problema, con los IDs afectados, está en `.import/reportes/calidad-datos.md` y `.import/reportes/problemas/` (`npm run hubspot:profile`).',
  'Los hallazgos que afectan la reconstrucción de relaciones:', '')

// Los conteos de registros sin relación salen de la misma descarga.
async function withoutLinks(object, types) {
  let count = 0
  for await (const record of records(object)) {
    if (record.invalidLine) continue
    if (!types.some((type) => record.associations?.[type]?.length)) count++
  }
  return count
}
const linkedLineItems = new Set()
if (manifest.objects.invoices) {
  for await (const record of records('invoices')) for (const id of record.associations?.line_items ?? []) linkedLineItems.add(id)
}
const findings = []
if (manifest.objects.deals) {
  const n = await withoutLinks('deals', ['contacts', 'companies'])
  findings.push(`- Negocios sin contacto ni empresa asociados: **${fmt(n)}** de ${fmt(manifest.objects.deals.records)}. El nombre del negocio («Nombre Apellidos - Negocio») permite vincular la mayoría con un contacto.`)
}
if (manifest.objects.notes) {
  const n = await withoutLinks('notes', ['contacts', 'companies', 'deals'])
  findings.push(`- Notas sin contacto, empresa ni negocio: **${fmt(n)}** de ${fmt(manifest.objects.notes.records)}. La relación no existe en HubSpot (verificado con la API de asociaciones v4).`)
}
if (manifest.objects.invoices) {
  const n = await withoutLinks('invoices', ['deals'])
  const noClient = await withoutLinks('invoices', ['contacts', 'companies'])
  findings.push(`- Facturas sin negocio asociado: **${fmt(n)}** de ${fmt(manifest.objects.invoices.records)}. Sin contacto ni empresa: **${fmt(noClient)}**.`)
}
if (lineItems) {
  findings.push(`- Líneas que no pertenecen a ninguna factura: **${fmt(lineItems.records - linkedLineItems.size)}** de ${fmt(lineItems.records)}. En una muestra verificada con la API de asociaciones v4 tampoco tenían negocio ni cotización.`)
}
md.push(...findings, '')

await writeFile(REPORT_FILE, md.join('\n'))
console.log(`\nManifiesto: ${EXPORT_DIR}/manifiesto.json`)
console.log(`Informe: ${REPORT_FILE}`)
const problems = objects.filter(([, entry]) => !entry.complete || entry.invalidLines.length || entry.duplicateIds || entry.truncatedAssociations)
if (problems.length) console.log(`Revisar: ${problems.map(([object]) => object).join(', ')}`)

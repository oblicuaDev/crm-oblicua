// Descarga de solo lectura de los archivos que referencian los registros de HubSpot:
// propiedades de archivo (pasaporte, comprobantes…) y adjuntos de las actividades.
// Requiere los scopes files.read y files.sensitive.read. Si se interrumpe, al volver a
// ejecutarlo omite los archivos ya descargados con el tamaño correcto.
// Salida: .import/archivos/<file_id>.<ext>, indice.csv (un archivo por fila),
// referencias.csv (qué registro y propiedad lo usa) y resumen.json para el informe.
// Uso: `npm run hubspot:files` (después de `npm run hubspot:extract`).
import { createReadStream } from 'node:fs'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { OUT_DIR, describe, hubspot, sleep } from './client.mjs'

const RAW_DIR = `${OUT_DIR}/raw`
const FILES_DIR = `${OUT_DIR}/archivos`

// Mismas propiedades de archivo que profile.mjs y export.mjs.
const FILE_PROPERTIES = {
  contacts: ['foto_del_pasaporte'],
  deals: ['archivo_asesoria_premium', 'comprobante_de_pago', 'formularios_del_pais', 'otros_documentos', 'soporte_pago_aranceles'],
  notes: ['hs_attachment_ids'],
  calls: ['hs_attachment_ids'],
  meetings: ['hs_attachment_ids'],
  emails: ['hs_attachment_ids'],
}

const exists = (path) => stat(path).then(() => true, () => false)
const csvCell = (value) => {
  if (value == null) return ''
  const text = String(value)
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}
const csv = (columns, rows) => `﻿${[columns, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`

// ---------------------------------------------------------------- referencias
const references = []
const fileIds = new Set()
for (const [object, properties] of Object.entries(FILE_PROPERTIES)) {
  const dataFile = `${RAW_DIR}/${object}.jsonl`
  if (!(await exists(dataFile))) continue
  for await (const line of createInterface({ input: createReadStream(dataFile), crlfDelay: Infinity })) {
    if (!line) continue
    const record = JSON.parse(line)
    for (const property of properties) {
      const value = record.properties[property]
      if (value == null) continue
      for (const id of String(value).split(';').map((part) => part.trim()).filter(Boolean)) {
        references.push([id, object, record.id, property])
        fileIds.add(id)
      }
    }
  }
}
console.log(`${fileIds.size} archivos distintos en ${references.length} referencias`)

// ---------------------------------------------------------------- descarga
// La URL firmada caduca; se pide justo antes de descargar cada archivo.
async function download(url, path, attempt = 1) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(120000) })
    if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status })
    const body = Buffer.from(await response.arrayBuffer())
    await writeFile(path, body)
    return body.length
  } catch (error) {
    if (attempt > 4 || (error.status && error.status < 500)) throw error
    await sleep(2000 * attempt)
    return download(url, path, attempt + 1)
  }
}

await mkdir(FILES_DIR, { recursive: true })
const index = new Map()
const queue = [...fileIds]
let processed = 0
const started = Date.now()
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) {
    const id = queue.shift()
    const entry = { id, name: '', extension: '', size: null, local: '', status: '' }
    try {
      const signed = await hubspot(`/files/v3/files/${id}/signed-url`)
      const extension = String(signed.extension ?? '').replace(/[^a-z0-9]/gi, '').toLowerCase()
      Object.assign(entry, { name: signed.name, extension, size: signed.size ?? null })
      entry.local = `${id}${extension ? `.${extension}` : ''}`
      const path = `${FILES_DIR}/${entry.local}`
      const current = await stat(path).catch(() => null)
      if (current && (entry.size == null || current.size === entry.size)) {
        entry.status = 'descargado'
      } else {
        const bytes = await download(signed.url, path)
        entry.status = entry.size == null || bytes === entry.size ? 'descargado' : `tamaño distinto (${bytes} de ${entry.size})`
      }
    } catch (error) {
      entry.status = error.status === 404 ? 'no existe en HubSpot' : `error: ${describe(error)}`
      entry.local = ''
    }
    index.set(id, entry)
    if (++processed % 250 === 0) console.log(`${processed} de ${fileIds.size} (${Math.round((Date.now() - started) / 1000)} s)`)
  }
}))

// ---------------------------------------------------------------- índices
const entries = [...index.values()].sort((a, b) => a.id.localeCompare(b.id))
await writeFile(`${FILES_DIR}/indice.csv`, csv(
  ['file_id', 'nombre', 'extension', 'tamano_bytes', 'archivo_local', 'estado'],
  entries.map((entry) => [entry.id, entry.name, entry.extension, entry.size, entry.local, entry.status]),
))
await writeFile(`${FILES_DIR}/referencias.csv`, csv(['file_id', 'objeto', 'hubspot_id', 'propiedad'], references))

const byStatus = {}
for (const entry of entries) {
  const key = entry.status.startsWith('error') ? 'error' : entry.status.startsWith('tamaño') ? 'tamaño distinto' : entry.status
  byStatus[key] = (byStatus[key] ?? 0) + 1
}
const byObject = {}
for (const [id, object] of references) {
  byObject[object] ??= { references: 0, files: new Set(), downloaded: new Set() }
  byObject[object].references++
  byObject[object].files.add(id)
  if (index.get(id)?.status === 'descargado') byObject[object].downloaded.add(id)
}
const summary = {
  generatedAt: new Date().toISOString(),
  files: entries.length,
  references: references.length,
  bytes: entries.filter((entry) => entry.status === 'descargado').reduce((total, entry) => total + (entry.size ?? 0), 0),
  byStatus,
  byObject: Object.fromEntries(Object.entries(byObject).map(([object, value]) => [object, {
    references: value.references, files: value.files.size, downloaded: value.downloaded.size,
  }])),
}
await writeFile(`${FILES_DIR}/resumen.json`, JSON.stringify(summary, null, 2))
console.log(`\nListo: ${JSON.stringify(byStatus)}; ${(summary.bytes / 1024 ** 3).toFixed(2)} GB`)
console.log(`Índice: ${FILES_DIR}/indice.csv · referencias: ${FILES_DIR}/referencias.csv`)

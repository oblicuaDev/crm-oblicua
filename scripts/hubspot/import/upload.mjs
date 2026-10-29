// Sube a Supabase Storage los archivos descargados de HubSpot (la versión comprimida si existe) según .import/carga/attachments.csv:
// adjuntos admitidos tal cual, otros formatos dentro de un .zip y los de más de 20 MB al bucket
// del archivo histórico. Es reanudable: omite lo que ya está subido. Se ejecuta antes de hubspot:load.
// Requiere la clave de servicio (nunca en el cliente):
//   HUBSPOT_IMPORT_SUPABASE_URL y HUBSPOT_IMPORT_SERVICE_KEY en .env.local
// Uso: npm run hubspot:upload -- --org <uuid de la empresa>
import { readFile } from 'node:fs/promises'
import { crc32, deflateRawSync } from 'node:zlib'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from 'vite'
import { withRetry } from './shared.mjs'

const IMPORT_DIR = '.import'
const LOAD_DIR = '.import/carga'

const args = process.argv.slice(2)
const org = args[args.indexOf('--org') + 1]
const env = loadEnv('development', process.cwd(), 'HUBSPOT_')
if (!/^[0-9a-f-]{36}$/i.test(org ?? '') || !env.HUBSPOT_IMPORT_SUPABASE_URL || !env.HUBSPOT_IMPORT_SERVICE_KEY) {
  console.error('Uso: npm run hubspot:upload -- --org <uuid>')
  console.error('Requiere HUBSPOT_IMPORT_SUPABASE_URL y HUBSPOT_IMPORT_SERVICE_KEY en .env.local.')
  process.exit(1)
}
const supabase = createClient(env.HUBSPOT_IMPORT_SUPABASE_URL, env.HUBSPOT_IMPORT_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

// Zip de un solo archivo (deflate), suficiente para envolver formatos que el bucket no admite.
function zipSingle(name, data) {
  const fileName = Buffer.from(name, 'utf8')
  const compressed = deflateRawSync(data)
  const checksum = crc32(data)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8)
  local.writeUInt32LE(checksum >>> 0, 14); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(fileName.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8)
  central.writeUInt16LE(8, 10); central.writeUInt32LE(checksum >>> 0, 16); central.writeUInt32LE(compressed.length, 20)
  central.writeUInt32LE(data.length, 24); central.writeUInt16LE(fileName.length, 28)
  const centralOffset = local.length + fileName.length + compressed.length
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10)
  end.writeUInt32LE(central.length + fileName.length, 12); end.writeUInt32LE(centralOffset, 16)
  return Buffer.concat([local, fileName, compressed, central, fileName, end])
}

function parseCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === ',') { row.push(cell); cell = '' } else if (char === '\n') { row.push(cell); rows.push(row); row = []; cell = '' } else cell += char
  }
  const [header, ...body] = rows
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])))
}

// Nombres ya subidos en cada bucket, para no volver a enviar esos archivos.
async function existingNames(bucket) {
  const names = new Set()
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await withRetry(async () => {
      const response = await supabase.storage.from(bucket).list(`${org}/hubspot`, { limit: 1000, offset })
      if (response.error) throw response.error
      return response
    })
    if (error) throw error
    for (const item of data) names.add(`${org}/hubspot/${item.name}`)
    if (data.length < 1000) return names
  }
}

const rows = parseCsv(await readFile(`${LOAD_DIR}/attachments.csv`, 'utf8'))
const existing = Object.fromEntries(await Promise.all([...new Set(rows.map((row) => row.bucket))]
  .map(async (bucket) => [bucket, await existingNames(bucket)])))
const result = { subidos: 0, yaExistían: 0, errores: [] }
const queue = rows.filter((row) => !existing[row.bucket].has(`${org}/${row.object_path}`))
result.yaExistían = rows.length - queue.length
console.log(`Ya subidos: ${result.yaExistían} · por subir: ${queue.length}`)
// Pocos en paralelo: con más, la API de Storage agota sus conexiones a la base («Too many connections»).
await Promise.all(Array.from({ length: 3 }, async () => {
  while (queue.length) {
    const row = queue.shift()
    const path = `${org}/${row.object_path}`
    try {
      let body = await readFile(`${IMPORT_DIR}/${row.source_file}`)
      if (row.upload_mode === 'zip') body = zipSingle(row.file_name.replace(/\.zip$/, ''), body)
      // Storage devuelve las fallas de red y la saturación de conexiones como error; se lanzan para
      // que withRetry las reintente.
      const error = await withRetry(async () => {
        const response = await supabase.storage.from(row.bucket).upload(path, body, { contentType: row.mime_type, upsert: false })
        if (response.error && !/exists|duplicate/i.test(response.error.message)) throw response.error
        return response.error
      })
      if (!error) result.subidos++
      else if (/exists|duplicate/i.test(error.message)) result.yaExistían++
      else throw error
    } catch (error) {
      result.errores.push(`${row.file_id}: ${error.message}`)
    }
    const done = result.subidos + result.yaExistían + result.errores.length
    if (done % 100 === 0) console.log(`${done} de ${rows.length}`)
  }
}))
console.log(`Subidos: ${result.subidos} · ya existían: ${result.yaExistían} · errores: ${result.errores.length}`)
for (const error of result.errores.slice(0, 20)) console.log(`  ${error}`)
if (result.errores.length) process.exit(1)

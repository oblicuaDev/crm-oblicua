// Carga .import/carga/ sin enviar los datos por la conexión de Postgres (útil cuando el
// pooler va lento): convierte cada CSV en archivos NDJSON, los sube a Storage por HTTPS
// y la base los descarga ella misma con la extensión http, dentro de la red de
// Supabase. Después ejecuta el mismo load.sql que hubspot:load.
// Con --archivo-base <archive.csv> solo envía las filas del archivo histórico que
// cambiaron frente a una carga anterior (la base ya tiene las demás).
// Requiere HUBSPOT_IMPORT_DB_URL, HUBSPOT_IMPORT_SUPABASE_URL y HUBSPOT_IMPORT_SERVICE_KEY (.env.local).
// Uso: npm run hubspot:load-remote -- --org <uuid> --owner <uuid> [--archivo-base <ruta>]
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from 'vite'
import { STAGE, psqlEnv, withRetry } from './shared.mjs'

const LOAD_DIR = '.import/carga'
const OUT_DIR = `${LOAD_DIR}/remoto`
const BUCKET = 'hubspot-archive'
const CHUNK_BYTES = 16 * 1024 * 1024
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const args = process.argv.slice(2)
const option = (name) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : undefined
}
const org = option('org')
const owner = option('owner')
const archiveBase = option('archivo-base')
const env = loadEnv('development', process.cwd(), 'HUBSPOT_')
const db = env.HUBSPOT_IMPORT_DB_URL
if (!UUID_RE.test(org ?? '') || !UUID_RE.test(owner ?? '') || !db || !env.HUBSPOT_IMPORT_SUPABASE_URL || !env.HUBSPOT_IMPORT_SERVICE_KEY) {
  console.error('Uso: npm run hubspot:load-remote -- --org <uuid> --owner <uuid> [--archivo-base <archive.csv>]')
  console.error('Requiere HUBSPOT_IMPORT_DB_URL, HUBSPOT_IMPORT_SUPABASE_URL y HUBSPOT_IMPORT_SERVICE_KEY en .env.local.')
  process.exit(1)
}
const prepared = JSON.parse(await readFile(`${LOAD_DIR}/resumen.json`, 'utf8')).org
if (prepared !== org.toLowerCase()) {
  console.error(`La transformación se generó para la empresa ${prepared ?? '(desconocida)'}; ejecute hubspot:transform -- --org ${org}`)
  process.exit(1)
}

// ---------------------------------------------------------------- CSV de COPY → NDJSON
// Lee el CSV de transform.mjs por filas: vacío sin comillas es NULL y "" es texto vacío.
async function* csvRows(path) {
  let row = []
  let cell = ''
  let quoted = false
  let wasQuoted = false
  let pendingQuote = false
  const push = () => { row.push(cell === '' && !wasQuoted ? null : cell); cell = ''; wasQuoted = false }
  for await (const chunk of createReadStream(path, { encoding: 'utf8' })) {
    for (let i = 0; i < chunk.length; i++) {
      const char = chunk[i]
      if (pendingQuote) {
        pendingQuote = false
        if (char === '"') { cell += '"'; continue }
        quoted = false
      }
      if (quoted) {
        if (char === '"') pendingQuote = true
        else cell += char
      } else if (char === '"') { quoted = true; wasQuoted = true }
      else if (char === ',') push()
      else if (char === '\n') { push(); yield row; row = [] }
      else if (char !== '\r') cell += char
    }
  }
  if (pendingQuote) quoted = false
  if (cell !== '' || row.length) { push(); yield row }
}

// Literal de arreglo de Postgres ({a,"b c"}) a arreglo de JSON.
function pgArray(text) {
  if (text == null) return null
  const inner = text.slice(1, -1)
  const items = []
  let item = ''
  let quoted = false
  let any = false
  for (let i = 0; i < inner.length; i++) {
    const char = inner[i]
    if (quoted) {
      if (char === '\\') item += inner[++i]
      else if (char === '"') quoted = false
      else item += char
    } else if (char === '"') { quoted = true; any = true }
    else if (char === ',') { items.push(item); item = ''; any = false }
    else { item += char; any = true }
  }
  if (any || item) items.push(item)
  return items
}

const columnsOf = (table) => STAGE[table].split(',').map((column) => {
  const [name, ...type] = column.trim().split(' ')
  return { name, type: type.join(' ') }
})

// Filas del archivo histórico de la carga anterior (clave → huella), para enviar solo lo que cambió.
const baseArchive = new Map()
if (archiveBase) {
  let header = null
  for await (const row of csvRows(archiveBase)) {
    if (!header) { header = row; continue }
    baseArchive.set(`${row[0]}|${row[1]}`, createHash('sha1').update(JSON.stringify(row)).digest('hex'))
  }
  console.log(`Archivo histórico anterior: ${baseArchive.size} filas (${archiveBase})`)
}

await rm(OUT_DIR, { recursive: true, force: true })
await mkdir(OUT_DIR, { recursive: true })
const files = []
for (const table of Object.keys(STAGE)) {
  const columns = columnsOf(table)
  let header = null
  let part = 0
  let buffer = []
  let size = 0
  let rows = 0
  let skipped = 0
  const flush = async () => {
    if (!buffer.length) return
    const name = `${table}.${String(++part).padStart(3, '0')}.ndjson`
    await writeFile(`${OUT_DIR}/${name}`, buffer.join(''))
    files.push({ table, name, bytes: size })
    buffer = []
    size = 0
  }
  for await (const row of csvRows(`${LOAD_DIR}/${table}.csv`)) {
    if (!header) { header = row; continue }
    if (table === 'archive' && archiveBase
      && baseArchive.get(`${row[0]}|${row[1]}`) === createHash('sha1').update(JSON.stringify(row)).digest('hex')) {
      skipped++
      continue
    }
    const record = {}
    columns.forEach(({ name, type }, i) => {
      const value = row[header.indexOf(name)] ?? null
      record[name] = value == null ? null
        : type.endsWith('[]') ? pgArray(value)
        : type === 'jsonb' ? JSON.parse(value)
        : value
    })
    const line = `${JSON.stringify(record)}\n`
    buffer.push(line)
    size += Buffer.byteLength(line)
    rows++
    if (size >= CHUNK_BYTES) await flush()
  }
  await flush()
  console.log(`  ${table}: ${rows} filas${skipped ? ` (${skipped} sin cambios, no se envían)` : ''}`)
}
const totalMb = files.reduce((sum, file) => sum + file.bytes, 0) / 1048576
console.log(`Archivos NDJSON: ${files.length} (${totalMb.toFixed(1)} MB)`)
// Para revisar la conversión sin subir nada.
if (args.includes('--solo-preparar')) process.exit(0)

// ---------------------------------------------------------------- subida a Storage
const supabase = createClient(env.HUBSPOT_IMPORT_SUPABASE_URL, env.HUBSPOT_IMPORT_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const folder = `_carga/${org}/${new Date().toISOString().replace(/[:.]/g, '-')}`
const started = Date.now()
for (const file of files) {
  file.path = `${folder}/${file.name}`
  const body = await readFile(`${OUT_DIR}/${file.name}`)
  await withRetry(async () => {
    const { error } = await supabase.storage.from(BUCKET).upload(file.path, body, { contentType: 'text/plain; charset=utf-8', upsert: true })
    if (error) throw error
  })
  const { data, error } = await withRetry(() => supabase.storage.from(BUCKET).createSignedUrl(file.path, 6 * 3600))
  if (error) throw error
  file.url = data.signedUrl
}
console.log(`Subidos a Storage en ${Math.round((Date.now() - started) / 1000)} s.`)

// ---------------------------------------------------------------- script de psql
const literal = (text) => `'${text.replaceAll("'", "''")}'`
const lines = [
  '\\set ON_ERROR_STOP on',
  'set client_min_messages = warning;',
  'set statement_timeout = 0;',
  'set idle_in_transaction_session_timeout = 0;',
  // La base descarga los NDJSON de Storage (red interna de Supabase, no la conexión de psql).
  'create extension if not exists http with schema extensions;',
  "select extensions.http_set_curlopt('CURLOPT_TIMEOUT', '600');",
  'drop schema if exists hubspot_stage cascade;',
  'create schema hubspot_stage;',
  'revoke all on schema hubspot_stage from public, anon, authenticated;',
  `create function hubspot_stage.fetch(p_url text) returns text language plpgsql as $$
declare
  response extensions.http_response;
begin
  response := extensions.http_get(p_url);
  if response.status <> 200 then raise exception 'HTTP % al leer un archivo de la carga', response.status; end if;
  return response.content;
end;
$$;`,
]
for (const table of Object.keys(STAGE)) {
  const extra = table === 'archive' ? ', n bigint generated always as identity' : ''
  lines.push(`create unlogged table hubspot_stage.${table} (${STAGE[table]}${extra});`)
  const names = columnsOf(table).map(({ name }) => name)
  const parts = files.filter((file) => file.table === table)
  parts.forEach((file, i) => {
    lines.push(`\\echo '  ${table} ${i + 1} de ${parts.length} (${(file.bytes / 1048576).toFixed(1)} MB)'`)
    lines.push(`insert into hubspot_stage.${table} (${names.join(', ')})
select ${names.map((name) => `r.${name}`).join(', ')}
from string_to_table(hubspot_stage.fetch(${literal(file.url)}), E'\\n') line
cross join lateral jsonb_populate_record(null::hubspot_stage.${table}, line::jsonb) r
where line <> '';`)
  })
}
lines.push('drop function hubspot_stage.fetch(text);')
lines.push('create index on hubspot_stage.archive(n);')
lines.push('analyze hubspot_stage.custom_values; analyze hubspot_stage.activities; analyze hubspot_stage.archive;')
lines.push(`\\echo 'Datos en la base. Insertando en una sola transacción (puede tardar unos minutos)...'`)
lines.push(`\\i '${resolve('scripts/hubspot/import/load.sql').replaceAll('\\', '/')}'`)
lines.push('drop schema hubspot_stage cascade;')
const script = `${OUT_DIR}/_load.psql`
await writeFile(script, `${lines.join('\n')}\n`)

console.log('La base descarga los datos y los carga; no cierre la ventana:')
const psql = spawn('psql', [db, '-X', '-q', '-v', `org=${org}`, '-v', `owner=${owner}`, '-f', script],
  { stdio: 'inherit', env: await psqlEnv(db) })
const code = await new Promise((done) => psql.on('close', done))
const seconds = Math.round((Date.now() - started) / 1000)
if (code !== 0) {
  console.error(`\nLa carga falló (código ${code}, ${seconds} s). Lo que no terminó se revirtió; repetir el comando continúa sin duplicar.`)
  console.error(`Los archivos quedan en ${BUCKET}/${folder} hasta una carga exitosa.`)
  process.exit(code ?? 1)
}
// Los NDJSON tienen datos personales: se borran de Storage al terminar.
const { error } = await supabase.storage.from(BUCKET).remove(files.map((file) => file.path))
if (error) console.error(`No se pudieron borrar los archivos temporales de ${BUCKET}/${folder}: ${error.message}`)
console.log(`\nCarga terminada en ${seconds} s. Siguiente paso: npm run hubspot:reassign y hubspot:verify -- --org ${org}`)

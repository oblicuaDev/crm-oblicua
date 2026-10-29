// Borra de Storage los archivos de la importación que ningún registro usa (p. ej. copias de
// una subida anterior a la compresión). Un objeto bajo <empresa>/hubspot/ se conserva si lo
// referencia public.attachments o si está en .import/carga/attachments.csv (los del bucket del
// archivo histórico). Sin --confirmar solo muestra qué borraría; la lista queda en
// .import/carga/huerfanos-storage.csv.
// Usa HUBSPOT_IMPORT_DB_URL, HUBSPOT_IMPORT_SUPABASE_URL y HUBSPOT_IMPORT_SERVICE_KEY (.env.local).
// Uso: npm run hubspot:prune -- --org <uuid> [--confirmar]
import { spawn } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from 'vite'
import { psqlEnv, withRetry } from './shared.mjs'

const LOAD_DIR = '.import/carga'
const BUCKETS = ['record-attachments', 'hubspot-archive']

const args = process.argv.slice(2)
const org = args[args.indexOf('--org') + 1]
const confirmed = args.includes('--confirmar')
const env = loadEnv('development', process.cwd(), 'HUBSPOT_')
const db = env.HUBSPOT_IMPORT_DB_URL
if (!/^[0-9a-f-]{36}$/i.test(org ?? '') || !db || !env.HUBSPOT_IMPORT_SUPABASE_URL || !env.HUBSPOT_IMPORT_SERVICE_KEY) {
  console.error('Uso: npm run hubspot:prune -- --org <uuid> [--confirmar]')
  console.error('Requiere HUBSPOT_IMPORT_DB_URL, HUBSPOT_IMPORT_SUPABASE_URL y HUBSPOT_IMPORT_SERVICE_KEY.')
  process.exit(1)
}

const dbEnv = await psqlEnv(db)
// Solo lecturas: se reintentan si la conexión se cae.
const json = (sql) => withRetry(() => query(sql))
function query(sql) {
  return new Promise((done, fail) => {
    const child = spawn('psql', [db, '-X', '-q', '-tA', '-v', 'ON_ERROR_STOP=1', '-v', `org=${org}`], { env: dbEnv })
    let out = ''
    let err = ''
    child.stdout.on('data', (chunk) => { out += chunk })
    child.stderr.on('data', (chunk) => { err += chunk })
    child.on('close', (code) => (code === 0 ? done(JSON.parse(out.trim() || '[]')) : fail(new Error(err.trim()))))
    child.stdin.end(`select coalesce(json_agg(t), '[]') from (${sql}) t;\n`)
  })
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

const objects = await json(`select bucket_id as bucket, name, coalesce((metadata->>'size')::bigint, 0) as size, created_at
  from storage.objects where bucket_id in (${BUCKETS.map((b) => `'${b}'`).join(', ')}) and name like :'org' || '/hubspot/%'`)
const referenced = new Set((await json(`select storage_path from public.attachments where organization_id = :'org'`))
  .map((row) => `record-attachments|${row.storage_path}`))
for (const row of parseCsv(await readFile(`${LOAD_DIR}/attachments.csv`, 'utf8'))) {
  referenced.add(`${row.bucket}|${org}/${row.object_path}`)
}

const orphans = objects.filter((o) => !referenced.has(`${o.bucket}|${o.name}`))
const megabytes = (bytes) => (bytes / 1048576).toFixed(1)
console.log(`Objetos de la importación en Storage: ${objects.length} · sin uso: ${orphans.length} (${megabytes(orphans.reduce((s, o) => s + Number(o.size), 0))} MB)`)
for (const bucket of BUCKETS) {
  const list = orphans.filter((o) => o.bucket === bucket)
  if (list.length) console.log(`  ${bucket}: ${list.length} (${megabytes(list.reduce((s, o) => s + Number(o.size), 0))} MB)`)
}
await writeFile(`${LOAD_DIR}/huerfanos-storage.csv`, `bucket,name,size_bytes,created_at\n${orphans
  .map((o) => `${o.bucket},${o.name},${o.size},${o.created_at}`).join('\n')}\n`)
console.log(`Lista: ${LOAD_DIR}/huerfanos-storage.csv`)
if (!confirmed || !orphans.length) {
  if (orphans.length) console.log('\nNo se borró nada. Para borrar, repita el comando con --confirmar.')
  process.exit(0)
}

const supabase = createClient(env.HUBSPOT_IMPORT_SUPABASE_URL, env.HUBSPOT_IMPORT_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})
let removed = 0
for (const bucket of BUCKETS) {
  const names = orphans.filter((o) => o.bucket === bucket).map((o) => o.name)
  for (let i = 0; i < names.length; i += 100) {
    const data = await withRetry(async () => {
      const response = await supabase.storage.from(bucket).remove(names.slice(i, i + 100))
      if (response.error) throw response.error
      return response.data
    })
    removed += data.length
  }
}
console.log(`Borrados: ${removed} de ${orphans.length}`)
if (removed !== orphans.length) process.exit(1)

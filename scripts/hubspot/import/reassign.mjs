// Reasigna los registros importados que quedaron con el usuario de importación a los usuarios
// creados después de la carga (hubspot:users). Toma el responsable de HubSpot de cada registro de
// .import/carga/ (salida de transform.mjs) y solo cambia los que siguen con --owner.
// Sin --confirmar hace todo dentro de una transacción, muestra cuántos cambiaría y la revierte.
// Usa HUBSPOT_IMPORT_DB_URL (.env.local) o --db.
// Uso: npm run hubspot:reassign -- --org <uuid> --owner <uuid del usuario de importación> [--confirmar]
import { spawn } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { loadEnv } from 'vite'
import { psqlEnv } from './shared.mjs'

const LOAD_DIR = '.import/carga'
// CSV de la transformación con owner_email, por tabla del CRM.
const SOURCES = ['contacts', 'companies', 'deals', 'invoices', 'activities', 'tasks']

const args = process.argv.slice(2)
const option = (name) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : undefined
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const org = option('org')
const owner = option('owner')
const confirmed = args.includes('--confirmar')
const db = option('db') ?? loadEnv('development', process.cwd(), 'HUBSPOT_').HUBSPOT_IMPORT_DB_URL
if (!UUID_RE.test(org ?? '') || !UUID_RE.test(owner ?? '') || !db) {
  console.error('Uso: npm run hubspot:reassign -- --org <uuid> --owner <uuid> [--confirmar]  (requiere HUBSPOT_IMPORT_DB_URL)')
  process.exit(1)
}
const prepared = JSON.parse(await readFile(`${LOAD_DIR}/resumen.json`, 'utf8')).org
if (prepared !== org.toLowerCase()) {
  console.error(`La transformación se generó para la empresa ${prepared ?? '(desconocida)'}.`)
  process.exit(1)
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
  return rows
}

const lines = ['kind,id,owner_email']
for (const kind of SOURCES) {
  const [header, ...rows] = parseCsv(await readFile(`${LOAD_DIR}/${kind}.csv`, 'utf8'))
  const id = header.indexOf('id')
  const email = header.indexOf('owner_email')
  for (const row of rows) if (row[email]) lines.push(`${kind},${row[id]},${row[email].trim().toLowerCase()}`)
}
const ownersFile = resolve(LOAD_DIR, '_reassign.csv').replaceAll('\\', '/')
await writeFile(ownersFile, `${lines.join('\n')}\n`)

const script = `${LOAD_DIR}/_reassign.psql`
await writeFile(script, [
  '\\set ON_ERROR_STOP on',
  'set client_min_messages = warning;',
  'set statement_timeout = 0;',
  'create temp table hubspot_reassign (kind text, id uuid, owner_email text);',
  `\\copy hubspot_reassign from '${ownersFile}' with (format csv, header true)`,
  `\\i '${resolve('scripts/hubspot/import/reassign.sql').replaceAll('\\', '/')}'`,
].join('\n') + '\n')

const psql = spawn('psql', [db, '-X', '-q', '-v', `org=${org}`, '-v', `owner=${owner}`,
  '-v', `fin=${confirmed ? 'commit' : 'rollback'}`, '-f', script], { stdio: 'inherit', env: await psqlEnv(db) })
const code = await new Promise((done) => psql.on('close', done))
if (code !== 0) {
  console.error(`\nLa reasignación falló (código ${code}); no cambió nada.`)
  process.exit(code ?? 1)
}
console.log(confirmed ? '\nReasignación guardada.' : '\nNo se cambió nada. Para guardar, repita el comando con --confirmar.')

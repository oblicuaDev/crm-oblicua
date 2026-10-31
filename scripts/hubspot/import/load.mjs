// Carga .import/carga/ (salida de transform.mjs) en la base con psql: crea el esquema
// hubspot_stage, copia los CSV y ejecuta load.sql (registros en una transacción, archivo
// histórico en lotes).
// Requiere psql en el PATH y la conexión directa de Postgres (no la URL de la API):
//   HUBSPOT_IMPORT_DB_URL=postgresql://... en .env.local, o --db <url>
// Uso: npm run hubspot:load -- --org <uuid de la empresa> --owner <uuid del usuario de importación>
import { spawn } from 'node:child_process'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { loadEnv } from 'vite'
import { psqlEnv } from './shared.mjs'

const LOAD_DIR = '.import/carga'

// Columnas y tipos de cada CSV, en el mismo orden que transform.mjs.
const STAGE = {
  custom_fields: 'id uuid, object_type text, field_key text, label text, field_type text, options text[], description text, group_name text, admin_only boolean',
  contacts: 'id uuid, hubspot_id text, first_name text, last_name text, email text, phone text, owner_email text, created_at timestamptz, updated_at timestamptz',
  companies: 'id uuid, hubspot_id text, name text, domain text, owner_email text, created_at timestamptz, updated_at timestamptz',
  custom_values: 'object_type text, record_id uuid, field_key text, value text',
  contact_companies: 'contact_id uuid, company_id uuid, created_at timestamptz',
  pipelines: 'id uuid, name text, position integer',
  pipeline_stages: 'id uuid, pipeline_id uuid, name text, position integer, outcome text',
  deals: 'id uuid, hubspot_id text, name text, amount bigint, pipeline_id uuid, stage_id uuid, owner_email text, created_at timestamptz, updated_at timestamptz',
  deal_contacts: 'deal_id uuid, contact_id uuid, created_at timestamptz',
  deal_companies: 'deal_id uuid, company_id uuid, created_at timestamptz',
  activities: 'id uuid, hubspot_object text, hubspot_id text, activity_type text, contact_id uuid, company_id uuid, deal_id uuid, title text, body_html text, occurred_at timestamptz, call_direction text, participant_contact_ids uuid[], owner_email text, created_at timestamptz',
  task_types: 'type_key text, name text, system_key text',
  tasks: 'id uuid, hubspot_id text, title text, description text, type_key text, status text, due_at timestamptz, completed_at timestamptz, owner_email text, created_at timestamptz, updated_at timestamptz',
  task_links: 'task_id uuid, record_type text, record_id uuid, created_at timestamptz',
  products: 'id uuid, hubspot_id text, name text, code text, description text, unit_price numeric, tax_rate numeric, created_at timestamptz, updated_at timestamptz',
  invoices: 'id uuid, hubspot_id text, number text, status text, issue_date date, due_date date, paid_on date, owner_email text, contact_id uuid, company_id uuid, notes text, client_document text, client_contact_info text, seller_name text, point_of_sale text, created_at timestamptz, updated_at timestamptz',
  invoice_items: 'id uuid, hubspot_id text, invoice_id uuid, product_id uuid, position integer, name text, description text, quantity numeric, unit_price numeric, discount_pct numeric, tax_rate numeric, created_at timestamptz',
  attachments: 'id uuid, file_id text, contact_id uuid, company_id uuid, deal_id uuid, activity_id uuid, bucket text, object_path text, file_name text, mime_type text, size_bytes bigint, upload_mode text, source_file text, owner_email text, created_at timestamptz, field_key text',
  archive: 'object_type text, hubspot_id text, properties jsonb, associations jsonb, crm_table text, crm_id uuid, status text, reason text',
  adjustments: 'object_type text, hubspot_id text, field text, rule text, original_value text',
}

const args = process.argv.slice(2)
const option = (name) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : undefined
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const org = option('org')
const owner = option('owner')
const db = option('db') ?? loadEnv('development', process.cwd(), 'HUBSPOT_').HUBSPOT_IMPORT_DB_URL
if (!UUID_RE.test(org ?? '') || !UUID_RE.test(owner ?? '') || !db) {
  console.error('Uso: npm run hubspot:load -- --org <uuid> --owner <uuid> [--db <postgresql://...>]')
  console.error('La conexión también puede ir en HUBSPOT_IMPORT_DB_URL (.env.local).')
  process.exit(1)
}

// Los IDs de la transformación dependen de la empresa: no se cargan en otra.
const prepared = JSON.parse(await readFile(`${LOAD_DIR}/resumen.json`, 'utf8')).org
if (prepared !== org.toLowerCase()) {
  console.error(`La transformación se generó para la empresa ${prepared ?? '(desconocida)'}; ejecute hubspot:transform -- --org ${org}`)
  process.exit(1)
}

// El staging se crea y se llena fuera de la transacción; load.sql hace la carga atómica.
const lines = [
  '\\set ON_ERROR_STOP on',
  'set client_min_messages = warning;',
  // El rol tiene statement_timeout de 2 min; enviar y cargar cientos de MB por la red tarda más.
  // Solo afecta esta sesión.
  'set statement_timeout = 0;',
  'set idle_in_transaction_session_timeout = 0;',
  'drop schema if exists hubspot_stage cascade;',
  'create schema hubspot_stage;',
  'revoke all on schema hubspot_stage from public, anon, authenticated;',
]
// unlogged: el staging no escribe WAL (son cientos de MB y se borra al terminar).
// n numera el archivo histórico para cargarlo por lotes.
for (const [table, columns] of Object.entries(STAGE)) {
  const extra = table === 'archive' ? ', n bigint generated always as identity' : ''
  lines.push(`create unlogged table hubspot_stage.${table} (${columns}${extra});`)
  const names = columns.split(',').map((column) => column.trim().split(' ')[0]).join(', ')
  const file = resolve(LOAD_DIR, `${table}.csv`).replaceAll('\\', '/')
  // Avance visible: enviar los CSV a una base remota toma varios minutos (el archivo histórico pesa cientos de MB).
  lines.push(`\\echo '  enviando ${table} (${((await stat(file)).size / 1048576).toFixed(1)} MB)'`)
  lines.push(`\\copy hubspot_stage.${table} (${names}) from '${file}' with (format csv, header true)`)
}
lines.push('create index on hubspot_stage.archive(n);')
lines.push('analyze hubspot_stage.custom_values; analyze hubspot_stage.activities; analyze hubspot_stage.archive;')
lines.push(`\\echo 'Datos enviados. Insertando en una sola transacción (puede tardar unos minutos)...'`)
lines.push(`\\i '${resolve('scripts/hubspot/import/load.sql').replaceAll('\\', '/')}'`)
lines.push('drop schema hubspot_stage cascade;')
const script = `${LOAD_DIR}/_load.psql`
await writeFile(script, `${lines.join('\n')}\n`)

console.log('Enviando los datos a la base (puede tardar más de 30 minutos); no cierre la ventana:')
const started = Date.now()
const psql = spawn('psql', [db, '-X', '-q', '-v', `org=${org}`, '-v', `owner=${owner}`, '-f', script],
  { stdio: 'inherit', env: await psqlEnv(db) })
const code = await new Promise((done) => psql.on('close', done))
const seconds = Math.round((Date.now() - started) / 1000)
if (code !== 0) {
  console.error(`\nLa carga falló (código ${code}, ${seconds} s). Lo que no terminó se revirtió; repetir el comando`
    + ' continúa sin duplicar (si el fallo fue en el archivo histórico, los registros del CRM ya quedaron cargados).')
  process.exit(code ?? 1)
}
console.log(`\nCarga terminada en ${seconds} s. Siguiente paso: npm run hubspot:verify -- --org ${org}`)

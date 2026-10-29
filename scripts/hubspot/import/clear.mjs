// Borra los datos de prueba de una empresa antes de la importación (ver clear.sql): primero
// muestra qué se borraría; con --confirmar borra los archivos de Storage y luego los registros.
// Se niega si la empresa ya tiene datos importados de HubSpot.
// Usa HUBSPOT_IMPORT_DB_URL, HUBSPOT_IMPORT_SUPABASE_URL y HUBSPOT_IMPORT_SERVICE_KEY (.env.local).
// Uso: npm run hubspot:clear -- --org <uuid> [--confirmar]
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from 'vite'
import { psqlEnv } from './shared.mjs'

const args = process.argv.slice(2)
const org = args[args.indexOf('--org') + 1]
const confirmed = args.includes('--confirmar')
const env = loadEnv('development', process.cwd(), 'HUBSPOT_')
const db = env.HUBSPOT_IMPORT_DB_URL
if (!/^[0-9a-f-]{36}$/i.test(org ?? '') || !db) {
  console.error('Uso: npm run hubspot:clear -- --org <uuid> [--confirmar]  (requiere HUBSPOT_IMPORT_DB_URL)')
  process.exit(1)
}

const dbEnv = await psqlEnv(db)
function psql(extra) {
  return new Promise((done, fail) => {
    const child = spawn('psql', [db, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-v', `org=${org}`, ...extra], { env: dbEnv })
    let out = ''
    let err = ''
    child.stdout.on('data', (chunk) => { out += chunk })
    child.stderr.on('data', (chunk) => { err += chunk })
    child.on('close', (code) => (code === 0 ? done(out) : fail(new Error(err.trim() || `psql terminó con código ${code}`))))
  })
}
const json = async (sql) => JSON.parse((await psql(['-tA', '-c', `select coalesce(json_agg(t), '[]') from (${sql}) t`])).trim())

const ORG = `'${org}'::uuid`
const [summary] = await json(`select o.name as empresa,
  (select count(*) from public.contacts where organization_id = ${ORG}) as contactos,
  (select count(*) from public.companies where organization_id = ${ORG}) as empresas,
  (select count(*) from public.deals where organization_id = ${ORG}) as negocios,
  (select count(*) from public.activities where organization_id = ${ORG}) as actividades,
  (select count(*) from public.tasks where organization_id = ${ORG}) as tareas,
  (select count(*) from public.invoices where organization_id = ${ORG}) as facturas,
  (select count(*) from public.products where organization_id = ${ORG}) as productos,
  (select count(*) from public.attachments where organization_id = ${ORG}) as adjuntos,
  (select count(*) from hubspot_archive.records where organization_id = ${ORG}) as importados
  from public.organizations o where o.id = ${ORG}`)
if (!summary) {
  console.error('La empresa no existe.')
  process.exit(1)
}
console.log(`Empresa: ${summary.empresa}`)
for (const [key, value] of Object.entries(summary)) if (key !== 'empresa' && key !== 'importados') console.log(`  ${key}: ${value}`)
if (Number(summary.importados)) {
  console.error('La empresa ya tiene datos importados de HubSpot; este borrado es solo para antes de importar.')
  process.exit(1)
}
if (!confirmed) {
  console.log('\nNo se borró nada. Para borrar, repita el comando con --confirmar.')
  process.exit(0)
}

const paths = (await json(`select storage_path from public.attachments where organization_id = ${ORG}`)).map((row) => row.storage_path)
if (paths.length) {
  if (!env.HUBSPOT_IMPORT_SUPABASE_URL || !env.HUBSPOT_IMPORT_SERVICE_KEY) {
    console.error('Hay adjuntos: se necesitan HUBSPOT_IMPORT_SUPABASE_URL y HUBSPOT_IMPORT_SERVICE_KEY para borrar los archivos.')
    process.exit(1)
  }
  const supabase = createClient(env.HUBSPOT_IMPORT_SUPABASE_URL, env.HUBSPOT_IMPORT_SERVICE_KEY, { auth: { persistSession: false } })
  const { error } = await supabase.storage.from('record-attachments').remove(paths)
  if (error) throw error
  console.log(`Archivos borrados de Storage: ${paths.length}`)
}
await psql(['-f', resolve('scripts/hubspot/import/clear.sql')])
console.log('Datos de prueba borrados. Usuarios, pipelines, campos personalizados y webhooks se conservan.')

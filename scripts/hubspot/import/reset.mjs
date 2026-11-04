// Borra los registros comerciales de una empresa para volver a importar desde HubSpot
// (ver reset.sql): primero muestra qué se borraría; con --confirmar lo borra.
// A diferencia de clear.mjs, sirve aunque ya haya datos importados y no toca los
// archivos de Storage: la carga vuelve a enlazarlos y upload.mjs solo sube los nuevos.
// Usa HUBSPOT_IMPORT_DB_URL (.env.local).
// Uso: npm run hubspot:reset -- --org <uuid> [--confirmar]
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { loadEnv } from 'vite'
import { psqlEnv } from './shared.mjs'

const args = process.argv.slice(2)
const org = args[args.indexOf('--org') + 1]
const confirmed = args.includes('--confirmar')
const db = loadEnv('development', process.cwd(), 'HUBSPOT_').HUBSPOT_IMPORT_DB_URL
if (!/^[0-9a-f-]{36}$/i.test(org ?? '') || !db) {
  console.error('Uso: npm run hubspot:reset -- --org <uuid> [--confirmar]  (requiere HUBSPOT_IMPORT_DB_URL)')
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
  (select count(*) from public.quotes where organization_id = ${ORG}) as cotizaciones,
  (select count(*) from public.activity_comments where organization_id = ${ORG}) as comentarios,
  (select count(*) from public.products where organization_id = ${ORG}) as productos,
  (select count(*) from public.attachments where organization_id = ${ORG}) as adjuntos
  from public.organizations o where o.id = ${ORG}`)
if (!summary) {
  console.error('La empresa no existe.')
  process.exit(1)
}
console.log(`Empresa: ${summary.empresa}`)
for (const [key, value] of Object.entries(summary)) if (key !== 'empresa') console.log(`  ${key}: ${value}`)
console.log('Se conservan usuarios, configuración, archivo histórico de HubSpot y los archivos de Storage.')
if (!confirmed) {
  console.log('\nNo se borró nada. Para borrar, repita el comando con --confirmar.')
  process.exit(0)
}
await psql(['-f', resolve('scripts/hubspot/import/reset.sql')])
console.log('Registros borrados. Siguiente paso: npm run hubspot:load -- --org <uuid>.')

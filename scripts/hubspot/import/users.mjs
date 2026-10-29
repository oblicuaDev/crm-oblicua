// Crea en el CRM los usuarios de los asesores de HubSpot sin enviarles correo, para que la carga
// les asigne sus registros. Usa el flujo de invitaciones del CRM: registra la invitación y crea el
// usuario en Auth; la base le crea un perfil pendiente (is_pending) en la empresa. Cada persona lo
// activa después con «¿Olvidaste tu contraseña?», que la lleva a /join para completar su perfil.
// Lee las filas con «crear = sí» de .import/usuarios-a-crear.csv. Sin --confirmar solo muestra qué haría.
// Usa HUBSPOT_IMPORT_DB_URL, HUBSPOT_IMPORT_SUPABASE_URL y HUBSPOT_IMPORT_SERVICE_KEY (.env.local).
// Uso: npm run hubspot:users -- --org <uuid> --invited-by <uuid del administrador> [--confirmar]
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from 'vite'
import { psqlEnv, withRetry } from './shared.mjs'

const args = process.argv.slice(2)
const option = (name) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : undefined
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const org = option('org')
const invitedBy = option('invited-by')
const confirmed = args.includes('--confirmar')
const env = loadEnv('development', process.cwd(), 'HUBSPOT_')
if (!UUID_RE.test(org ?? '') || !UUID_RE.test(invitedBy ?? '') || !env.HUBSPOT_IMPORT_DB_URL
  || !env.HUBSPOT_IMPORT_SUPABASE_URL || !env.HUBSPOT_IMPORT_SERVICE_KEY) {
  console.error('Uso: npm run hubspot:users -- --org <uuid> --invited-by <uuid> [--confirmar]')
  console.error('Requiere HUBSPOT_IMPORT_DB_URL, HUBSPOT_IMPORT_SUPABASE_URL y HUBSPOT_IMPORT_SERVICE_KEY.')
  process.exit(1)
}

const dbEnv = await psqlEnv(env.HUBSPOT_IMPORT_DB_URL)
// Devuelve el resultado como JSON; con raw = true la consulta ya entrega ese JSON (p. ej. un insert en un CTE).
function psqlJson(sql, variables = {}, raw = false) {
  return new Promise((done, fail) => {
    const vars = Object.entries(variables).flatMap(([key, value]) => ['-v', `${key}=${value}`])
    const child = spawn('psql', [env.HUBSPOT_IMPORT_DB_URL, '-X', '-q', '-tA', '-v', 'ON_ERROR_STOP=1', ...vars],
      { env: dbEnv })
    let out = ''
    let err = ''
    child.stdout.on('data', (chunk) => { out += chunk })
    child.stderr.on('data', (chunk) => { err += chunk })
    child.on('close', (code) => (code === 0 ? done(JSON.parse(out.trim() || '[]')) : fail(new Error(err.trim()))))
    child.stdin.end(raw ? `${sql};\n` : `select coalesce(json_agg(t), '[]') from (${sql}) t;\n`)
  })
}
// Los nombres van como literales en el SQL (UTF-8): en Windows los argumentos de psql con tildes
// llegan con otra codificación.
const literal = (value) => `'${String(value).replaceAll("'", "''")}'`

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
    else if (char === ',') { row.push(cell); cell = '' } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += char
  }
  return rows.slice(1).filter((r) => r.length >= 6)
}

// Nombre de HubSpot → nombre y apellido; en mayúsculas sostenidas se pasa a nombre propio.
function splitName(name, email) {
  const clean = name.trim()
  const proper = clean === clean.toUpperCase() ? clean.toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()) : clean
  const [first, ...rest] = proper.split(/\s+/).filter(Boolean)
  return { first: (first || email.split('@')[0]).slice(0, 80), last: (rest.join(' ') || '-').slice(0, 80) }
}

const people = parseCsv((await readFile('.import/usuarios-a-crear.csv', 'utf8')).replace(/^﻿/, ''))
  .filter((row) => row[5] === 'sí')
  .map(([email, name]) => ({ email: email.trim().toLowerCase(), ...splitName(name, email.trim().toLowerCase()) }))

const [admin] = await psqlJson(`select p.id from public.profiles p where p.id = :'invited_by'::uuid
  and p.organization_id = :'org'::uuid and p.role in ('superadmin', 'admin') and p.deleted_at is null`, { org, invited_by: invitedBy })
if (!admin) {
  console.error('--invited-by debe ser superadmin o admin activo de la empresa.')
  process.exit(1)
}
const existing = new Map((await psqlJson(`select lower(u.email) as email, p.organization_id, p.is_pending
  from auth.users u left join public.profiles p on p.id = u.id`)).map((row) => [row.email, row]))

const toCreate = []
for (const person of people) {
  const current = existing.get(person.email)
  if (!current) toCreate.push(person)
  else if (current.organization_id === org) console.log(`  ya existe en la empresa: ${person.email}${current.is_pending ? ' (pendiente)' : ''}`)
  else console.log(`  OMITIDO, ya tiene cuenta en otra empresa: ${person.email}`)
}
console.log(`Usuarios a crear: ${toCreate.length} de ${people.length} marcados con «crear = sí».`)
if (!confirmed) {
  for (const person of toCreate) console.log(`  ${person.email} · ${person.first} ${person.last}`)
  console.log('\nNo se creó nada. Para crearlos, repita el comando con --confirmar.')
  process.exit(0)
}

const supabase = createClient(env.HUBSPOT_IMPORT_SUPABASE_URL, env.HUBSPOT_IMPORT_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})
let created = 0
const failures = []
for (const person of toCreate) {
  try {
    await psqlJson(`with t as (
        insert into public.member_invitations(organization_id, email, role, first_name, last_name, invited_by)
        select :'org'::uuid, :'email', 'sales', ${literal(person.first)}, ${literal(person.last)}, :'invited_by'::uuid
        where not exists (select 1 from public.member_invitations where organization_id = :'org'::uuid
          and lower(email) = :'email' and accepted_at is null)
        returning id)
      select coalesce(json_agg(t), '[]') from t`,
    { org, email: person.email, invited_by: invitedBy }, true)
    // createUser no envía correo; el disparador de Auth crea el perfil pendiente con la invitación.
    await withRetry(async () => {
      const { error } = await supabase.auth.admin.createUser({ email: person.email, email_confirm: true })
      if (error) throw error
    })
    created++
  } catch (error) {
    failures.push(`${person.email}: ${error.message}`)
  }
}
const profiles = await psqlJson(`select lower(u.email) as email from public.profiles p join auth.users u on u.id = p.id
  where p.organization_id = :'org'::uuid and p.is_pending and p.deleted_at is null`, { org })
const pending = new Set(profiles.map((row) => row.email))
const missing = toCreate.filter((person) => !failures.some((f) => f.startsWith(person.email)) && !pending.has(person.email))
console.log(`Creados: ${created} · con perfil pendiente en la empresa: ${toCreate.filter((p) => pending.has(p.email)).length}`)
for (const failure of failures) console.log(`  ERROR ${failure}`)
for (const person of missing) console.log(`  SIN PERFIL ${person.email}`)
if (failures.length || missing.length) process.exit(1)

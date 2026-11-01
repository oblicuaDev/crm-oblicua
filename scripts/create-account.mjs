// Da de alta una empresa nueva con su superadmin. El registro público está
// cerrado: la cuenta se crea con la clave de servicio y la persona recibe un
// correo de invitación que la lleva a /reset-password para elegir su contraseña.
// El trigger register_account crea la empresa y el perfil con los datos de
// user_metadata, igual que hacía el antiguo /register.
//
//   npm run account:create -- --email ana@empresa.co --first-name Ana --last-name Pérez \
//     --job-title Gerente --company "Empresa SAS" --nit 900123456-7
//
// Los miembros de una empresa existente se invitan desde Configuración → Equipo.
import { parseArgs } from 'node:util'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from 'vite'

const usage = `Uso: npm run account:create -- --email <correo> --first-name <nombre> --last-name <apellidos>
  --job-title <cargo> --company <empresa> --nit <NIT> [--origin https://crm.oblicua.co]

Necesita en .env.local: SUPABASE_URL, SUPABASE_SECRET_KEY (clave de servicio) y
DEPLOY_URL (o --origin) para el enlace del correo.`

const { values } = parseArgs({
  options: {
    email: { type: 'string' }, 'first-name': { type: 'string' }, 'last-name': { type: 'string' },
    'job-title': { type: 'string' }, company: { type: 'string' }, nit: { type: 'string' }, origin: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
})
if (values.help) { console.log(usage); process.exit(0) }

const required = ['email', 'first-name', 'last-name', 'job-title', 'company', 'nit']
const missing = required.filter((name) => !values[name]?.trim())
if (missing.length) { console.error(`Faltan: ${missing.map((name) => `--${name}`).join(', ')}\n\n${usage}`); process.exit(1) }

const env = loadEnv('development', process.cwd(), ['SUPABASE_', 'DEPLOY_'])
const origin = (values.origin ?? env.DEPLOY_URL ?? '').trim().replace(/\/+$/, '')
if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY || !origin) { console.error(usage); process.exit(1) }

const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const { data, error } = await admin.auth.admin.inviteUserByEmail(values.email.trim().toLowerCase(), {
  redirectTo: `${origin}/reset-password`,
  data: {
    first_name: values['first-name'].trim(),
    last_name: values['last-name'].trim(),
    job_title: values['job-title'].trim(),
    organization_name: values.company.trim(),
    organization_nit: values.nit.replace(/[.\s]/g, ''),
  },
})
if (error) {
  // Un NIT repetido o inválido lo rechaza el trigger, y Auth solo dice «Database error saving new user».
  const hint = /database error/i.test(error.message) ? ' (revisa que el NIT sea válido y no esté registrado ya)' : ''
  console.error(`No se creó la cuenta: ${error.message}${hint}`)
  process.exit(1)
}
console.log(`Empresa «${values.company.trim()}» creada. Invitación enviada a ${data.user.email}.`)

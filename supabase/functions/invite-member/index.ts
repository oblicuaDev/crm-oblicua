// Envía invitaciones a nuevos miembros del equipo.
// 1. El cliente llama con su JWT; la función verifica que sea admin/superadmin
//    llamando a invite_member() en la base (valida permisos y crea la fila).
// 2. Luego usa la clave service_role para enviar el correo de invitación de
//    Supabase Auth (inviteUserByEmail). El registro público está cerrado: esta
//    es la única forma de entrar a una empresa existente.
//
// El enlace del correo lleva a <origen>/join, con un origen de APP_ORIGINS (el
// que pide el cliente si está en la lista; si no, el primero).
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

/** Origen del CRM para el enlace: nunca uno que no esté en APP_ORIGINS. */
function appOrigin(requested: unknown) {
  const origins = (Deno.env.get('APP_ORIGINS') ?? '').split(',').map((origin) => origin.trim().replace(/\/$/, '')).filter(Boolean)
  try {
    const origin = new URL(String(requested)).origin
    if (origins.includes(origin)) return origin
  } catch { /* sin origen o inválido: el primero de la lista */ }
  return origins[0] ?? null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' })

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json(401, { error: 'No autorizado' })

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const anonKey     = Deno.env.get('SUPABASE_ANON_KEY')!
    const serviceKey  = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    // Cliente del usuario que invita (para validar permisos vía RLS).
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    })
    // Cliente admin (para enviar el correo de Supabase Auth).
    const adminClient = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })

    let payload: { email?: unknown; role?: unknown; firstName?: unknown; lastName?: unknown; redirectTo?: unknown }
    try { payload = await req.json() } catch { return json(400, { error: 'Cuerpo JSON inválido' }) }
    const { email, role, firstName, lastName, redirectTo } = payload
    if (typeof email !== 'string' || !email.trim() || typeof role !== 'string') return json(400, { error: 'email y role son requeridos' })

    const origin = appOrigin(redirectTo)
    if (!origin) {
      console.error('invite-member: falta el secreto APP_ORIGINS')
      return json(500, { error: 'No se pudo enviar la invitación' })
    }

    // Crear la invitación en la base (valida que el llamador sea admin).
    const { error: invError } = await userClient.rpc('invite_member', {
      p_email:      email,
      p_role:       role,
      p_first_name: typeof firstName === 'string' && firstName.trim() ? firstName : null,
      p_last_name:  typeof lastName === 'string' && lastName.trim() ? lastName : null,
    })
    if (invError) {
      // Los raise exception de invite_member (P0001) son mensajes para el usuario; el resto no.
      if (invError.code === 'P0001') return json(400, { error: invError.message })
      if (invError.code === '23505') return json(409, { error: 'Ya hay una invitación pendiente para este correo' })
      console.error('invite-member: invite_member', invError.code, invError.message)
      return json(400, { error: 'No se pudo crear la invitación' })
    }

    // Enviar el correo de invitación de Supabase Auth.
    const { error: authError } = await adminClient.auth.admin.inviteUserByEmail(email.trim().toLowerCase(), {
      redirectTo: `${origin}/join`,
    })
    if (authError) {
      console.error('invite-member: inviteUserByEmail', authError.status, authError.message)
      // El usuario ya existe en Auth (otra empresa o un intento anterior): la
      // invitación quedó guardada, pero no se puede enviar el correo.
      if (authError.status === 422) return json(409, { error: 'Este correo ya tiene una cuenta en el CRM' })
      return json(502, { error: 'No se pudo enviar el correo de invitación' })
    }

    return json(200, { success: true })
  } catch (err) {
    console.error('invite-member', err instanceof Error ? err.message : err)
    return json(500, { error: 'No se pudo enviar la invitación' })
  }
})

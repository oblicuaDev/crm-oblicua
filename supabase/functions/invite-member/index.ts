// Envía invitaciones a nuevos miembros del equipo.
// 1. El cliente llama con su JWT; la función verifica que sea admin/superadmin
//    llamando a invite_member() en la base (valida permisos y crea la fila).
// 2. Luego usa la clave service_role para enviar el correo de invitación de
//    Supabase Auth (inviteUserByEmail).
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json(401, { error: 'No autorizado' })

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const anonKey     = Deno.env.get('SUPABASE_ANON_KEY')!
    const serviceKey  = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    // Cliente del usuario que invita (para validar permisos vía RLS).
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    })
    // Cliente admin (para enviar el correo de Supabase Auth).
    const adminClient = createClient(supabaseUrl, serviceKey)

    const { email, role, firstName, lastName, redirectTo } = await req.json() as {
      email: string
      role: string
      firstName?: string
      lastName?: string
      redirectTo?: string
    }

    if (!email || !role) return json(400, { error: 'email y role son requeridos' })

    // Crear la invitación en la base (valida que el llamador sea admin).
    const { error: invError } = await userClient.rpc('invite_member', {
      p_email:      email,
      p_role:       role,
      p_first_name: firstName || null,
      p_last_name:  lastName  || null,
    })
    if (invError) return json(400, { error: invError.message })

    // Enviar el correo de invitación de Supabase Auth.
    const { error: authError } = await adminClient.auth.admin.inviteUserByEmail(email, {
      redirectTo: redirectTo || `${supabaseUrl}/join`,
    })
    if (authError) {
      // Si el usuario ya existe en Auth (ya se registró por otro camino),
      // la invitación en la base quedó guardada; informar al llamador.
      return json(400, { error: authError.message })
    }

    return json(200, { success: true })
  } catch (err) {
    return json(500, { error: String(err) })
  }
})

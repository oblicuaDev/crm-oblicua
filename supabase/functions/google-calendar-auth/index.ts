// Inicia y termina la conexión de un usuario con Google Calendar. Solo la
// llaman usuarios con sesión (verify_jwt) y activos en su empresa.
//
//   POST { action: 'start', origin }  → { url } de autorización de Google (state + PKCE)
//   POST { action: 'disconnect' }      → revoca el token en Google y borra los tokens
//
// El intercambio del código lo hace google-calendar-callback.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'
import {
  CORS, GOOGLE_CALENDAR_SCOPE, allowedOrigins, decryptSecret, encryptSecret, env, json, pkceChallenge,
  randomToken, redirectUri, revokeGoogleToken, serviceClient, sha256Hex, tokenAad,
} from '../_shared/googleOAuth.ts'

type Payload = { action?: 'start' | 'disconnect'; origin?: string }

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (request.method !== 'POST') return json(405, { error: 'Método no permitido' })

  // Cliente con la sesión de quien llama: identifica al usuario y su empresa con la RLS.
  const supabase = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: request.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  })
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return json(401, { error: 'Se requiere una sesión' })
  const { data: profile } = await supabase.from('profiles').select('organization_id').eq('id', user.id).maybeSingle()
  // La RLS solo muestra la empresa si está activa.
  const { data: organization } = profile
    ? await supabase.from('organizations').select('id').eq('id', profile.organization_id).maybeSingle()
    : { data: null }
  if (!profile || !organization) return json(403, { error: 'Tu usuario no pertenece a una empresa activa' })

  let payload: Payload
  try { payload = await request.json() } catch { return json(400, { error: 'Cuerpo JSON inválido' }) }
  const admin = serviceClient()

  try {
    if (payload.action === 'start') {
      const origin = String(payload.origin ?? '').replace(/\/$/, '')
      if (!allowedOrigins().includes(origin)) return json(400, { error: 'Origen de la aplicación no permitido' })
      // `state` evita CSRF y ata la respuesta de Google a este usuario; en la base solo queda su hash.
      const state = randomToken(32)
      const verifier = randomToken(64)
      const { error } = await admin.from('google_oauth_states').insert({
        organization_id: profile.organization_id, user_id: user.id, state_hash: await sha256Hex(state),
        code_verifier_encrypted: await encryptSecret(verifier, tokenAad('verifier', user.id)), return_origin: origin,
      })
      if (error) {
        if (error.code === 'P0429') return json(429, { error: 'Demasiados intentos de conexión. Intenta de nuevo en una hora.' })
        throw error
      }
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
      url.search = new URLSearchParams({
        client_id: env('GOOGLE_CLIENT_ID'),
        redirect_uri: redirectUri(),
        response_type: 'code',
        scope: GOOGLE_CALENDAR_SCOPE,
        // offline + consent: Google entrega el token de refresco también al reconectar.
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: 'false',
        state,
        code_challenge: await pkceChallenge(verifier),
        code_challenge_method: 'S256',
        ...(user.email && { login_hint: user.email }),
      }).toString()
      return json(200, { url: url.toString() })
    }

    if (payload.action === 'disconnect') {
      const { data: connection, error } = await admin.from('google_calendar_connections')
        .select('id,refresh_token_encrypted').eq('user_id', user.id).is('deleted_at', null).maybeSingle()
      if (error) throw error
      if (!connection) return json(200, { disconnected: true })
      try {
        // Revocar el token de refresco invalida también los de acceso.
        await revokeGoogleToken(await decryptSecret(connection.refresh_token_encrypted, tokenAad('refresh', user.id)))
      } catch { /* si no se descifra, igual se borran los tokens */ }
      const { error: archiveError } = await admin.from('google_calendar_connections').update({
        deleted_at: new Date().toISOString(), deleted_by: user.id,
        access_token_encrypted: null, refresh_token_encrypted: null, access_token_expires_at: null,
      }).eq('id', connection.id).is('deleted_at', null)
      if (archiveError) throw archiveError
      return json(200, { disconnected: true })
    }

    return json(400, { error: 'Acción no válida' })
  } catch (cause) {
    // Solo el motivo técnico en los registros de la función, nunca tokens.
    console.error('google-calendar-auth', cause instanceof Error ? cause.message : cause)
    return json(500, { error: 'No se pudo completar la operación con Google Calendar' })
  }
})

// Callback OAuth de Google Calendar. Google redirige aquí el navegador del
// usuario (sin sesión de Supabase: se despliega con verify_jwt = false). El
// usuario se identifica por el `state` de un solo uso que creó
// google-calendar-auth; con él se recupera el verificador PKCE, se cambia el
// código por los tokens, se cifran y se guardan. Al final el navegador vuelve a
// Configuración → Integraciones con ?google=<resultado>.
import {
  GOOGLE_CALENDAR_SCOPE, allowedOrigins, decryptSecret, encryptSecret, exchangeCode, primaryCalendarName,
  revokeGoogleToken, serviceClient, sha256Hex, tokenAad,
} from '../_shared/googleOAuth.ts'

type Result = 'connected' | 'denied' | 'invalid_state' | 'missing_scope' | 'error'

/** Vuelve al CRM; el código de Google no se filtra en el Referer de la siguiente página. */
function back(origin: string, result: Result) {
  return new Response(null, {
    status: 302,
    headers: {
      Location: `${origin}/settings/integrations?google=${result}`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  })
}

Deno.serve(async (request) => {
  if (request.method !== 'GET') return new Response('Método no permitido', { status: 405 })
  const params = new URL(request.url).searchParams
  const state = params.get('state') ?? ''
  const fallbackOrigin = allowedOrigins()[0]
  if (!state || state.length > 200) return back(fallbackOrigin, 'invalid_state')

  const admin = serviceClient()
  try {
    // Consumo atómico: un estado sirve una sola vez y durante 10 minutos.
    const { data: pending, error: stateError } = await admin.from('google_oauth_states')
      .update({ used_at: new Date().toISOString() })
      .eq('state_hash', await sha256Hex(state)).is('used_at', null).gt('expires_at', new Date().toISOString())
      .select('organization_id,user_id,code_verifier_encrypted,return_origin').maybeSingle()
    if (stateError) throw stateError
    if (!pending) return back(fallbackOrigin, 'invalid_state')
    // El origen se validó al crear el estado; se vuelve a comprobar por si cambió la lista.
    const origin = allowedOrigins().includes(pending.return_origin) ? pending.return_origin : fallbackOrigin

    // El usuario canceló o Google devolvió un error.
    const code = params.get('code')
    if (params.get('error') || !code) return back(origin, 'denied')

    // El usuario y su empresa deben seguir activos.
    const { data: profile } = await admin.from('profiles').select('id,organizations!inner(id)')
      .eq('id', pending.user_id).eq('organization_id', pending.organization_id)
      .is('deleted_at', null).is('organizations.deleted_at', null).maybeSingle()
    if (!profile) return back(origin, 'error')

    const tokens = await exchangeCode(code, await decryptSecret(pending.code_verifier_encrypted, tokenAad('verifier', pending.user_id)))
    const granted = tokens.scope.split(' ')
    // El usuario puede desmarcar el permiso en la pantalla de Google: sin él no hay integración.
    if (!granted.includes(GOOGLE_CALENDAR_SCOPE)) {
      await revokeGoogleToken(tokens.access_token)
      return back(origin, 'missing_scope')
    }

    const { data: existing, error: existingError } = await admin.from('google_calendar_connections')
      .select('id,refresh_token_encrypted').eq('user_id', pending.user_id).is('deleted_at', null).maybeSingle()
    if (existingError) throw existingError
    // Google solo garantiza el token de refresco en el primer consentimiento; si no llega, se conserva el anterior.
    const refreshToken = tokens.refresh_token
      ? await encryptSecret(tokens.refresh_token, tokenAad('refresh', pending.user_id))
      : existing?.refresh_token_encrypted
    if (!refreshToken) {
      await revokeGoogleToken(tokens.access_token)
      return back(origin, 'error')
    }

    const row = {
      google_account: await primaryCalendarName(tokens.access_token),
      scopes: granted,
      access_token_encrypted: await encryptSecret(tokens.access_token, tokenAad('access', pending.user_id)),
      refresh_token_encrypted: refreshToken,
      access_token_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
    }
    // Reconectar actualiza la conexión activa; si no hay, se crea.
    const { error: saveError } = existing
      ? await admin.from('google_calendar_connections').update(row).eq('id', existing.id)
      : await admin.from('google_calendar_connections').insert({
        ...row, organization_id: pending.organization_id, user_id: pending.user_id, created_by: pending.user_id,
      })
    if (saveError) throw saveError
    return back(origin, 'connected')
  } catch (cause) {
    // Solo el motivo técnico en los registros de la función, nunca códigos ni tokens.
    console.error('google-calendar-callback', cause instanceof Error ? cause.message : cause)
    return back(fallbackOrigin, 'error')
  }
})

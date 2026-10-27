// Piezas comunes de la conexión con Google Calendar: cifrado de tokens, PKCE,
// cliente de servicio y llamadas a los endpoints OAuth de Google.
//
// Secretos de las funciones (supabase secrets set):
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET  cliente OAuth «Aplicación web» de Google Cloud
//   GOOGLE_TOKEN_ENCRYPTION_KEY             32 bytes en base64 (openssl rand -base64 32)
//   APP_ORIGINS                             orígenes del CRM separados por coma
//                                           (p. ej. http://localhost:5173,https://crm.oblicua.co)
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'

/** Único permiso que se pide: leer y escribir eventos (no administra calendarios ni lee el perfil). */
export const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events'

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

export function env(name: string) {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Falta el secreto ${name}`)
  return value
}

/** URL registrada en Google como «URI de redireccionamiento autorizado». */
export const redirectUri = () => `${env('SUPABASE_URL')}/functions/v1/google-calendar-callback`

/** Orígenes del CRM a los que se permite volver después de autorizar. */
export const allowedOrigins = () => env('APP_ORIGINS').split(',').map((origin) => origin.trim().replace(/\/$/, '')).filter(Boolean)

/** Cliente con service_role: las tablas de tokens no tienen permisos para el navegador. */
export const serviceClient = () => createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })

// ─── Codificación ─────────────────────────────────────────────────────────────
export function base64url(bytes: Uint8Array) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(normalized + '='.repeat((4 - (normalized.length % 4)) % 4))
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

/** Valor aleatorio criptográficamente seguro en base64url. */
export const randomToken = (bytes = 32) => base64url(crypto.getRandomValues(new Uint8Array(bytes)))

export async function sha256(value: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
}

export const sha256Hex = async (value: string) => [...await sha256(value)].map((byte) => byte.toString(16).padStart(2, '0')).join('')

/** code_challenge de PKCE (S256) para un verificador. */
export const pkceChallenge = async (verifier: string) => base64url(await sha256(verifier))

// ─── Cifrado de tokens (AES-256-GCM) ──────────────────────────────────────────
// Formato «v1.<iv>.<texto cifrado + etiqueta>». El dato adicional (aad) ata el
// texto cifrado a su usuario y su uso: copiado a otra fila, no se descifra.
// Para rotar la clave: agregar una versión nueva y volver a cifrar al refrescar.
const KEY_VERSION = 'v1'
let cachedKey: Promise<CryptoKey> | null = null

function encryptionKey() {
  cachedKey ??= (async () => {
    const raw = fromBase64(env('GOOGLE_TOKEN_ENCRYPTION_KEY'))
    if (raw.length !== 32) throw new Error('GOOGLE_TOKEN_ENCRYPTION_KEY debe tener 32 bytes en base64')
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
  })()
  return cachedKey
}

export async function encryptSecret(plain: string, aad: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(aad) },
    await encryptionKey(), new TextEncoder().encode(plain),
  )
  return `${KEY_VERSION}.${base64url(iv)}.${base64url(new Uint8Array(cipher))}`
}

export async function decryptSecret(sealed: string, aad: string) {
  const [version, iv, cipher] = sealed.split('.')
  if (version !== KEY_VERSION || !iv || !cipher) throw new Error('Versión de cifrado no soportada')
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(iv), additionalData: new TextEncoder().encode(aad) },
    await encryptionKey(), fromBase64(cipher),
  )
  return new TextDecoder().decode(plain)
}

/** Dato adicional de cada secreto: tipo y usuario dueño. */
export const tokenAad = (kind: 'access' | 'refresh' | 'verifier', userId: string) => `google-calendar:${kind}:${userId}`

// ─── Google ───────────────────────────────────────────────────────────────────
export type GoogleTokens = {
  access_token: string
  expires_in: number
  refresh_token?: string
  scope: string
  token_type: string
}

/** Intercambia el código de autorización (con su verificador PKCE) por los tokens. */
export async function exchangeCode(code: string, codeVerifier: string): Promise<GoogleTokens> {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, code_verifier: codeVerifier, grant_type: 'authorization_code', redirect_uri: redirectUri(),
      client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'),
    }),
  })
  if (!response.ok) throw new Error(`Google rechazó el código (${response.status})`)
  return await response.json() as GoogleTokens
}

/** El usuario no tiene Google Calendar conectado, o Google revocó el acceso: debe (re)conectar. */
export class GoogleCalendarNotConnectedError extends Error {
  constructor(message = 'Google Calendar no está conectado') {
    super(message)
    this.name = 'GoogleCalendarNotConnectedError'
  }
}

/** Margen antes del vencimiento: un token que vence en menos de un minuto ya se renueva. */
const EXPIRY_MARGIN_MS = 60_000

/**
 * Token de acceso vigente del usuario, en texto plano, para llamar a la API de
 * Google Calendar desde otras funciones (nunca se envía al navegador).
 *
 * Lee la conexión activa, descifra el token y, si venció (o vence en menos de
 * un minuto), pide uno nuevo con el token de refresco, lo cifra y lo guarda.
 * Si Google rechaza el token de refresco (el usuario revocó el acceso o cambió
 * la contraseña), archiva la conexión y lanza GoogleCalendarNotConnectedError.
 */
export async function getValidAccessToken(userId: string): Promise<string> {
  const admin = serviceClient()
  const { data: connection, error } = await admin.from('google_calendar_connections')
    .select('id,access_token_encrypted,refresh_token_encrypted,access_token_expires_at')
    .eq('user_id', userId).is('deleted_at', null).maybeSingle()
  if (error) throw error
  if (!connection) throw new GoogleCalendarNotConnectedError()

  const expiresAt = connection.access_token_expires_at ? new Date(connection.access_token_expires_at).getTime() : 0
  if (expiresAt - EXPIRY_MARGIN_MS > Date.now()) {
    return await decryptSecret(connection.access_token_encrypted, tokenAad('access', userId))
  }

  const refreshToken = await decryptSecret(connection.refresh_token_encrypted, tokenAad('refresh', userId))
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token', refresh_token: refreshToken,
      client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'),
    }),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string }
    if (body.error === 'invalid_grant') {
      // Acceso revocado o vencido en Google: los tokens ya no sirven; se borran y se pide reconectar.
      await admin.from('google_calendar_connections').update({
        deleted_at: new Date().toISOString(), deleted_by: userId,
        access_token_encrypted: null, refresh_token_encrypted: null, access_token_expires_at: null,
      }).eq('id', connection.id).is('deleted_at', null)
      throw new GoogleCalendarNotConnectedError('Google revocó el acceso al calendario: hay que volver a conectar')
    }
    throw new Error(`Google no renovó el token (${response.status}${body.error ? ` ${body.error}` : ''})`)
  }

  const tokens = await response.json() as GoogleTokens
  const update: Record<string, unknown> = {
    access_token_encrypted: await encryptSecret(tokens.access_token, tokenAad('access', userId)),
    access_token_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
  }
  // Google rara vez rota el token de refresco; si lo hace, se guarda el nuevo.
  if (tokens.refresh_token) update.refresh_token_encrypted = await encryptSecret(tokens.refresh_token, tokenAad('refresh', userId))
  if (tokens.scope) update.scopes = tokens.scope.split(' ')
  const { error: saveError } = await admin.from('google_calendar_connections').update(update)
    .eq('id', connection.id).is('deleted_at', null)
  // El token nuevo sirve aunque no se haya guardado: la próxima llamada solo lo renovará otra vez.
  if (saveError) console.error('getValidAccessToken: no se guardó el token renovado', saveError.message)
  return tokens.access_token
}

/** Revoca un token en Google (al desconectar o si faltan permisos). Nunca lanza error. */
export async function revokeGoogleToken(token: string) {
  try {
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }),
    })
  } catch { /* la desconexión local sigue adelante */ }
}

/**
 * Nombre del calendario principal (para Google es el correo de la cuenta). Se
 * lee de la lista de eventos, que cubre el permiso calendar.events; así no se
 * pide acceso al perfil ni a la lista de calendarios.
 */
export async function primaryCalendarName(accessToken: string): Promise<string | null> {
  try {
    const response = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=1&fields=summary', {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    if (!response.ok) return null
    const body = await response.json() as { summary?: string }
    return body.summary?.slice(0, 320) ?? null
  } catch { return null }
}

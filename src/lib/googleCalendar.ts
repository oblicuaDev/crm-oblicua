import { supabase } from './supabase'

export type GoogleCalendarStatus = {
  connected: boolean
  /** Nombre del calendario principal (normalmente el correo de la cuenta de Google). */
  account?: string
  scopes: string[]
  connectedAt?: string
}

/** Resultado con el que vuelve el callback (?google=…) a Configuración → Integraciones. */
export const GOOGLE_RESULT_MESSAGES: Record<string, { tone: 'success' | 'warning' | 'error'; title: string; description?: string }> = {
  connected: { tone: 'success', title: 'Google Calendar conectado' },
  denied: { tone: 'warning', title: 'Conexión cancelada', description: 'No se dio acceso a Google Calendar.' },
  missing_scope: { tone: 'warning', title: 'Falta el permiso de eventos', description: 'Vuelve a conectar y deja marcado el acceso a los eventos de tu calendario.' },
  invalid_state: { tone: 'error', title: 'La solicitud de conexión venció', description: 'Inténtalo de nuevo desde este botón.' },
  error: { tone: 'error', title: 'No se pudo conectar Google Calendar', description: 'Inténtalo de nuevo en unos minutos.' },
}

/** Estado de la conexión del usuario en sesión; la base nunca entrega los tokens al navegador. */
export async function loadGoogleCalendarStatus(): Promise<GoogleCalendarStatus> {
  const { data, error } = await supabase.rpc('google_calendar_status')
  if (error) throw error
  const row = (data as { connected: boolean; google_account: string | null; scopes: string[]; connected_at: string | null }[])[0]
  return { connected: Boolean(row?.connected), account: row?.google_account ?? undefined, scopes: row?.scopes ?? [], connectedAt: row?.connected_at ?? undefined }
}

async function call(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke<{ url?: string; error?: string }>('google-calendar-auth', { body })
  if (error) {
    // El cuerpo de la respuesta trae el motivo en español (límite de intentos, origen no permitido…).
    let message = 'No se pudo completar la operación con Google Calendar'
    try { message = ((await (error as { context?: Response }).context?.json()) as { error?: string })?.error ?? message } catch { /* sin cuerpo */ }
    throw new Error(message)
  }
  return data ?? {}
}

/**
 * Lleva al usuario a la pantalla de consentimiento de Google. Al terminar,
 * Google vuelve a la Edge Function google-calendar-callback, que guarda los
 * tokens cifrados y regresa a /settings/integrations?google=<resultado>.
 */
export async function connectGoogleCalendar() {
  const { url } = await call({ action: 'start', origin: window.location.origin })
  if (!url) throw new Error('No se pudo iniciar la conexión con Google')
  window.location.assign(url)
}

/** Revoca el acceso en Google y borra los tokens guardados. */
export async function disconnectGoogleCalendar() {
  await call({ action: 'disconnect' })
}

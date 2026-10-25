const STORAGE_KEY = 'oblicua-crm:browser-session-window'
export const SESSION_WINDOW_MS = 30 * 24 * 60 * 60 * 1000

type WindowRecord = { sessionId: string; expiresAt: number }

export function sessionIdFromToken(accessToken: string): string | null {
  try {
    const payload = accessToken.split('.')[1]
    const value = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    return typeof value.session_id === 'string' ? value.session_id : null
  } catch {
    return null
  }
}

export function browserSessionDeadline(storage: Storage, accessToken: string, now = Date.now()): number | null {
  const sessionId = sessionIdFromToken(accessToken)
  if (!sessionId) return null
  let saved: WindowRecord | null = null
  try { saved = JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null') as WindowRecord | null }
  catch { /* Un dato corrupto no impide iniciar sesión. */ }
  if (saved?.sessionId === sessionId && Number.isFinite(saved.expiresAt)) return saved.expiresAt
  const expiresAt = now + SESSION_WINDOW_MS
  storage.setItem(STORAGE_KEY, JSON.stringify({ sessionId, expiresAt }))
  return expiresAt
}

export function clearBrowserSessionWindow(storage: Storage) {
  storage.removeItem(STORAGE_KEY)
}

import assert from 'node:assert/strict'
import test from 'node:test'
import { browserSessionDeadline, SESSION_WINDOW_MS } from '../src/lib/sessionWindow.ts'

function token(sessionId: string, issuedAt = 1) {
  return `header.${Buffer.from(JSON.stringify({ session_id: sessionId, iat: issuedAt })).toString('base64url')}.signature`
}

function storage(): Storage {
  const values = new Map<string, string>()
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    removeItem: (key) => { values.delete(key) },
    clear: () => values.clear(),
    key: (index) => [...values.keys()][index] ?? null,
    get length() { return values.size },
  }
}

test('mantiene la misma fecha límite al renovar el token y la cambia al iniciar una sesión nueva', () => {
  const browser = storage()
  const start = Date.UTC(2026, 9, 24)
  const deadline = browserSessionDeadline(browser, token('session-a'), start)
  assert.equal(deadline, start + SESSION_WINDOW_MS)
  assert.equal(browserSessionDeadline(browser, token('session-a', 2), start + 25 * 24 * 60 * 60 * 1000), deadline)
  assert.equal(browserSessionDeadline(browser, token('session-a', 3), start + SESSION_WINDOW_MS + 1), deadline)
  assert.equal(browserSessionDeadline(browser, token('session-b'), start + SESSION_WINDOW_MS + 1), start + 2 * SESSION_WINDOW_MS + 1)
})

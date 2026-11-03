import assert from 'node:assert/strict'
import test from 'node:test'
import { readSupabaseConfig } from './supabase-env.mjs'

const valid = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
}

test('solo devuelve la URL y la clave publicable aunque existan otros secretos', () => {
  assert.deepEqual(readSupabaseConfig({ ...valid, SUPABASE_SECRET_KEY: 'sb_secret_private' }), {
    url: valid.SUPABASE_URL,
    publishableKey: valid.SUPABASE_PUBLISHABLE_KEY,
  })
})

test('rechaza configuraciones incompletas y claves privilegiadas', () => {
  assert.throws(() => readSupabaseConfig({}), /Completa/)
  for (const key of ['sb_secret_private', 'eyJlegacy', '']) {
    assert.throws(() => readSupabaseConfig({ ...valid, SUPABASE_PUBLISHABLE_KEY: key }))
  }
})

test('rechaza URLs con credenciales, rutas, parámetros o protocolo inseguro', () => {
  for (const url of ['invalid', 'http://example.supabase.co', 'https://user:pass@example.supabase.co', 'https://example.supabase.co/rest/v1', 'https://example.supabase.co/?key=secret', 'https://example.supabase.co/#secret']) {
    assert.throws(() => readSupabaseConfig({ ...valid, SUPABASE_URL: url }))
  }
})

test('acepta HTTP solo para el stack local de la CLI', () => {
  for (const url of ['http://127.0.0.1:54321', 'http://localhost:54321']) {
    assert.equal(readSupabaseConfig({ ...valid, SUPABASE_URL: url }).url, url)
  }
  for (const url of ['http://192.168.1.20:54321', 'http://127.0.0.1.nip.io:54321', 'http://localhost.example.com']) {
    assert.throws(() => readSupabaseConfig({ ...valid, SUPABASE_URL: url }), url)
  }
})

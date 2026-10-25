import { createClient } from '@supabase/supabase-js'
import { loadEnv } from 'vite'
import { readSupabaseConfig } from '../config/supabase-env.mjs'

try {
  const { url, publishableKey } = readSupabaseConfig(loadEnv('development', process.cwd(), 'SUPABASE_'))
  const client = createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15000) }) },
  })

  // Consulta de solo lectura: comprueba clave, conectividad y disponibilidad de Auth.
  const response = await fetch(`${url}/auth/v1/settings`, {
    headers: { apikey: publishableKey },
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error(`Supabase Auth respondió HTTP ${response.status}.`)
  const settings = await response.json()
  if (typeof settings.external !== 'object' || !settings.external) {
    throw new Error('Respuesta inesperada de Supabase Auth.')
  }
  console.log('Conexión con Supabase Auth: correcta. Clave publicable aceptada.')

  // Consulta sin resultados de una tabla de prueba. No crea tablas ni usuarios.
  const { error } = await client.from('__oblicua_connection_probe__').select('*').limit(0)
  if (error && !['PGRST205', '42P01'].includes(error.code)) {
    throw new Error(`La Data API respondió con error ${error.code || 'de red'}.`)
  }
  console.log('Conexión con la Data API: correcta.')
  console.log('Esta comprobación no valida tablas del CRM, políticas RLS ni persistencia.')
} catch (error) {
  console.error(error instanceof Error ? error.message : 'No se pudo comprobar Supabase.')
  process.exitCode = 1
}

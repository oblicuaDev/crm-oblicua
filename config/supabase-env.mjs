// Solo estos valores públicos se comparten con el navegador.
export function readSupabaseConfig(env) {
  const url = env.SUPABASE_URL?.trim()
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim()

  if (!url || !publishableKey) {
    throw new Error('Completa SUPABASE_URL y SUPABASE_PUBLISHABLE_KEY en .env.local.')
  }

  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('SUPABASE_URL debe ser una URL válida.')
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error('SUPABASE_URL debe ser el origen HTTPS del proyecto, sin rutas ni credenciales.')
  }

  if (!publishableKey.startsWith('sb_publishable_')) {
    throw new Error('SUPABASE_PUBLISHABLE_KEY debe ser una clave sb_publishable_. No uses claves secretas en el cliente.')
  }

  return { url: parsed.origin, publishableKey }
}

import { createClient } from '@supabase/supabase-js'

// Cliente único. Las consultas usan los permisos y políticas RLS de Supabase.
export const supabase = createClient(__SUPABASE_URL__, __SUPABASE_PUBLISHABLE_KEY__, {
  auth: {
    // Guarda el refresh token en el navegador y renueva el access token mientras
    // la cuenta siga activa. El JWT de una hora no obliga a iniciar sesión a diario.
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})

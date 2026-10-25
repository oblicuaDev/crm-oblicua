import { defineConfig, loadEnv } from 'vite'
import { readSupabaseConfig } from './config/supabase-env.mjs'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const { url, publishableKey } = readSupabaseConfig(loadEnv(mode, process.cwd(), 'SUPABASE_'))

  return {
    plugins: [react(), tailwindcss()],
    // Lista explícita: no ampliar envPrefix ni publicar process.env completo.
    define: {
      __SUPABASE_URL__: JSON.stringify(url),
      __SUPABASE_PUBLISHABLE_KEY__: JSON.stringify(publishableKey),
    },
  }
})

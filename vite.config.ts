import { defineConfig, loadEnv } from 'vite'
import { readSupabaseConfig } from './config/supabase-env.mjs'
import { DEFAULT_BRAND, brandPlugin, loadBrand, runtimeBrand } from './config/brand.mjs'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const { url, publishableKey } = readSupabaseConfig(loadEnv(mode, process.cwd(), 'SUPABASE_'))
  // Dirección pública (GitHub Actions la pasa al compilar): las vistas previas de
  // enlaces (WhatsApp, Slack) exigen og:url y og:image absolutos.
  const siteUrl = loadEnv(mode, process.cwd(), 'DEPLOY_').DEPLOY_URL?.trim().replace(/\/+$/, '')
  // Marca blanca: brands/<BRAND>/ (docs/marca-blanca.md).
  const brand = loadBrand(process.cwd(), loadEnv(mode, process.cwd(), 'BRAND').BRAND?.trim() || DEFAULT_BRAND)

  return {
    plugins: [react(), tailwindcss(), brandPlugin(brand, { siteUrl })],
    // Lista explícita: no ampliar envPrefix ni publicar process.env completo.
    define: {
      __SUPABASE_URL__: JSON.stringify(url),
      __SUPABASE_PUBLISHABLE_KEY__: JSON.stringify(publishableKey),
      __BRAND__: JSON.stringify(runtimeBrand(brand)),
    },
  }
})

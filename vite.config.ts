import { defineConfig, loadEnv } from 'vite'
import { readSupabaseConfig } from './config/supabase-env.mjs'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const { url, publishableKey } = readSupabaseConfig(loadEnv(mode, process.cwd(), 'SUPABASE_'))
  // Dirección pública (GitHub Actions la pasa al compilar): las vistas previas de
  // enlaces (WhatsApp, Slack) exigen og:url y og:image absolutos.
  const siteUrl = loadEnv(mode, process.cwd(), 'DEPLOY_').DEPLOY_URL?.trim().replace(/\/+$/, '')

  return {
    plugins: [react(), tailwindcss(), {
      name: 'oblicua-share-preview',
      transformIndexHtml: () => (siteUrl
        ? [
            { tag: 'meta', attrs: { property: 'og:url', content: `${siteUrl}/` }, injectTo: 'head' },
            { tag: 'meta', attrs: { property: 'og:image', content: `${siteUrl}/og-image.png` }, injectTo: 'head' },
            { tag: 'meta', attrs: { property: 'og:image:type', content: 'image/png' }, injectTo: 'head' },
            { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' }, injectTo: 'head' },
            { tag: 'meta', attrs: { property: 'og:image:height', content: '630' }, injectTo: 'head' },
            { tag: 'meta', attrs: { property: 'og:image:alt', content: 'Oblicua CRM: contactos, negocios, facturas y tareas del equipo comercial' }, injectTo: 'head' },
          ]
        : []),
    }],
    // Lista explícita: no ampliar envPrefix ni publicar process.env completo.
    define: {
      __SUPABASE_URL__: JSON.stringify(url),
      __SUPABASE_PUBLISHABLE_KEY__: JSON.stringify(publishableKey),
    },
  }
})

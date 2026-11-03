// Verifica el frontend publicado en cPanel: la app carga, las rutas de React Router
// y los 404 funcionan, los archivos ocultos no se sirven, index.html no queda en
// caché, el sitio no se indexa y HTTP redirige a HTTPS. Lo ejecuta el workflow de despliegue al final.
// Guía: docs/despliegue.md
//
// Uso: DEPLOY_URL=https://crm.midominio.com npm run verify:site
//      (o DEPLOY_URL en .env.local)
import { loadEnv } from 'vite'

const siteUrl = loadEnv('production', process.cwd(), 'DEPLOY_').DEPLOY_URL?.trim().replace(/\/+$/, '')
if (!siteUrl) {
  console.error('Falta DEPLOY_URL (variable del repositorio en GitHub o .env.local). Ver docs/despliegue.md.')
  process.exit(1)
}

const errorOf = (cause) => cause.cause?.code ?? cause.message
async function request(url) {
  return fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) })
}

const checks = [
  ['Carga la aplicación', '/', async (r) => r.status === 200 && (await r.text()).includes('id="root"')],
  ['Ruta interna (/invoices) abre la app', '/invoices', async (r) => r.status === 200 && (await r.text()).includes('id="root"')],
  ['Archivo de build inexistente da 404', '/assets/no-existe.js', (r) => r.status === 404],
  ['Archivos ocultos bloqueados', '/.ftp-deploy-sync-state.json', (r) => r.status === 403],
  ['index.html sin caché', '/', (r) => /no-cache/.test(r.headers.get('cache-control') ?? '')],
  ['No se indexa en buscadores (X-Robots-Tag)', '/', (r) => /noindex/.test(r.headers.get('x-robots-tag') ?? '')],
  ['Solo HTTPS en visitas siguientes (HSTS)', '/', (r) => /max-age=[1-9]\d*/.test(r.headers.get('strict-transport-security') ?? '')],
  ['Política de contenido activa (CSP)', '/', (r) => /script-src 'self'/.test(r.headers.get('content-security-policy') ?? '')],
  ['robots.txt publicado', '/robots.txt', async (r) => r.status === 200 && (await r.text()).includes('User-agent')],
]

console.log(`Verificando ${siteUrl}…`)
const results = []
for (const [label, path, test] of checks) {
  try {
    const response = await request(`${siteUrl}${path}`)
    results.push([await test(response), label, response.status])
  } catch (cause) {
    results.push([false, label, errorOf(cause)])
  }
}
if (siteUrl.startsWith('https://')) {
  const label = 'HTTP redirige a HTTPS'
  try {
    const response = await request(`${siteUrl.replace(/^https:/, 'http:')}/`)
    results.push([response.status === 301 && (response.headers.get('location') ?? '').startsWith('https://'), label, response.status])
  } catch (cause) {
    results.push([false, label, errorOf(cause)])
  }
}

for (const [ok, label, detail] of results) console.log(`  ${ok ? '✔' : '✘'} ${label} (${detail})`)
if (results.some(([ok]) => !ok)) {
  console.error('El sitio no pasó todas las verificaciones. Ver docs/despliegue.md → Problemas comunes.')
  process.exit(1)
}
console.log('Listo.')

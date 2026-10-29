// Decisiones de la migración y utilidades comunes de los scripts de importación.
// Las decisiones siguen la regla «no perder ningún dato»: cambiarlas aquí cambia la
// transformación y queda reflejado en los reportes.
import { createHash } from 'node:crypto'
import { lookup } from 'node:dns/promises'

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

// Entorno para psql: UTF-8 (en Windows los argumentos con tildes cambian de codificación) y la IP
// del servidor ya resuelta en PGHOSTADDR, con reintentos, para no depender de un DNS intermitente
// durante la carga. El nombre del host se sigue usando para TLS.
export async function psqlEnv(url) {
  const env = { ...process.env, PGCLIENTENCODING: 'UTF8' }
  const host = new URL(url).hostname
  if (/^[\d.]+$/.test(host) || host === 'localhost') return env
  for (let attempt = 1; attempt <= 10; attempt++) {
    try {
      env.PGHOSTADDR = (await lookup(host, { family: 4 })).address
      return env
    } catch (error) {
      if (attempt === 10) throw new Error(`No se pudo resolver ${host}: ${error.code ?? error.message}`)
      await sleep(1000 * attempt)
    }
  }
}

// Reintenta una operación de red (Storage, Auth) ante fallas transitorias de DNS o conexión.
// psql informa en el idioma del sistema, por eso se aceptan también los mensajes en español.
export async function withRetry(operation, attempts = 8) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await operation()
    } catch (error) {
      const transient = /fetch failed|ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT|socket hang up|too many connections|connection to server was lost|server closed the connection|SSL error|could not translate host name|timed? ?out|bad gateway|service unavailable|cerrado la conexi|perdido la conexi|no se pudo traducir el nombre/i
        .test(`${error.message} ${error.cause?.code ?? ''} ${error.originalError?.cause?.code ?? ''}`)
      if (!transient || attempt >= attempts) throw error
      await sleep(1500 * attempt)
    }
  }
}

export const DECISIONS = {
  timezone: 'America/Bogota',
  placeholderEmailDomain: 'hubspot-importacion.invalid',
  placeholderPhone: 'Sin teléfono',
  defaultDirection: 'outbound',
  linkDealsByName: true,
  summary: [
    'Contactos (R01–R02): no hay correos repetidos; no se fusiona ningún registro.',
    'Contactos sin correo (R06): correo provisional `sin-correo.<id>@hubspot-importacion.invalid` (dominio reservado, nunca recibe correo).',
    'Contactos sin nombre o apellido (R07): «(Sin nombre)» / «(Sin apellido)».',
    'Contactos sin teléfono (R08): el móvil si existe; si no, «Sin teléfono». El campo «Datos completados al importar» indica qué se llenó.',
    'Teléfonos (R09): se dejan como vienen, sin agregar indicativo.',
    'Fechas (R10, R17): se conservan las fechas de creación de HubSpot; las fechas sin hora se calculan en America/Bogota.',
    'Moneda (R11): los valores en COP se importan en pesos enteros; ningún negocio en USD tiene valor. La moneda queda en un campo.',
    'Asociaciones (R12): solo las de HubSpot; la asociación automática por dominio de correo no se aplica a la carga.',
    'Propietarios (R13): se asigna el usuario del CRM con el mismo correo; si no existe, el usuario de importación. El propietario original queda en «Propietario en HubSpot».',
    'Negocios sin contacto: se vinculan con el contacto cuyo nombre completo coincide, solo si es único (marcado en «Contacto vinculado por nombre»).',
    'Actividades sin asociación (R14): no se cargan en el CRM; quedan completas en el archivo histórico.',
    'Actividades con varios registros: se cargan en el negocio, o en el contacto, o en la empresa; los demás registros quedan asociados entre sí.',
    'Textos largos (R15): las notas de más de 19.900 caracteres se dividen en partes; nada se recorta.',
    'Adjuntos (R16): los formatos no admitidos se adjuntan dentro de un .zip; los de más de 20 MB van al bucket del archivo histórico.',
    'Peso de los adjuntos: los PDF se suben a 150 ppp y las imágenes a 2.400 px (calidad 82) cuando eso ahorra al menos 10 %; los originales se conservan fuera del CRM como respaldo.',
    'Etapas inexistentes: los negocios van a la etapa «Sin etapa en HubSpot».',
    'Facturas sin cliente: se crea el contacto con los datos de la factura. Las líneas sin factura quedan en el archivo histórico.',
    'Todo registro de origen queda en `hubspot_archive.records` con su ID del CRM; cada ajuste, en `hubspot_archive.adjustments`.',
  ],
}

// Límite del bucket record-attachments (supabase/migrations/20261029090000_attachments.sql).
export const FILE_LIMIT_BYTES = 20971520

// UUID v5 con un espacio de nombres propio de esta migración.
const NAMESPACE = Buffer.from('6f1c3a52b8e94d0c9a7e2f4b5d6c8e01', 'hex')
export function uuidFor(kind, id) {
  const hash = createHash('sha1').update(NAMESPACE).update(`${kind}:${id}`).digest()
  hash[6] = (hash[6] & 0x0f) | 0x50
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.subarray(0, 16).toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

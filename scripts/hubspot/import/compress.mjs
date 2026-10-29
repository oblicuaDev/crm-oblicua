// Reduce el peso de los archivos descargados de HubSpot antes de subirlos.
// PDF: Ghostscript a 150 ppp (/ebook); imágenes JPG/PNG: máximo 2.400 px y calidad 82.
// Word, Excel, audio y video quedan igual (ya vienen comprimidos o pesan poco).
// Los originales en .import/archivos/ no se tocan: son el respaldo sin pérdida. La versión
// comprimida se usa solo si ahorra al menos 10 % y, en los PDF, conserva todas las páginas.
// Las herramientas corren en Docker (Dockerfile.compress); no hace falta instalarlas.
// Salida: .import/archivos-comprimidos/ y compresion.csv. Es reanudable.
// Uso: npm run hubspot:compress (después de hubspot:files; luego hubspot:transform).
import { execFile } from 'node:child_process'
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const FILES_DIR = '.import/archivos'
const OUT_DIR = '.import/archivos-comprimidos'
const IMAGE = 'oblicua-hubspot-compress'
const CONTAINER = 'oblicua-hubspot-compress'
const MIN_SAVING = 0.1

function parseCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === ',') { row.push(cell); cell = '' } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += char
  }
  const [header, ...body] = rows
  return body.filter((r) => r.length === header.length).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])))
}
const csvCell = (value) => {
  const text = value == null ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}
const size = (path) => stat(path).then((s) => s.size, () => null)

// ---------------------------------------------------------------- contenedor
await mkdir(OUT_DIR, { recursive: true })
const images = (await run('docker', ['images', '-q', IMAGE])).stdout.trim()
if (!images) {
  console.log('Construyendo la imagen de Docker con Ghostscript e ImageMagick…')
  await run('docker', ['build', '-q', '-t', IMAGE, '-f', 'scripts/hubspot/import/Dockerfile.compress', 'scripts/hubspot/import'])
}
await run('docker', ['rm', '-f', CONTAINER]).catch(() => {})
await run('docker', ['run', '-d', '--name', CONTAINER, '--network', 'none',
  '-v', `${resolve(FILES_DIR)}:/in:ro`, '-v', `${resolve(OUT_DIR)}:/out`, IMAGE, 'sleep', 'infinity'])
const inContainer = (args) => run('docker', ['exec', CONTAINER, ...args], { maxBuffer: 1 << 20, timeout: 600000 })

async function pageCount(path) {
  const { stdout } = await inContainer(['gs', '-q', '-dNODISPLAY', '-dNOSAFER', '-c', `(${path}) (r) file runpdfbegin pdfpagecount = quit`])
  return Number(stdout.trim())
}
async function compressPdf(name) {
  const pagesBefore = await pageCount(`/in/${name}`)
  await inContainer(['gs', '-q', '-dNOPAUSE', '-dBATCH', '-dSAFER', '-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.6',
    '-dPDFSETTINGS=/ebook', '-dDetectDuplicateImages=true', `-sOutputFile=/out/${name}`, `/in/${name}`])
  const pagesAfter = await pageCount(`/out/${name}`)
  return { pagesBefore, pagesAfter, valid: pagesBefore > 0 && pagesBefore === pagesAfter }
}
async function compressImage(name) {
  await inContainer(['convert', `/in/${name}`, '-auto-orient', '-resize', '2400x2400>', '-strip', '-quality', '82', `/out/${name}`])
  return { valid: true }
}

// ---------------------------------------------------------------- compresión
const index = parseCsv((await readFile(`${FILES_DIR}/indice.csv`, 'utf8')).replace(/^﻿/, ''))
  .filter((file) => file.estado === 'descargado')
const previous = new Map()
try {
  for (const row of parseCsv((await readFile(`${OUT_DIR}/compresion.csv`, 'utf8')).replace(/^﻿/, ''))) previous.set(row.file_id, row)
} catch {
  // Primera ejecución.
}

const results = []
const queue = [...index]
let processed = 0
const started = Date.now()
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) {
    const file = queue.shift()
    const name = file.archivo_local
    const original = Number(file.tamano_bytes)
    const done = previous.get(file.file_id)
    if (done && (await size(`${OUT_DIR}/${name}`)) === Number(done.bytes_final)) {
      results.push(done)
    } else {
      const result = { file_id: file.file_id, archivo: name, metodo: 'sin cambio', bytes_original: original, bytes_final: original, paginas: '', detalle: '' }
      try {
        const extension = file.extension.toLowerCase()
        const tool = extension === 'pdf' ? compressPdf : ['jpg', 'jpeg', 'png'].includes(extension) ? compressImage : null
        if (tool) {
          const check = await tool(name)
          const compressed = await size(`${OUT_DIR}/${name}`)
          if (check.pagesBefore != null) result.paginas = `${check.pagesBefore}/${check.pagesAfter}`
          if (check.valid && compressed && compressed <= original * (1 - MIN_SAVING)) {
            Object.assign(result, { metodo: extension === 'pdf' ? 'pdf 150 ppp' : 'imagen 2400 px q82', bytes_final: compressed })
          } else {
            result.detalle = !check.valid ? 'páginas distintas: se conserva el original' : 'ahorro menor al 10 %: se conserva el original'
          }
        }
      } catch (error) {
        result.detalle = `error al comprimir, se conserva el original: ${String(error.stderr || error.message).trim().split('\n')[0].slice(0, 200)}`
      }
      // Si no se usa la versión comprimida, la carpeta de salida tiene una copia exacta del original.
      if (result.metodo === 'sin cambio') await copyFile(`${FILES_DIR}/${name}`, `${OUT_DIR}/${name}`)
      results.push(result)
    }
    if (++processed % 250 === 0) console.log(`${processed} de ${index.length} (${Math.round((Date.now() - started) / 1000)} s)`)
  }
}))
await run('docker', ['rm', '-f', CONTAINER]).catch(() => {})

// ---------------------------------------------------------------- resumen
const columns = ['file_id', 'archivo', 'metodo', 'bytes_original', 'bytes_final', 'paginas', 'detalle']
results.sort((a, b) => a.file_id.localeCompare(b.file_id))
await writeFile(`${OUT_DIR}/compresion.csv`, `﻿${[columns, ...results.map((r) => columns.map((c) => r[c]))]
  .map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`)
const total = (key) => results.reduce((sum, r) => sum + Number(r[key]), 0)
const byMethod = {}
for (const r of results) {
  byMethod[r.metodo] ??= { files: 0, before: 0, after: 0 }
  byMethod[r.metodo].files++
  byMethod[r.metodo].before += Number(r.bytes_original)
  byMethod[r.metodo].after += Number(r.bytes_final)
}
const gb = (bytes) => `${(bytes / 1024 ** 3).toFixed(2)} GB`
const mb = (bytes) => `${(bytes / 1024 ** 2).toFixed(0)} MB`
console.log(`\nAntes: ${gb(total('bytes_original'))} · después: ${gb(total('bytes_final'))} (${Math.round((1 - total('bytes_final') / total('bytes_original')) * 100)} % menos)`)
for (const [method, value] of Object.entries(byMethod)) console.log(`  ${method}: ${value.files} archivos, ${mb(value.before)} → ${mb(value.after)}`)
const errors = results.filter((r) => r.detalle.startsWith('error'))
if (errors.length) console.log(`  ${errors.length} con error (se conserva el original); ver ${OUT_DIR}/compresion.csv`)

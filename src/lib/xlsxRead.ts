// Lector mínimo de libros .xlsx para la importación (el escritor está en
// supabase/functions/_shared/xlsx.ts). Descomprime con fflate y lee el XML de
// Office Open XML con expresiones regulares: lo que generan Excel, Google Sheets,
// LibreOffice y la plantilla del CRM. Devuelve el texto de cada celda: las
// fechas como AAAA-MM-DD (o AAAA-MM-DD HH:MM si tienen hora), los booleanos
// como true/false y los números tal como se guardaron.
import { strFromU8, unzipSync } from 'fflate'

export type XlsxReadSheet = {
  name: string
  /** Filas con contenido, por número de fila (1 = encabezado); cada celda por columna desde 0. */
  rows: Map<number, string[]>
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/** Entidades XML y los escapes _xHHHH_ de Office (p. ej. _x000D_ para un retorno de carro). */
function decode(text: string) {
  return text
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, entity: string) => {
      if (entity[0] === '#') return String.fromCodePoint(entity[1] === 'x' || entity[1] === 'X' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)))
      return ENTITIES[entity] ?? match
    })
    .replace(/_x([0-9a-f]{4})_/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
}

const attribute = (attributes: string, name: string) => attributes.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1]

/** Texto de un <si> o un <is>: todos sus <t>, salvo las guías fonéticas (<rPh>). */
function richText(xml: string) {
  return [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((match) => decode(match[1])).join('')
}

/** Columna desde 0 a partir de la referencia (B7 → 1). */
function columnIndex(ref: string) {
  let index = 0
  for (const char of ref.match(/^[A-Z]+/i)?.[0].toUpperCase() ?? '') index = index * 26 + char.charCodeAt(0) - 64
  return index - 1
}

// Formatos de fecha integrados de Excel (14-22 y 45-47).
const BUILTIN_DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

/** ¿El formato de número muestra una fecha u hora? Sin texto entre comillas, colores ni corchetes. */
function isDateFormat(code: string) {
  const bare = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '')
  return /[dmyhs]/i.test(bare) && !/^general$/i.test(bare.trim())
}

/** Número de serie de Excel → AAAA-MM-DD, con la hora si no es medianoche (como la escribió el usuario, sin zona). */
function serialToText(serial: number, date1904: boolean) {
  const ms = Math.round((serial + (date1904 ? 1462 : 0)) * 86400) * 1000 + Date.UTC(1899, 11, 30)
  const iso = new Date(ms).toISOString()
  const time = iso.slice(11, 16)
  return time === '00:00' ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${time}`
}

/** Ruta dentro del zip de un destino de workbook.xml.rels (relativo a xl/ o absoluto). */
const partPath = (target: string) => (target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`)

/** Hojas del libro, en orden. Lanza un error si el archivo no es un .xlsx válido. */
export function readXlsx(bytes: Uint8Array): XlsxReadSheet[] {
  let files: Record<string, Uint8Array>
  try { files = unzipSync(bytes) } catch { throw new Error('El archivo no es un Excel (.xlsx) válido') }
  const text = (path: string) => (files[path] ? strFromU8(files[path]) : '')
  const workbook = text('xl/workbook.xml')
  if (!workbook) throw new Error('El archivo no es un Excel (.xlsx) válido')
  const date1904 = /<workbookPr\b[^>]*\bdate1904="(1|true)"/.test(workbook)

  const targets = new Map([...text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*)\/?>/g)]
    .map((match) => [attribute(match[1], 'Id'), attribute(match[1], 'Target')] as const))
  const shared = [...text('xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\s*\/>/g)].map((match) => richText(match[1] ?? ''))

  // Estilo de celda → ¿es fecha? (cellXfs, en orden, y sus formatos de número).
  const styles = text('xl/styles.xml')
  const customFormats = new Map([...styles.matchAll(/<numFmt\b([^>]*)\/?>/g)]
    .map((match) => [Number(attribute(match[1], 'numFmtId')), decode(attribute(match[1], 'formatCode') ?? '')] as const))
  const cellXfs = styles.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? ''
  const dateStyles = [...cellXfs.matchAll(/<xf\b([^>]*)\/?>/g)].map((match) => {
    const id = Number(attribute(match[1], 'numFmtId') ?? 0)
    return BUILTIN_DATES.has(id) || (customFormats.has(id) && isDateFormat(customFormats.get(id)!))
  })

  const sheets = [...workbook.matchAll(/<sheet\b([^>]*)\/?>/g)].map((match) => ({
    name: decode(attribute(match[1], 'name') ?? ''),
    path: partPath(targets.get(attribute(match[1], 'r:id')) ?? ''),
  }))

  return sheets.map(({ name, path }) => {
    const rows = new Map<number, string[]>()
    const data = text(path).match(/<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/)?.[1] ?? ''
    let rowNumber = 0
    for (const row of data.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      rowNumber = Number(attribute(row[1], 'r') ?? rowNumber + 1)
      const cells: string[] = []
      let column = -1
      for (const cell of (row[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attribute(cell[1], 'r')
        column = ref ? columnIndex(ref) : column + 1
        const body = cell[2] ?? ''
        const type = attribute(cell[1], 't') ?? 'n'
        const raw = body.match(/<v>([\s\S]*?)<\/v>/)?.[1]
        let value = ''
        if (type === 'inlineStr') value = richText(body.match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? '')
        else if (raw === undefined) value = ''
        else if (type === 's') value = shared[Number(raw)] ?? ''
        else if (type === 'b') value = raw === '1' ? 'true' : 'false'
        else if (type === 'str' || type === 'e' || type === 'd') value = decode(raw)
        else value = dateStyles[Number(attribute(cell[1], 's') ?? 0)] && Number.isFinite(Number(raw))
          ? serialToText(Number(raw), date1904) : decode(raw)
        if (value !== '') cells[column] = value
      }
      if (cells.length) rows.set(rowNumber, Array.from(cells, (value) => value ?? ''))
    }
    return { name, rows }
  })
}

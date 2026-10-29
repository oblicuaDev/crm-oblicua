// Escritor mínimo de libros .xlsx (Office Open XML), compartido por el navegador
// y las Edge Functions. Sin dependencias: quien lo usa entrega la función que
// comprime (fflate.zipSync en ambos lados). Solo lo que necesitan los informes:
// varias hojas, encabezado en negrita y fijo, fila de totales, anchos de
// columna, pesos, cantidades y porcentajes. Los textos van como inlineStr.

export type XlsxCell = string | number | null | undefined
export type XlsxColumnType = 'text' | 'money' | 'number' | 'percent'
export type XlsxColumn = { header: string; type?: XlsxColumnType; width?: number }
export type XlsxSheet = {
  name: string
  columns: XlsxColumn[]
  rows: XlsxCell[][]
  /** Última fila en negrita (p. ej. «Totales»). */
  totals?: XlsxCell[]
}

const encoder = new TextEncoder()

// Estilos (índices de cellXfs en styles.xml): 0 normal, 1 negrita, 2 pesos,
// 3 pesos en negrita, 4 cantidad, 5 cantidad en negrita, 6 porcentaje, 7 porcentaje en negrita.
const STYLE: Record<XlsxColumnType, [number, number]> = { text: [0, 1], money: [2, 3], number: [4, 5], percent: [6, 7] }

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="&quot;$&quot;\\ #,##0"/><numFmt numFmtId="165" formatCode="#,##0.###"/><numFmt numFmtId="166" formatCode="0.0%"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="166" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
</cellXfs>
</styleSheet>`

/** Sin los caracteres que XML 1.0 no admite (Excel no abre el archivo si aparecen): controles salvo tab y saltos, U+FFFE y U+FFFF. */
function withoutInvalidXml(value: string) {
  let clean = ''
  for (const char of value) {
    const code = char.charCodeAt(0)
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 0xfffe || code === 0xffff) continue
    clean += char
  }
  return clean
}

/** Texto apto para XML: escapado y sin caracteres de control que Excel rechaza. */
function xmlText(value: string) {
  return withoutInvalidXml(value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Letra de columna: 0 → A, 26 → AA. */
function columnName(index: number) {
  let name = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name
  return name
}

function cellXml(value: XlsxCell, ref: string, style: number) {
  if (value === null || value === undefined || value === '') return ''
  const s = style ? ` s="${style}"` : ''
  if (typeof value === 'number') return Number.isFinite(value) ? `<c r="${ref}"${s}><v>${value}</v></c>` : ''
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlText(value.slice(0, 32767))}</t></is></c>`
}

function sheetXml(sheet: XlsxSheet) {
  const parts: string[] = []
  const cols = sheet.columns.map((column, index) =>
    `<col min="${index + 1}" max="${index + 1}" width="${column.width ?? Math.min(48, Math.max(12, column.header.length + 4))}" customWidth="1"/>`).join('')
  parts.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
    `<cols>${cols}</cols>`, '<sheetData>')
  parts.push(`<row r="1">${sheet.columns.map((column, index) => cellXml(column.header, `${columnName(index)}1`, 1)).join('')}</row>`)
  const all = sheet.totals ? [...sheet.rows, sheet.totals] : sheet.rows
  all.forEach((row, rowIndex) => {
    const r = rowIndex + 2
    const bold = sheet.totals !== undefined && rowIndex === all.length - 1
    parts.push(`<row r="${r}">${row.map((value, index) => {
      const [normal, strong] = STYLE[sheet.columns[index]?.type ?? 'text']
      return cellXml(value, `${columnName(index)}${r}`, bold ? strong : normal)
    }).join('')}</row>`)
  })
  parts.push('</sheetData></worksheet>')
  return parts.join('')
}

/** Nombre de hoja válido para Excel: sin []:*?/\, máximo 31 caracteres y sin repetir. */
function sheetNames(sheets: XlsxSheet[]) {
  const used = new Set<string>()
  return sheets.map((sheet) => {
    const base = sheet.name.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Hoja'
    let name = base
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 31 - String(n).length - 1)} ${n}`
    used.add(name.toLowerCase())
    return name
  })
}

/** Libro .xlsx con una hoja por elemento de `sheets`. `zip` comprime {ruta: bytes} (p. ej. fflate.zipSync). */
export function buildXlsx(sheets: XlsxSheet[], zip: (files: Record<string, Uint8Array>) => Uint8Array) {
  const names = sheetNames(sheets)
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n')}
</Types>`),
    '_rels/.rels': encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`),
    'xl/workbook.xml': encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>${names.map((name, i) => `<sheet name="${xmlText(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
</workbook>`),
    'xl/_rels/workbook.xml.rels': encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('\n')}
<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`),
    'xl/styles.xml': encoder.encode(STYLES_XML),
  }
  sheets.forEach((sheet, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = encoder.encode(sheetXml(sheet)) })
  return zip(files)
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

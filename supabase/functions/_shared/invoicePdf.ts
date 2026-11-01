// PDF de una factura (o de una cotización) con el mismo diseño del documento de la app
// (src/components/invoices/InvoiceDocument.tsx): logo y título, empresa,
// «Facturar a», número y fechas, productos y servicios, totales, comentarios y
// aviso de impuestos. Carta, Helvetica; varias páginas si hay muchas líneas.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'npm:pdf-lib@1.17.1'

export type InvoicePdfLine = { name: string; description?: string; unit?: string; quantity: number; unitPrice: number; discountPct: number; net: number }

export type InvoicePdfData = {
  title: string
  logo?: { bytes: Uint8Array; type: 'png' | 'jpg' }
  /** Empresa: nombre en negrilla y luego dirección e ID fiscales. */
  company: { name: string; lines: string[] }
  billTo: string[]
  /** Rótulo del cliente: «Facturar a» (por defecto) o, en cotizaciones, «Cotizar a». */
  billToLabel?: string
  /** Número, fechas y campos personalizados, en orden. */
  meta: { label: string; value: string }[]
  total: number
  lines: InvoicePdfLine[]
  subtotal: number
  discountTotal: number
  taxTotal: number
  notes?: string
  /** Rótulo de las notas: «Comentarios» (por defecto) o «Términos y condiciones». */
  notesLabel?: string
  taxNotice: boolean
}

const PAGE = { width: 612, height: 792, margin: 50 }
const RIGHT = PAGE.width - PAGE.margin
const BLACK = rgb(0.07, 0.07, 0.08)
const MUTED = rgb(0.35, 0.35, 0.35)
const HEADER_FILL = rgb(0.96, 0.96, 0.96)

const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 })
export const cop = (value: number) => money.format(value)

export async function renderInvoicePdf(data: InvoicePdfData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(`${data.title} ${data.meta[0]?.value ?? ''}`.trim())
  pdf.setCreator('Oblicua CRM')
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)

  // Helvetica solo trae WinAnsi: los demás caracteres se cambian por equivalentes o «?».
  const supported = new Set(regular.getCharacterSet())
  const clean = (text: string) => text
    .replace(/[−‐‑]/g, '-').replace(/[    ]/g, ' ')
    .replace(/[\r\t]/g, ' ')
    .split('').map((char) => (char === '\n' || supported.has(char.codePointAt(0)!) ? char : '?')).join('')

  let page: PDFPage = pdf.addPage([PAGE.width, PAGE.height])
  let y = PAGE.height - PAGE.margin

  const draw = (text: string, x: number, top: number, { size = 10, font = regular, color = BLACK, align = 'left' as 'left' | 'right' } = {}) => {
    const value = clean(text)
    const width = font.widthOfTextAtSize(value, size)
    page.drawText(value, { x: align === 'right' ? x - width : x, y: top - size, size, font, color })
  }
  /** Parte el texto en renglones que caben en `width`. */
  const wrap = (text: string, width: number, size = 10, font: PDFFont = regular) => {
    const lines: string[] = []
    for (const paragraph of clean(text).split('\n')) {
      let line = ''
      for (const word of paragraph.split(' ')) {
        const next = line ? `${line} ${word}` : word
        if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue }
        if (line) lines.push(line)
        // Una palabra más larga que el renglón se corta.
        let rest = word
        while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
          let cut = rest.length - 1
          while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut--
          lines.push(rest.slice(0, cut))
          rest = rest.slice(cut)
        }
        line = rest
      }
      lines.push(line)
    }
    return lines
  }
  const newPage = () => { page = pdf.addPage([PAGE.width, PAGE.height]); y = PAGE.height - PAGE.margin }
  const ensure = (height: number) => { if (y - height < PAGE.margin) newPage() }

  // Logo y título.
  let logo: PDFImage | undefined
  if (data.logo) {
    try { logo = data.logo.type === 'png' ? await pdf.embedPng(data.logo.bytes) : await pdf.embedJpg(data.logo.bytes) } catch { logo = undefined }
  }
  let headerHeight = 30
  if (logo) {
    const size = logo.scaleToFit(170, 56)
    page.drawImage(logo, { x: PAGE.margin, y: y - size.height, width: size.width, height: size.height })
    headerHeight = Math.max(headerHeight, size.height)
  }
  const titleLines = wrap(data.title, 260, 24, bold)
  titleLines.forEach((line, index) => draw(line, RIGHT, y - index * 28, { size: 24, font: bold, align: 'right' }))
  y -= Math.max(headerHeight, titleLines.length * 28) + 14

  // Empresa.
  if (data.company.name) { draw(data.company.name, PAGE.margin, y, { font: bold }); y -= 14 }
  for (const line of data.company.lines) for (const part of wrap(line, 300)) { draw(part, PAGE.margin, y); y -= 14 }
  y -= 12

  // Facturar a (izquierda) y datos de la factura (derecha).
  const top = y
  draw(data.billToLabel ?? 'Facturar a', PAGE.margin, y, { font: bold })
  let left = y - 14
  for (const line of data.billTo) for (const part of wrap(line, 230)) { draw(part, PAGE.margin, left); left -= 14 }
  const labelEnd = 430
  let right = top
  for (const row of data.meta) {
    const values = wrap(row.value || ' ', RIGHT - labelEnd - 8)
    const labels = wrap(row.label, 150, 10, bold)
    labels.forEach((line, index) => draw(line, labelEnd, right - index * 14, { font: bold, align: 'right' }))
    values.forEach((line, index) => draw(line, labelEnd + 8, right - index * 14))
    right -= Math.max(labels.length, values.length) * 14 + 2
  }
  y = Math.min(left, right) - 8

  // Total con raya, en la mitad izquierda.
  const half = PAGE.margin + (RIGHT - PAGE.margin) / 2
  draw('Total', PAGE.margin, y, { font: bold })
  draw(cop(data.total), half, y, { font: bold, align: 'right' })
  y -= 15
  page.drawLine({ start: { x: PAGE.margin, y }, end: { x: half, y }, thickness: 1, color: BLACK })
  y -= 20

  // Productos y servicios.
  const columns = { qty: 395, unit: 482, amount: RIGHT - 10 }
  const nameWidth = 265
  const tableHeader = () => {
    page.drawRectangle({ x: PAGE.margin, y: y - 26, width: RIGHT - PAGE.margin, height: 26, color: HEADER_FILL, borderColor: BLACK, borderWidth: 1 })
    draw('PRODUCTOS Y SERVICIOS', PAGE.margin + 10, y - 9, { size: 9 })
    draw('CANT.', columns.qty, y - 9, { size: 9, align: 'right' })
    draw('PRECIO UNITARIO', columns.unit, y - 9, { size: 9, align: 'right' })
    draw('IMPORTE', columns.amount, y - 9, { size: 9, align: 'right' })
    y -= 26
  }
  tableHeader()
  const rows = data.lines.length ? data.lines : [null]
  for (const line of rows) {
    const texts = line ? [
      ...wrap(line.name, nameWidth).map((text) => ({ text, size: 10, color: BLACK })),
      ...(line.description ? wrap(line.description, nameWidth, 8.5).map((text) => ({ text, size: 8.5, color: MUTED })) : []),
      ...(line.discountPct > 0 ? [{ text: `Descuento ${line.discountPct} %`, size: 8.5, color: MUTED }] : []),
    ] : []
    const height = Math.max(28, texts.reduce((sum, item) => sum + item.size + 3, 0) + 16)
    if (y - height < PAGE.margin) { newPage(); tableHeader() }
    page.drawRectangle({ x: PAGE.margin, y: y - height, width: RIGHT - PAGE.margin, height, borderColor: BLACK, borderWidth: 1 })
    let textY = y - 9
    for (const item of texts) { draw(item.text, PAGE.margin + 10, textY, { size: item.size, color: item.color }); textY -= item.size + 3 }
    if (line) {
      draw(`${line.quantity.toLocaleString('es-CO')}${line.unit ? ` ${line.unit}` : ''}`, columns.qty, y - 9, { align: 'right' })
      draw(cop(line.unitPrice), columns.unit, y - 9, { align: 'right' })
    }
    draw(cop(line?.net ?? 0), columns.amount, y - 9, { align: 'right' })
    y -= height
  }
  y -= 14

  // Totales en un recuadro a la derecha.
  const totals = [
    { label: 'Subtotal', value: cop(data.subtotal + data.discountTotal) },
    ...(data.discountTotal > 0 ? [{ label: 'Descuentos', value: `- ${cop(data.discountTotal)}` }] : []),
    ...(data.taxTotal > 0 ? [{ label: 'IVA', value: cop(data.taxTotal) }] : []),
    { label: 'Total', value: cop(data.total), strong: true },
  ]
  ensure(totals.length * 26)
  const boxLeft = PAGE.margin + (RIGHT - PAGE.margin) * 0.45
  for (const row of totals) {
    page.drawRectangle({ x: boxLeft, y: y - 26, width: RIGHT - boxLeft, height: 26, borderColor: BLACK, borderWidth: 1 })
    const font = 'strong' in row ? bold : regular
    draw(row.label, boxLeft + 10, y - 8, { font })
    draw(row.value, RIGHT - 10, y - 8, { font, align: 'right' })
    y -= 26
  }

  if (data.notes?.trim()) {
    y -= 18
    ensure(30)
    draw(data.notesLabel ?? 'Comentarios', PAGE.margin, y, { font: bold })
    y -= 15
    for (const part of wrap(data.notes, RIGHT - PAGE.margin)) { ensure(14); draw(part, PAGE.margin, y); y -= 14 }
  }
  if (data.taxNotice) {
    y -= 14
    for (const part of wrap('Todos los valores están en pesos colombianos (COP) y pueden estar sujetos a impuestos sobre las ventas.', RIGHT - PAGE.margin, 8.5)) {
      ensure(12); draw(part, PAGE.margin, y, { size: 8.5, color: MUTED }); y -= 12
    }
  }
  return await pdf.save()
}

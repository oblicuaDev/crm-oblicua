// Contenido de las exportaciones del panel de informes, compartido por el
// navegador (descarga directa) y la Edge Function export-reports (en segundo
// plano): las mismas hojas, columnas y cálculos en ambos casos.
import {
  summarizeByOutcome, summarizeByStage, summarizeInvoicesByOwner,
  type InvoiceReportRow, type InvoiceStatus, type ProductSales, type SalesReportDeal, type StageOutcome,
} from './salesReport.ts'
import type { XlsxCell, XlsxSheet } from './xlsx.ts'

/** 'owners': ventas por asesor con el detalle de facturas; 'general': todo el panel. */
export type ReportExportKind = 'owners' | 'general'

export const REPORT_EXPORT_KINDS: ReportExportKind[] = ['owners', 'general']

/**
 * Filas a partir de las cuales la exportación se procesa en segundo plano y se
 * envía por correo (armar el libro en el navegador lo bloquearía).
 */
export const SYNC_EXPORT_MAX_ROWS = 5000

export type ReportExportInput = {
  kind: ReportExportKind
  /** Días AAAA-MM-DD, ambos inclusive. */
  from: string
  to: string
  /** Asesor filtrado («Todos» sin filtro). */
  ownerLabel: string
  deals: SalesReportDeal[]
  invoices: InvoiceReportRow[]
  products: ProductSales[]
  /** Posición de cada etapa (orden de pipelines y etapas). */
  stageOrder: Record<string, number>
  /** Etiqueta de cada campo personalizado de negocio por field_key. */
  fieldLabels: Record<string, string>
}

const OUTCOME: Record<StageOutcome, string> = { won: 'Ganado', open: 'En proceso', lost: 'Perdido' }
const STATUS: Record<InvoiceStatus, string> = { draft: 'Borrador', issued: 'Emitida', paid: 'Pagada', cancelled: 'Anulada' }

/** Filas que tendrá la exportación (decide si se descarga o va por correo). */
export function reportExportRows(kind: ReportExportKind, counts: { deals: number; invoices: number; products: number }) {
  return kind === 'owners' ? counts.invoices : counts.deals + counts.invoices + counts.products
}

/** Nombre del archivo: informe-ventas-por-asesor_2026-10-01_2026-10-31.xlsx */
export function reportExportFileName(kind: ReportExportKind, from: string, to: string) {
  return `${kind === 'owners' ? 'informe-ventas-por-asesor' : 'informe-general'}_${from}_${to}.xlsx`
}

const sum = <T>(items: T[], value: (item: T) => number) => items.reduce((total, item) => total + value(item), 0)
const day = (iso: string | undefined) => (iso ? iso.slice(0, 10) : '')
const ownerOf = (row: { ownerName: string | null }) => row.ownerName ?? 'Usuario'
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

function ownersSheet(invoices: InvoiceReportRow[]): XlsxSheet {
  const rows = summarizeInvoicesByOwner(invoices).sort((a, b) => b.total - a.total)
  return {
    name: 'Ventas por asesor',
    columns: [{ header: 'Asesor', width: 32 }, { header: 'Cantidad de facturas', type: 'number' }, { header: 'Subtotal (antes de impuestos)', type: 'money' },
      { header: 'Total', type: 'money', width: 18 }, { header: 'Pagado', type: 'money', width: 18 }],
    rows: rows.map((row) => [ownerOf(row), row.invoices, row.subtotal, row.total, row.paidTotal]),
    totals: ['Totales', sum(rows, (r) => r.invoices), sum(rows, (r) => r.subtotal), sum(rows, (r) => r.total), sum(rows, (r) => r.paidTotal)],
  }
}

function invoicesSheet(invoices: InvoiceReportRow[]): XlsxSheet {
  return {
    name: 'Facturas',
    columns: [{ header: 'Número' }, { header: 'Estado' }, { header: 'Emisión' }, { header: 'Vencimiento' }, { header: 'Pago' },
      { header: 'Asesor', width: 28 }, { header: 'Contacto', width: 28 }, { header: 'Empresa', width: 28 }, { header: 'Negocio', width: 32 },
      { header: 'Pipeline', width: 20 }, { header: 'Subtotal', type: 'money', width: 16 }, { header: 'Descuento', type: 'money', width: 16 },
      { header: 'IVA', type: 'money', width: 16 }, { header: 'Total', type: 'money', width: 16 }, { header: 'Pagado', type: 'money', width: 16 }],
    rows: invoices.map((i) => [i.number, STATUS[i.status], i.issueDate, i.dueDate, i.paidOn, ownerOf(i), i.contactName, i.companyName,
      i.dealName, i.pipelineName, i.subtotal, i.discountTotal, i.taxTotal, i.total, i.paidTotal]),
    totals: ['Totales', '', '', '', '', '', '', '', '', '', sum(invoices, (i) => i.subtotal), sum(invoices, (i) => i.discountTotal),
      sum(invoices, (i) => i.taxTotal), sum(invoices, (i) => i.total), sum(invoices, (i) => i.paidTotal)],
  }
}

/** Hojas del libro para el tipo de exportación. */
export function buildReportSheets(input: ReportExportInput): XlsxSheet[] {
  const period = `${input.from} a ${input.to}`
  if (input.kind === 'owners') return [ownersSheet(input.invoices), invoicesSheet(input.invoices)]

  const { outcomes, total, winRate } = summarizeByOutcome(input.deals)
  const won = outcomes.find((o) => o.outcome === 'won')!
  const invoiced = sum(input.invoices, (i) => i.total)
  const paid = sum(input.invoices, (i) => i.paidTotal)
  const summary: XlsxSheet = {
    name: 'Resumen',
    // «Valor» mezcla montos y textos: los montos toman el formato de pesos.
    columns: [{ header: 'Indicador', width: 40 }, { header: 'Valor', type: 'money', width: 24 }, { header: 'Detalle', width: 60 }],
    rows: [
      ['Periodo', period, 'Negocios por fecha de creación; facturas por fecha de emisión'],
      ['Asesor', input.ownerLabel, ''],
      ['Ventas totales', won.amount, `${plural(won.deals, 'negocio ganado', 'negocios ganados')} de ${total} creados`],
      ['Total facturado', invoiced, `${plural(input.invoices.length, 'factura emitida o pagada', 'facturas emitidas y pagadas')} (con IVA)`],
      ['Total pagado', paid, plural(input.invoices.filter((i) => i.status === 'paid').length, 'factura pagada', 'facturas pagadas')],
      ['Tasa de conversión', winRate === null ? 'Sin negocios cerrados' : `${(winRate * 100).toFixed(1).replace('.', ',')} %`, 'Ganados sobre ganados + perdidos'],
    ],
  }

  const stages = summarizeByStage(input.deals, (id) => input.stageOrder[id] ?? Number.MAX_SAFE_INTEGER)
  const stageSheet: XlsxSheet = {
    name: 'Negocios por etapa',
    columns: [{ header: 'Pipeline', width: 24 }, { header: 'Etapa', width: 32 }, { header: 'Resultado' },
      { header: 'Negocios', type: 'number' }, { header: 'Valor', type: 'money', width: 18 }],
    rows: stages.map((s) => [s.pipelineName, s.stageName, OUTCOME[s.outcome], s.deals, s.amount]),
    totals: ['Totales', '', '', total, sum(outcomes, (o) => o.amount)],
  }

  const productSheet: XlsxSheet = {
    name: 'Productos',
    columns: [{ header: 'Producto o servicio', width: 40 }, { header: 'Del catálogo' }, { header: 'Facturas', type: 'number' },
      { header: 'Cantidad', type: 'number' }, { header: 'Subtotal', type: 'money', width: 18 }, { header: 'IVA', type: 'money', width: 16 },
      { header: 'Total', type: 'money', width: 18 }, { header: 'Pagado', type: 'money', width: 18 }],
    rows: input.products.map((p) => [p.name, p.productId ? 'Sí' : 'No', p.invoices, p.quantity, p.subtotal, p.taxTotal, p.total, p.paidTotal]),
    totals: ['Totales', '', '', '', sum(input.products, (p) => p.subtotal), sum(input.products, (p) => p.taxTotal),
      sum(input.products, (p) => p.total), sum(input.products, (p) => p.paidTotal)],
  }

  // Una columna por campo personalizado con valor en algún negocio, en orden de etiqueta.
  const keys = [...new Set(input.deals.flatMap((d) => Object.keys(d.customProperties)))]
    .sort((a, b) => (input.fieldLabels[a] ?? a).localeCompare(input.fieldLabels[b] ?? b, 'es'))
  const dealSheet: XlsxSheet = {
    name: 'Negocios',
    columns: [{ header: 'Negocio', width: 36 }, { header: 'Pipeline', width: 20 }, { header: 'Etapa', width: 28 }, { header: 'Resultado' },
      { header: 'Asesor', width: 28 }, { header: 'Creado' }, { header: 'Cierre (primera factura)' }, { header: 'Valor', type: 'money', width: 16 },
      { header: 'Facturado', type: 'money', width: 16 }, { header: 'Pagado', type: 'money', width: 16 },
      ...keys.map((key) => ({ header: input.fieldLabels[key] ?? key, width: 20 }))],
    rows: input.deals.map((d) => [d.name, d.pipelineName, d.stageName, OUTCOME[d.stageOutcome], ownerOf(d), day(d.createdAt), d.closedOn,
      d.amount, d.invoicedTotal, d.paidTotal,
      ...keys.map((key): XlsxCell => {
        const value = d.customProperties[key]
        return typeof value === 'boolean' ? (value ? 'Sí' : 'No') : value
      })]),
  }

  return [summary, stageSheet, productSheet, ownersSheet(input.invoices), invoicesSheet(input.invoices), dealSheet]
}

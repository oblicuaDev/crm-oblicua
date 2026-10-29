// Modelo de los informes de ventas, compartido por el navegador
// (src/lib/salesReportRepository.ts) y la Edge Function export-reports: tipos,
// conversión de las filas de las RPC (get_sales_reports, get_invoice_reports,
// get_sales_by_product) y resúmenes. Sin dependencias ni APIs de Deno o del DOM.

export type StageOutcome = 'open' | 'won' | 'lost'
export type InvoiceStatus = 'draft' | 'issued' | 'paid' | 'cancelled'

/** Valor de un campo personalizado en un informe: número, casilla o texto (también «Solo dígitos» y fechas AAAA-MM-DD). */
export type CustomPropertyValue = string | number | boolean

/** Negocio de un informe de ventas (get_sales_reports). */
export type SalesReportDeal = {
  id: string
  name: string
  /** Valor entero en la moneda de la cuenta (COP). */
  amount: number
  pipelineId: string
  pipelineName: string
  stageId: string
  stageName: string
  stageOutcome: StageOutcome
  ownerId: string
  ownerName: string | null
  createdAt: string
  lastActivityAt?: string
  /** Emisión de su primera factura emitida o pagada (fecha de cierre). */
  closedOn?: string
  invoicedTotal: number
  paidTotal: number
  /** {field_key: valor} de los campos personalizados con valor. */
  customProperties: Record<string, CustomPropertyValue>
}

/** 'created': creación del negocio; 'closed': emisión de su primera factura. */
export type DealDateField = 'created' | 'closed'

/** Factura de un informe de comisiones (get_invoice_reports). */
export type InvoiceReportRow = {
  id: string
  number: string
  status: InvoiceStatus
  issueDate: string
  dueDate?: string
  paidOn?: string
  createdAt: string
  ownerId: string
  ownerName: string | null
  contactId?: string
  contactName?: string
  companyId?: string
  companyName?: string
  dealId?: string
  dealName?: string
  pipelineId?: string
  pipelineName?: string
  subtotal: number
  discountTotal: number
  taxTotal: number
  total: number
  /** El total si está pagada; 0 si no (no hay pagos parciales). */
  paidTotal: number
  /** Campos personalizados del negocio de origen ({} sin negocio). */
  dealCustomProperties: Record<string, CustomPropertyValue>
}

/** 'issue': emisión; 'paid': pago (solo pagadas); 'created': registro en el CRM. */
export type InvoiceDateField = 'issue' | 'paid' | 'created'

/** Ventas de un producto o servicio en el rango (get_sales_by_product). */
export type ProductSales = {
  /** Sin id: líneas libres agrupadas por nombre. */
  productId?: string
  name: string
  invoices: number
  quantity: number
  /** Neto (después de descuento, antes de IVA). */
  subtotal: number
  taxTotal: number
  total: number
  paidTotal: number
}

type Numeric = number | string

export type SalesReportRow = {
  id: string
  name: string
  amount: Numeric
  pipeline_id: string
  pipeline_name: string
  stage_id: string
  stage_name: string
  stage_outcome: StageOutcome
  owner_id: string
  owner_name: string | null
  created_at: string
  last_activity_at: string | null
  closed_on: string | null
  invoiced_total: Numeric
  paid_total: Numeric
  custom_properties: Record<string, CustomPropertyValue> | null
  total_rows: Numeric
}

export type InvoiceReportDbRow = {
  id: string
  number: string
  status: InvoiceStatus
  issue_date: string
  due_date: string | null
  paid_on: string | null
  created_at: string
  owner_id: string
  owner_name: string | null
  contact_id: string | null
  contact_name: string | null
  company_id: string | null
  company_name: string | null
  deal_id: string | null
  deal_name: string | null
  pipeline_id: string | null
  pipeline_name: string | null
  subtotal: Numeric
  discount_total: Numeric
  tax_total: Numeric
  total: Numeric
  paid_total: Numeric
  deal_custom_properties: Record<string, CustomPropertyValue> | null
  total_rows: Numeric
}

export type ProductSalesRow = {
  product_id: string | null
  product_name: string
  invoices: Numeric
  quantity: Numeric
  subtotal: Numeric
  tax_total: Numeric
  total: Numeric
  paid_total: Numeric
}

/** Máximo por página de las RPC de informes (el max_rows de la API). */
export const REPORT_PAGE_SIZE = 1000

/** Filtros de una RPC de informes: rango de días (ambos inclusive), asesor y zona horaria de quien consulta. */
export function reportRangeParams(range: { organizationId: string; from: string; to: string; ownerId?: string }, timeZone: string) {
  return {
    p_organization_id: range.organizationId, p_start_date: range.from, p_end_date: range.to,
    p_owner_id: range.ownerId || null, p_time_zone: timeZone,
  }
}

/** Todas las páginas de una RPC de informes (cada fila trae total_rows). */
export async function collectReportPages<Row extends { total_rows: Numeric }>(
  fetchPage: (offset: number, limit: number) => PromiseLike<{ data: unknown; error: unknown }>,
) {
  const rows: Row[] = []
  for (let offset = 0; ; offset += REPORT_PAGE_SIZE) {
    const { data, error } = await fetchPage(offset, REPORT_PAGE_SIZE)
    if (error) throw error
    const page = (data ?? []) as Row[]
    rows.push(...page)
    if (!page.length || rows.length >= Number(page[0].total_rows)) return rows
  }
}

export function saleFromRow(row: SalesReportRow): SalesReportDeal {
  return {
    id: row.id, name: row.name, amount: Number(row.amount),
    pipelineId: row.pipeline_id, pipelineName: row.pipeline_name,
    stageId: row.stage_id, stageName: row.stage_name, stageOutcome: row.stage_outcome,
    ownerId: row.owner_id, ownerName: row.owner_name,
    createdAt: row.created_at, lastActivityAt: row.last_activity_at ?? undefined,
    closedOn: row.closed_on ?? undefined, invoicedTotal: Number(row.invoiced_total), paidTotal: Number(row.paid_total),
    customProperties: row.custom_properties ?? {},
  }
}

export function invoiceFromRow(row: InvoiceReportDbRow): InvoiceReportRow {
  return {
    id: row.id, number: row.number, status: row.status,
    issueDate: row.issue_date, dueDate: row.due_date ?? undefined, paidOn: row.paid_on ?? undefined, createdAt: row.created_at,
    ownerId: row.owner_id, ownerName: row.owner_name,
    contactId: row.contact_id ?? undefined, contactName: row.contact_name ?? undefined,
    companyId: row.company_id ?? undefined, companyName: row.company_name ?? undefined,
    dealId: row.deal_id ?? undefined, dealName: row.deal_name ?? undefined,
    pipelineId: row.pipeline_id ?? undefined, pipelineName: row.pipeline_name ?? undefined,
    subtotal: Number(row.subtotal), discountTotal: Number(row.discount_total), taxTotal: Number(row.tax_total),
    total: Number(row.total), paidTotal: Number(row.paid_total),
    dealCustomProperties: row.deal_custom_properties ?? {},
  }
}

export function productFromRow(row: ProductSalesRow): ProductSales {
  return {
    productId: row.product_id ?? undefined, name: row.product_name, invoices: Number(row.invoices),
    quantity: Number(row.quantity), subtotal: Number(row.subtotal), taxTotal: Number(row.tax_total),
    total: Number(row.total), paidTotal: Number(row.paid_total),
  }
}

/** Filtro por campos personalizados {field_key: valor}: deben coincidir todos; `null` exige que el campo tenga algún valor. */
export type PropertyFilter = Record<string, CustomPropertyValue | null>

export function matchesProperties(properties: Record<string, CustomPropertyValue>, filter: PropertyFilter) {
  return Object.entries(filter).every(([key, expected]) => {
    const value = properties[key]
    return expected === null ? value !== undefined : value === expected
  })
}

/**
 * Suma de un campo numérico (sin valor numérico no suma). Recibe los objetos de
 * propiedades: `deals.map((d) => d.customProperties)` o `invoices.map((i) => i.dealCustomProperties)`.
 */
export function sumProperty(properties: Record<string, CustomPropertyValue>[], key: string) {
  return properties.reduce((sum, values) => {
    const value = values[key]
    return typeof value === 'number' ? sum + value : sum
  }, 0)
}

export type OwnerSalesSummary = {
  ownerId: string
  ownerName: string | null
  deals: number
  amount: number
  wonDeals: number
  wonAmount: number
}

/** Negocios por asesor: cantidad y valor, en total y en etapas de cierre ganado; de mayor a menor valor ganado. */
export function summarizeByOwner(deals: SalesReportDeal[]) {
  const byOwner = new Map<string, OwnerSalesSummary>()
  for (const deal of deals) {
    const summary = byOwner.get(deal.ownerId)
      ?? { ownerId: deal.ownerId, ownerName: deal.ownerName, deals: 0, amount: 0, wonDeals: 0, wonAmount: 0 }
    summary.deals++
    summary.amount += deal.amount
    if (deal.stageOutcome === 'won') {
      summary.wonDeals++
      summary.wonAmount += deal.amount
    }
    byOwner.set(deal.ownerId, summary)
  }
  return [...byOwner.values()].sort((a, b) => b.wonAmount - a.wonAmount || b.amount - a.amount)
}

export type OwnerInvoiceSummary = {
  ownerId: string
  ownerName: string | null
  invoices: number
  /** Antes de impuestos (después de descuentos). */
  subtotal: number
  /** Con impuestos y descuentos. */
  total: number
  paidInvoices: number
  /** Base habitual de comisión: subtotal (sin IVA) de las facturas pagadas. */
  paidSubtotal: number
  paidTotal: number
}

/**
 * Facturas por asesor, de mayor a menor subtotal pagado. La comisión se calcula
 * sobre esto con la tasa que defina cada cuenta (no vive en el código).
 */
export function summarizeInvoicesByOwner(invoices: InvoiceReportRow[]) {
  const byOwner = new Map<string, OwnerInvoiceSummary>()
  for (const invoice of invoices) {
    const summary = byOwner.get(invoice.ownerId)
      ?? { ownerId: invoice.ownerId, ownerName: invoice.ownerName, invoices: 0, subtotal: 0, total: 0, paidInvoices: 0, paidSubtotal: 0, paidTotal: 0 }
    summary.invoices++
    summary.subtotal += invoice.subtotal
    summary.total += invoice.total
    if (invoice.status === 'paid') {
      summary.paidInvoices++
      summary.paidSubtotal += invoice.subtotal
      summary.paidTotal += invoice.paidTotal
    }
    byOwner.set(invoice.ownerId, summary)
  }
  return [...byOwner.values()].sort((a, b) => b.paidSubtotal - a.paidSubtotal || b.total - a.total)
}

export type OutcomeSummary = { outcome: StageOutcome; deals: number; amount: number }

/**
 * Negocios por resultado de su etapa actual (en el orden ganados, en proceso,
 * perdidos) y la tasa de conversión: ganados sobre cerrados (ganados + perdidos).
 */
export function summarizeByOutcome(deals: SalesReportDeal[]) {
  const outcomes: OutcomeSummary[] = (['won', 'open', 'lost'] as StageOutcome[]).map((outcome) => {
    const matching = deals.filter((deal) => deal.stageOutcome === outcome)
    return { outcome, deals: matching.length, amount: matching.reduce((sum, deal) => sum + deal.amount, 0) }
  })
  const won = outcomes[0].deals
  const closed = won + outcomes[2].deals
  return { outcomes, total: deals.length, winRate: closed ? won / closed : null }
}

export type StageSummary = {
  stageId: string
  stageName: string
  pipelineId: string
  pipelineName: string
  outcome: StageOutcome
  deals: number
  amount: number
}

/** Negocios por etapa actual, en el orden de los pipelines y sus etapas (`order` = posición de cada etapa). */
export function summarizeByStage(deals: SalesReportDeal[], order: (stageId: string) => number) {
  const byStage = new Map<string, StageSummary>()
  for (const deal of deals) {
    const summary = byStage.get(deal.stageId) ?? {
      stageId: deal.stageId, stageName: deal.stageName, pipelineId: deal.pipelineId, pipelineName: deal.pipelineName,
      outcome: deal.stageOutcome, deals: 0, amount: 0,
    }
    summary.deals++
    summary.amount += deal.amount
    byStage.set(deal.stageId, summary)
  }
  return [...byStage.values()].sort((a, b) => order(a.stageId) - order(b.stageId))
}

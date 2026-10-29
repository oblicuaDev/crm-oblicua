import { supabase } from './supabase'
import {
  collectReportPages, invoiceFromRow, productFromRow, reportRangeParams, saleFromRow,
  type DealDateField, type InvoiceDateField, type InvoiceReportDbRow, type InvoiceStatus, type ProductSalesRow, type SalesReportRow,
} from '../../supabase/functions/_shared/salesReport.ts'

// Tipos, conversión y resúmenes viven en el módulo compartido con la Edge
// Function export-reports, para que la exportación calcule igual que el panel.
export * from '../../supabase/functions/_shared/salesReport.ts'

/** Rango y asesor comunes a los informes (las funciones solo aíslan por cuenta). */
export type ReportRange = {
  organizationId: string
  /** Días AAAA-MM-DD, ambos inclusive. */
  from: string
  to: string
  ownerId?: string
}

/** Zona horaria del navegador: la base convierte con ella las fechas con hora a días. */
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

/** Negocios del rango por creación o por cierre (primera factura). */
export async function fetchSalesReport(range: ReportRange, dateField: DealDateField = 'created') {
  const params = { ...reportRangeParams(range, browserTimeZone()), p_date_field: dateField }
  const rows = await collectReportPages<SalesReportRow>((offset, limit) =>
    supabase.rpc('get_sales_reports', { ...params, p_offset: offset, p_limit: limit }))
  return rows.map(saleFromRow)
}

/** Facturas del rango por emisión, pago o registro; por defecto las pagadas en el rango. */
export async function fetchInvoiceReport(range: ReportRange, dateField: InvoiceDateField = 'paid',
  statuses: InvoiceStatus[] = ['issued', 'paid']) {
  const params = { ...reportRangeParams(range, browserTimeZone()), p_date_field: dateField, p_statuses: statuses }
  const rows = await collectReportPages<InvoiceReportDbRow>((offset, limit) =>
    supabase.rpc('get_invoice_reports', { ...params, p_offset: offset, p_limit: limit }))
  return rows.map(invoiceFromRow)
}

/** Líneas de factura del rango agrupadas por producto, de mayor a menor subtotal. */
export async function fetchProductSales(range: ReportRange, dateField: InvoiceDateField = 'issue',
  statuses: InvoiceStatus[] = ['issued', 'paid']) {
  const { data, error } = await supabase.rpc('get_sales_by_product', {
    ...reportRangeParams(range, browserTimeZone()), p_date_field: dateField, p_statuses: statuses,
  })
  if (error) throw error
  return (data as ProductSalesRow[]).map(productFromRow)
}

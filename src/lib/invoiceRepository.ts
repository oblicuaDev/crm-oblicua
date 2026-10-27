import { supabase } from './supabase'
import type { Invoice, InvoiceItem, InvoiceStatus } from '../types'

type ItemRow = {
  product_id: string | null; position: number; name: string; description: string | null; unit: string | null
  quantity: number | string; unit_price: number | string; discount_pct: number | string; tax_rate: number | string; deleted_at: string | null
}
type InvoiceRow = {
  id: string; number: string; status: InvoiceStatus; issue_date: string; due_date: string | null; paid_on: string | null
  owner_id: string; contact_id: string | null; company_id: string | null; deal_id: string | null; notes: string | null
  subtotal: number | string; discount_total: number | string; tax_total: number | string; total: number | string
  created_by: string; created_at: string; invoice_items: ItemRow[]
}

// Las líneas vienen con la factura; las archivadas (versiones anteriores) se descartan al leer.
const INVOICE_COLUMNS = 'id,number,status,issue_date,due_date,paid_on,owner_id,contact_id,company_id,deal_id,notes,'
  + 'subtotal,discount_total,tax_total,total,created_by,created_at,'
  + 'invoice_items(product_id,position,name,description,unit,quantity,unit_price,discount_pct,tax_rate,deleted_at)'

function invoiceFromRow(row: InvoiceRow): Invoice {
  return {
    id: row.id, number: row.number, status: row.status, issueDate: row.issue_date, dueDate: row.due_date ?? undefined,
    paidOn: row.paid_on ?? undefined, ownerId: row.owner_id, contactId: row.contact_id ?? undefined,
    companyId: row.company_id ?? undefined, dealId: row.deal_id ?? undefined, notes: row.notes ?? undefined,
    subtotal: Number(row.subtotal), discountTotal: Number(row.discount_total), taxTotal: Number(row.tax_total), total: Number(row.total),
    createdBy: row.created_by, createdAt: row.created_at,
    items: (row.invoice_items ?? []).filter((item) => !item.deleted_at).sort((a, b) => a.position - b.position).map((item) => ({
      productId: item.product_id ?? undefined, name: item.name, description: item.description ?? undefined, unit: item.unit ?? undefined,
      quantity: Number(item.quantity), unitPrice: Number(item.unit_price), discountPct: Number(item.discount_pct), taxRate: Number(item.tax_rate),
    })),
  }
}

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100

/**
 * Valores de una línea, para mostrarlos mientras se edita. Réplica de las
 * columnas calculadas de invoice_items (migración 20261106100000_invoice_module.sql).
 */
export function itemAmounts(item: Pick<InvoiceItem, 'quantity' | 'unitPrice' | 'discountPct' | 'taxRate'>) {
  const gross = round2(item.quantity * item.unitPrice)
  const net = round2(item.quantity * item.unitPrice * (1 - item.discountPct / 100))
  const tax = round2(net * item.taxRate / 100)
  return { gross, net, tax, total: round2(net + tax) }
}

/** Totales de la factura (réplica de oblicua_private.sync_invoice_totals). */
export function invoiceTotals(items: InvoiceItem[]) {
  const sums = items.map(itemAmounts).reduce((acc, line) => ({ gross: acc.gross + line.gross, net: acc.net + line.net, tax: acc.tax + line.tax }), { gross: 0, net: 0, tax: 0 })
  return { subtotal: round2(sums.net), discountTotal: round2(sums.gross - sums.net), taxTotal: round2(sums.tax), total: round2(sums.net + sums.tax) }
}

/** Mensaje legible para los errores de la base en facturas. */
export function invoiceErrorMessage(cause: unknown): string {
  const error = cause as { code?: string; message?: string }
  const message = error?.message ?? ''
  if (error?.code === '23505') return 'Ya existe una factura con ese número.'
  if (message.includes('no está activo en el catálogo')) return 'Uno de los productos ya no está activo en el catálogo. Quítalo o elige otro.'
  if (message.includes('al menos una línea')) return 'La factura necesita al menos una línea.'
  if (message.includes('Cambio de estado')) return 'Ese cambio de estado no está permitido.'
  if (message.includes('no cambia de número')) return 'Una factura emitida no cambia de número, fecha ni cliente.'
  if (message.includes('líneas de una factura en borrador')) return 'Solo se cambian las líneas de una factura en borrador.'
  if (message.includes('anulada')) return 'La factura está anulada.'
  if (message.includes('propietario debe ser')) return 'El asesor debe ser un usuario activo de la cuenta.'
  if (message.includes('archivad')) return 'El cliente o el negocio ya no está disponible.'
  if (message.includes('no tienes permiso') || error?.code === '42501') return 'Solo el asesor, quien la registró o un administrador puede editar esta factura.'
  if (error?.code === '23514') return 'Revisa los datos: la factura necesita un contacto o una empresa, y el vencimiento no puede ser anterior a la emisión.'
  return 'No se pudo guardar la factura. Revisa los datos y la conexión.'
}

/** Búsqueda, filtros y orden de la lista de facturas; se resuelven en la base. */
export type InvoiceQuery = {
  search?: string
  status?: InvoiceStatus
  ownerId?: string
  /** Fecha de emisión, AAAA-MM-DD (incluidas). */
  from?: string
  to?: string
  /** Facturas de un registro. */
  record?: { type: 'contact' | 'company' | 'deal'; id: string }
  sort?: 'issueDate' | 'number' | 'total' | 'createdAt'
  desc?: boolean
}

const SORT_COLUMNS = { issueDate: 'issue_date', number: 'number', total: 'total', createdAt: 'created_at' } as const
const RECORD_COLUMNS = { contact: 'contact_id', company: 'company_id', deal: 'deal_id' } as const

/** Ids de una página y el total de facturas que cumplen la consulta. */
export async function listInvoiceIds(query: InvoiceQuery, offset: number, limit: number) {
  let request = supabase.from('invoices').select('id', { count: 'exact' }).is('deleted_at', null)
  const search = query.search?.trim()
  if (search) request = request.ilike('number', `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
  if (query.status) request = request.eq('status', query.status)
  if (query.ownerId) request = request.eq('owner_id', query.ownerId)
  if (query.from) request = request.gte('issue_date', query.from)
  if (query.to) request = request.lte('issue_date', query.to)
  if (query.record) request = request.eq(RECORD_COLUMNS[query.record.type], query.record.id)
  const { data, error, count } = await request
    .order(SORT_COLUMNS[query.sort ?? 'issueDate'], { ascending: !(query.desc ?? true) }).order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)
  if (error) throw error
  return { ids: (data as { id: string }[]).map((row) => row.id), total: count ?? 0 }
}

/** Facturas por id con sus líneas activas (las archivadas no vuelven). */
export async function loadInvoicesByIds(ids: string[]) {
  const invoices: Invoice[] = []
  for (let start = 0; start < ids.length; start += 100) {
    const { data, error } = await supabase.from('invoices').select(INVOICE_COLUMNS).in('id', ids.slice(start, start + 100)).is('deleted_at', null)
    if (error) throw error
    invoices.push(...(data as unknown as InvoiceRow[]).map(invoiceFromRow))
  }
  return invoices
}

export type InvoiceInput = Pick<Invoice, 'number' | 'issueDate' | 'dueDate' | 'ownerId' | 'contactId' | 'companyId' | 'dealId' | 'notes' | 'items'>

/** Guarda el borrador y reemplaza sus líneas en una sola transacción (función save_invoice). */
export async function saveInvoice(id: string | null, input: InvoiceInput) {
  const { data, error } = await supabase.rpc('save_invoice', {
    p_id: id,
    p_invoice: {
      number: input.number.trim(), issue_date: input.issueDate, due_date: input.dueDate || null, owner_id: input.ownerId,
      contact_id: input.contactId || null, company_id: input.companyId || null, deal_id: input.dealId || null, notes: input.notes?.trim() || null,
    },
    p_items: input.items.map((item) => ({
      product_id: item.productId || null, name: item.name.trim(), description: item.description?.trim() || null, unit: item.unit?.trim() || null,
      quantity: item.quantity, unit_price: item.unitPrice, discount_pct: item.discountPct, tax_rate: item.taxRate,
    })),
  })
  if (error) throw error
  return data as string
}

/** Cambia el estado; al pagar se guarda la fecha de pago y al corregir el pago se quita. */
export async function setInvoiceStatus(id: string, status: InvoiceStatus, paidOn?: string) {
  const { data, error } = await supabase.from('invoices')
    .update({ status, paid_on: status === 'paid' ? paidOn ?? new Date().toISOString().slice(0, 10) : null })
    .eq('id', id).select('id').single()
  if (error || !data) throw error ?? new Error('No se pudo cambiar el estado')
}

/** Cambios que siguen permitidos tras emitir: asesor, negocio, vencimiento y notas. */
export async function updateInvoiceDetails(id: string, patch: Partial<Pick<Invoice, 'ownerId' | 'dealId' | 'dueDate' | 'notes'>>) {
  const row: Record<string, unknown> = {}
  if (patch.ownerId !== undefined) row.owner_id = patch.ownerId
  if (patch.dealId !== undefined) row.deal_id = patch.dealId || null
  if (patch.dueDate !== undefined) row.due_date = patch.dueDate || null
  if (patch.notes !== undefined) row.notes = patch.notes.trim() || null
  const { data, error } = await supabase.from('invoices').update(row).eq('id', id).select('id').single()
  if (error || !data) throw error ?? new Error('No se pudo actualizar la factura')
}

/** Solo los borradores se eliminan (borrado lógico); las emitidas se anulan. */
export async function archiveInvoice(id: string, userId: string) {
  const { error, count } = await supabase.from('invoices')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId }, { count: 'exact' }).eq('id', id).is('deleted_at', null)
  if (error) throw error
  if (!count) throw Object.assign(new Error('No se pudo eliminar la factura'), { code: '42501' })
}

export type OwnerSales = { ownerId: string; invoiceCount: number; subtotal: number; taxTotal: number; total: number; paidTotal: number }

/** Ventas por asesor (emitidas y pagadas) entre dos fechas de emisión. */
export async function salesByOwner(from?: string, to?: string) {
  const { data, error } = await supabase.rpc('invoice_sales_by_owner', { p_from: from || null, p_to: to || null })
  if (error) throw error
  return (data as { owner_id: string; invoice_count: number; subtotal: number | string; tax_total: number | string; total: number | string; paid_total: number | string }[])
    .map((row): OwnerSales => ({
      ownerId: row.owner_id, invoiceCount: Number(row.invoice_count), subtotal: Number(row.subtotal),
      taxTotal: Number(row.tax_total), total: Number(row.total), paidTotal: Number(row.paid_total),
    }))
}

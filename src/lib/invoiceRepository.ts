import { supabase } from './supabase'
import type { DocumentField, Invoice, InvoiceItem, InvoiceStatus } from '../types'

type ItemRow = {
  product_id: string | null; position: number; name: string; description: string | null; unit: string | null
  quantity: number | string; unit_price: number | string; discount_pct: number | string; tax_rate: number | string; deleted_at: string | null
}
type InvoiceRow = {
  id: string; number: string; status: InvoiceStatus; issue_date: string; due_date: string | null; paid_on: string | null
  owner_id: string; contact_id: string | null; company_id: string | null; deal_id: string | null; notes: string | null
  client_document: string | null; client_contact_info: string | null; seller_name: string | null; point_of_sale: string | null; location_id: string | null; payment_method_id: string | null; paid_method_id: string | null; paid_by: string | null; preset_id: string | null; document_fields: DocumentField[] | null
  subtotal: number | string; discount_total: number | string; tax_total: number | string; total: number | string
  created_by: string; created_at: string; invoice_items: ItemRow[]
}

// Las líneas vienen con la factura; las archivadas (versiones anteriores) se descartan al leer.
const INVOICE_COLUMNS = 'id,number,status,issue_date,due_date,paid_on,owner_id,contact_id,company_id,deal_id,notes,'
  + 'client_document,client_contact_info,seller_name,point_of_sale,location_id,payment_method_id,paid_method_id,paid_by,preset_id,document_fields,subtotal,discount_total,tax_total,total,created_by,created_at,'
  + 'invoice_items(product_id,position,name,description,unit,quantity,unit_price,discount_pct,tax_rate,deleted_at)'

function invoiceFromRow(row: InvoiceRow): Invoice {
  return {
    id: row.id, number: row.number, status: row.status, issueDate: row.issue_date, dueDate: row.due_date ?? undefined,
    paidOn: row.paid_on ?? undefined, ownerId: row.owner_id, contactId: row.contact_id ?? undefined,
    companyId: row.company_id ?? undefined, dealId: row.deal_id ?? undefined, notes: row.notes ?? undefined,
    clientDocument: row.client_document ?? undefined, clientContactInfo: row.client_contact_info ?? undefined,
    sellerName: row.seller_name ?? undefined, pointOfSale: row.point_of_sale ?? undefined, locationId: row.location_id ?? undefined, paymentMethodId: row.payment_method_id ?? undefined, paidMethodId: row.paid_method_id ?? undefined, paidBy: row.paid_by ?? undefined,
    presetId: row.preset_id ?? undefined, documentFields: row.document_fields ?? undefined,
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
  if (message.includes('está reservado')) return 'Ese número está reservado: otra persona está creando una factura con él. Usa otro.'
  if (message.includes('no está activo en el catálogo')) return 'Uno de los productos ya no está activo en el catálogo. Quítalo o elige otro.'
  if (message.includes('al menos una línea')) return 'La factura necesita al menos una línea.'
  if (message.includes('Cambio de estado')) return 'Ese cambio de estado no está permitido.'
  if (message.includes('no cambia de número')) return 'Una factura emitida no cambia de número, fecha ni cliente.'
  if (message.includes('líneas de una factura en borrador')) return 'Solo se cambian las líneas de una factura en borrador.'
  if (message.includes('anulada')) return 'La factura está anulada.'
  if (message.includes('campos personalizados de la factura')) return 'El ajuste preestablecido no permite cambiar los campos personalizados de la factura.'
  if (message.includes('ajuste preestablecido no existe')) return 'El ajuste preestablecido ya no existe. Elige otro.'
  if (message.includes('sede no existe')) return 'La sede ya no existe o está inactiva. Elige otra.'
  if (message.includes('método de pago no existe')) return 'El método de pago ya no existe o está inactivo. Elige otro.'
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
  /** Abiertas con vencimiento pasado («Atrasado») o desde hoy («Próximamente»). */
  due?: 'overdue' | 'upcoming'
  ownerId?: string
  pointOfSale?: string
  /** Fecha de emisión, AAAA-MM-DD (incluidas). */
  from?: string
  to?: string
  /** Fecha de vencimiento, AAAA-MM-DD (incluidas). */
  dueFrom?: string
  dueTo?: string
  /** Facturas de un registro. */
  record?: { type: 'contact' | 'company' | 'deal'; id: string }
  sort?: 'issueDate' | 'dueDate' | 'number' | 'total' | 'createdAt'
  desc?: boolean
}

const SORT_COLUMNS = { issueDate: 'issue_date', dueDate: 'due_date', number: 'number', total: 'total', createdAt: 'created_at' } as const
const RECORD_COLUMNS = { contact: 'contact_id', company: 'company_id', deal: 'deal_id' } as const

/** Ids de una página y el total de facturas que cumplen la consulta. */
export async function listInvoiceIds(query: InvoiceQuery, offset: number, limit: number) {
  let request = supabase.from('invoices').select('id', { count: 'exact' }).is('deleted_at', null)
  const search = query.search?.trim()
  // Por número o cédula del cliente. Dentro del filtro «or» el valor va entre comillas
  // (admite comas y paréntesis), escapando comillas y barras.
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    const quoted = `"${like.replace(/["\\]/g, (c) => `\\${c}`)}"`
    request = request.or(`number.ilike.${quoted},client_document.ilike.${quoted}`)
  }
  if (query.status) request = request.eq('status', query.status)
  if (query.due) {
    const today = new Date().toLocaleDateString('en-CA')
    request = request.eq('status', 'issued')
    request = query.due === 'overdue' ? request.lt('due_date', today) : request.gte('due_date', today)
  }
  if (query.ownerId) request = request.eq('owner_id', query.ownerId)
  if (query.pointOfSale) request = request.eq('point_of_sale', query.pointOfSale)
  if (query.from) request = request.gte('issue_date', query.from)
  if (query.to) request = request.lte('issue_date', query.to)
  if (query.dueFrom) request = request.gte('due_date', query.dueFrom)
  if (query.dueTo) request = request.lte('due_date', query.dueTo)
  if (query.record) request = request.eq(RECORD_COLUMNS[query.record.type], query.record.id)
  const { data, error, count } = await request
    // Sin vencimiento siempre al final, en cualquier sentido.
    .order(SORT_COLUMNS[query.sort ?? 'issueDate'], { ascending: !(query.desc ?? true), nullsFirst: false }).order('created_at', { ascending: false })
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

export type InvoiceInput = Pick<Invoice, 'number' | 'issueDate' | 'dueDate' | 'ownerId' | 'contactId' | 'companyId' | 'dealId' | 'notes'
  | 'clientDocument' | 'clientContactInfo' | 'sellerName' | 'pointOfSale' | 'locationId' | 'paymentMethodId' | 'presetId' | 'items'>

/** Guarda el borrador y reemplaza sus líneas en una sola transacción (función save_invoice). */
export async function saveInvoice(id: string | null, input: InvoiceInput) {
  const { data, error } = await supabase.rpc('save_invoice', {
    p_id: id,
    p_invoice: {
      number: input.number.trim(), issue_date: input.issueDate, due_date: input.dueDate || null, owner_id: input.ownerId,
      contact_id: input.contactId || null, company_id: input.companyId || null, deal_id: input.dealId || null, notes: input.notes?.trim() || null,
      client_document: input.clientDocument?.trim() || null, client_contact_info: input.clientContactInfo?.trim() || null,
      seller_name: input.sellerName?.trim() || null, point_of_sale: input.pointOfSale?.trim() || null, preset_id: input.presetId || null,
      location_id: input.locationId || null, payment_method_id: input.paymentMethodId || null,
    },
    p_items: input.items.map((item) => ({
      product_id: item.productId || null, name: item.name.trim(), description: item.description?.trim() || null, unit: item.unit?.trim() || null,
      quantity: item.quantity, unit_price: item.unitPrice, discount_pct: item.discountPct, tax_rate: item.taxRate,
    })),
  })
  if (error) throw error
  return data as string
}

/** Cambia el estado; al pagar se guardan la fecha y el método de pago, y al corregir el pago se quitan. */
export async function setInvoiceStatus(id: string, status: InvoiceStatus, paidOn?: string, paidMethodId?: string) {
  const { data, error } = await supabase.from('invoices')
    .update({ status, paid_on: status === 'paid' ? paidOn ?? new Date().toISOString().slice(0, 10) : null,
      paid_method_id: status === 'paid' ? paidMethodId || null : null })
    .eq('id', id).select('id').single()
  if (error || !data) throw error ?? new Error('No se pudo cambiar el estado')
}

/**
 * Registra el pago de una factura abierta. Lo puede hacer cualquier persona de
 * la cuenta, no solo quien puede editar la factura (quien recibe el dinero no
 * siempre es quien la hizo); la base guarda quién lo registró.
 */
export async function registerInvoicePayment(id: string, paidOn: string, paidMethodId?: string) {
  const { error } = await supabase.rpc('register_invoice_payment', { p_invoice_id: id, p_paid_on: paidOn, p_paid_method_id: paidMethodId || null })
  if (error) throw error
}

export type InvoiceDetailsPatch = Partial<Pick<Invoice, 'ownerId' | 'dealId' | 'dueDate' | 'notes'
  | 'clientDocument' | 'clientContactInfo' | 'sellerName' | 'pointOfSale'>> & { presetId?: string | null; documentFields?: DocumentField[] | null; locationId?: string | null; paymentMethodId?: string | null }

/** Cambios que siguen permitidos tras emitir: asesor, negocio, vencimiento, comentarios y datos de la venta. */
export async function updateInvoiceDetails(id: string, patch: InvoiceDetailsPatch) {
  const row: Record<string, unknown> = {}
  if (patch.ownerId !== undefined) row.owner_id = patch.ownerId
  if (patch.dealId !== undefined) row.deal_id = patch.dealId || null
  if (patch.dueDate !== undefined) row.due_date = patch.dueDate || null
  if (patch.notes !== undefined) row.notes = patch.notes.trim() || null
  if (patch.clientDocument !== undefined) row.client_document = patch.clientDocument.trim() || null
  if (patch.clientContactInfo !== undefined) row.client_contact_info = patch.clientContactInfo.trim() || null
  if (patch.sellerName !== undefined) row.seller_name = patch.sellerName.trim() || null
  if (patch.pointOfSale !== undefined) row.point_of_sale = patch.pointOfSale.trim() || null
  if (patch.presetId !== undefined) row.preset_id = patch.presetId
  if (patch.locationId !== undefined) row.location_id = patch.locationId
  if (patch.paymentMethodId !== undefined) row.payment_method_id = patch.paymentMethodId
  if (patch.documentFields !== undefined) row.document_fields = patch.documentFields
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

/**
 * Aparta el siguiente número de factura para quien llama por 10 minutos (mismo
 * prefijo, p. ej. CDCVFP-6553). Con `current` renueva esa reserva; si se perdió,
 * aparta otro. Null si la cuenta aún no tiene facturas de las que seguir la numeración.
 */
export async function reserveInvoiceNumber(current?: string): Promise<{ number: string; renewed: boolean } | null> {
  const { data, error } = await supabase.rpc('reserve_invoice_number', { p_current: current || null })
  if (error) throw error
  const row = data as { number: string; renewed: boolean } | null
  return row?.number ? { number: row.number, renewed: row.renewed } : null
}

/** Suelta el número apartado para que lo tome la siguiente persona. */
export async function releaseInvoiceNumber(number: string) {
  const { error } = await supabase.rpc('release_invoice_number', { p_number: number })
  if (error) throw error
}

/** El guardado falló porque el número ya está en otra factura o apartado por otra persona. */
export function isInvoiceNumberTaken(cause: unknown) {
  const error = cause as { code?: string; message?: string; hint?: string }
  return error?.code === '23505' || error?.hint === 'invoice_number_reserved'
}

/** Puntos de venta ya usados en la cuenta. */
export async function invoicePointsOfSale() {
  const { data, error } = await supabase.rpc('invoice_points_of_sale')
  if (error) throw error
  return (data as string[] | null) ?? []
}

export type OwnerSales ={ ownerId: string; invoiceCount: number; subtotal: number; taxTotal: number; total: number; paidTotal: number }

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

export type InvoiceSend = { id: string; recipient: string; status: 'queued' | 'sent' | 'failed'; createdAt: string; createdBy: string }

/** Envíos por correo de una factura, del más reciente al más antiguo. */
export async function loadInvoiceSends(invoiceId: string) {
  const { data, error } = await supabase.from('invoice_sends').select('id,recipient,status,created_at,created_by')
    .eq('invoice_id', invoiceId).order('created_at', { ascending: false }).limit(20)
  if (error) throw error
  return (data as { id: string; recipient: string; status: InvoiceSend['status']; created_at: string; created_by: string }[])
    .map((row): InvoiceSend => ({ id: row.id, recipient: row.recipient, status: row.status, createdAt: row.created_at, createdBy: row.created_by }))
}

/** Llama a la función invoice-document con la sesión del usuario. */
async function invoiceDocumentRequest(invoiceId: string, action: 'pdf' | 'send') {
  const { data: { session } } = await supabase.auth.getSession()
  const response = await fetch(`${__SUPABASE_URL__}/functions/v1/invoice-document`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: __SUPABASE_PUBLISHABLE_KEY__, Authorization: `Bearer ${session?.access_token ?? ''}` },
    body: JSON.stringify({ invoice_id: invoiceId, action }),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string }
    throw new Error(body.error || 'No se pudo completar la solicitud')
  }
  return response
}

/** Descarga el PDF de la factura, generado en el servidor. */
export async function downloadInvoicePdf(invoiceId: string, number: string) {
  const blob = await (await invoiceDocumentRequest(invoiceId, 'pdf')).blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `Factura ${number}.pdf`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Envía la factura en PDF al correo del contacto de facturación; devuelve a quién se envió. */
export async function sendInvoiceEmail(invoiceId: string) {
  return (await (await invoiceDocumentRequest(invoiceId, 'send')).json()) as { id: string; recipient: string }
}

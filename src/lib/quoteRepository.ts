import { supabase } from './supabase'
import type { InvoiceItem, Quote, QuoteStatus } from '../types'

// Cotizaciones en la base (migración 20261125090000_quotes_and_comments.sql). Las
// líneas y los totales se calculan como en las facturas: para mostrarlos mientras se
// edita sirven itemAmounts e invoiceTotals de invoiceRepository.

type ItemRow = {
  product_id: string | null; position: number; name: string; description: string | null; unit: string | null
  quantity: number | string; unit_price: number | string; discount_pct: number | string; tax_rate: number | string; deleted_at: string | null
}
type QuoteRow = {
  id: string; number: string; title: string; status: QuoteStatus; issue_date: string; expires_on: string | null
  owner_id: string; contact_id: string | null; company_id: string | null; deal_id: string | null; terms: string | null; notes: string | null
  subtotal: number | string; discount_total: number | string; tax_total: number | string; total: number | string
  sent_at: string | null; decided_at: string | null; invoice_id: string | null; created_by: string; created_at: string; quote_items: ItemRow[]
}

const QUOTE_COLUMNS = 'id,number,title,status,issue_date,expires_on,owner_id,contact_id,company_id,deal_id,terms,notes,'
  + 'subtotal,discount_total,tax_total,total,sent_at,decided_at,invoice_id,created_by,created_at,'
  + 'quote_items(product_id,position,name,description,unit,quantity,unit_price,discount_pct,tax_rate,deleted_at)'

function quoteFromRow(row: QuoteRow): Quote {
  return {
    id: row.id, number: row.number, title: row.title, status: row.status, issueDate: row.issue_date, expiresOn: row.expires_on ?? undefined,
    ownerId: row.owner_id, contactId: row.contact_id ?? undefined, companyId: row.company_id ?? undefined, dealId: row.deal_id ?? undefined,
    terms: row.terms ?? undefined, notes: row.notes ?? undefined,
    subtotal: Number(row.subtotal), discountTotal: Number(row.discount_total), taxTotal: Number(row.tax_total), total: Number(row.total),
    sentAt: row.sent_at ?? undefined, decidedAt: row.decided_at ?? undefined, invoiceId: row.invoice_id ?? undefined,
    createdBy: row.created_by, createdAt: row.created_at,
    items: (row.quote_items ?? []).filter((item) => !item.deleted_at).sort((a, b) => a.position - b.position).map((item): InvoiceItem => ({
      productId: item.product_id ?? undefined, name: item.name, description: item.description ?? undefined, unit: item.unit ?? undefined,
      quantity: Number(item.quantity), unitPrice: Number(item.unit_price), discountPct: Number(item.discount_pct), taxRate: Number(item.tax_rate),
    })),
  }
}

/** Enviada con la fecha de validez ya pasada: se muestra como vencida aunque nadie la haya marcado. */
export function isPastDue(quote: Pick<Quote, 'status' | 'expiresOn'>) {
  return quote.status === 'sent' && Boolean(quote.expiresOn) && quote.expiresOn! < new Date().toLocaleDateString('en-CA')
}

/** Mensaje legible para los errores de la base en cotizaciones. */
export function quoteErrorMessage(cause: unknown): string {
  const error = cause as { code?: string; message?: string }
  const message = error?.message ?? ''
  if (message.includes('no está activo en el catálogo')) return 'Uno de los productos ya no está activo en el catálogo. Quítalo o elige otro.'
  if (message.includes('al menos una línea')) return 'La cotización necesita al menos una línea.'
  if (message.includes('Cambio de estado')) return 'Ese cambio de estado no está permitido.'
  if (message.includes('vuelve la cotización a borrador')) return 'Para cambiar el número, la fecha, el título o el cliente, vuelve la cotización a borrador.'
  if (message.includes('líneas de una cotización en borrador')) return 'Solo se cambian las líneas de una cotización en borrador.'
  if (message.includes('ya tiene factura')) return 'La cotización ya tiene factura.'
  if (message.includes('cotización aceptada')) return 'Solo se factura una cotización aceptada.'
  if (message.includes('número de la factura')) return 'Indica el número de la factura: la cuenta aún no tiene facturas de las que seguir la numeración.'
  if (error?.code === '23505') return 'Ya existe una factura con ese número.'
  if (message.includes('propietario debe ser')) return 'El asesor debe ser un usuario activo de la cuenta.'
  if (message.includes('archivad')) return 'El cliente o el negocio ya no está disponible.'
  if (message.includes('no tienes permiso') || error?.code === '42501') return 'Solo el asesor, quien la registró o un administrador puede editar esta cotización.'
  if (error?.code === '23514') return 'Revisa los datos: la cotización necesita un contacto o una empresa, y la validez no puede ser anterior a la fecha.'
  return 'No se pudo guardar la cotización. Revisa los datos y la conexión.'
}

/** Búsqueda, filtros y orden de la lista; se resuelven en la base. */
export type QuoteQuery = {
  search?: string
  status?: QuoteStatus
  ownerId?: string
  /** Cotizaciones de un registro. */
  record?: { type: 'contact' | 'company' | 'deal'; id: string }
  sort?: 'issueDate' | 'expiresOn' | 'number' | 'total'
  desc?: boolean
}

const SORT_COLUMNS = { issueDate: 'issue_date', expiresOn: 'expires_on', number: 'number', total: 'total' } as const
const RECORD_COLUMNS = { contact: 'contact_id', company: 'company_id', deal: 'deal_id' } as const

/** Ids de una página y el total de cotizaciones que cumplen la consulta. */
export async function listQuoteIds(query: QuoteQuery, offset: number, limit: number) {
  let request = supabase.from('quotes').select('id', { count: 'exact' }).is('deleted_at', null)
  const search = query.search?.trim()
  // Por número o título. Dentro de «or» el valor va entre comillas, escapando comillas y barras.
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    const quoted = `"${like.replace(/["\\]/g, (c) => `\\${c}`)}"`
    request = request.or(`number.ilike.${quoted},title.ilike.${quoted}`)
  }
  if (query.status) request = request.eq('status', query.status)
  if (query.ownerId) request = request.eq('owner_id', query.ownerId)
  if (query.record) request = request.eq(RECORD_COLUMNS[query.record.type], query.record.id)
  const { data, error, count } = await request
    .order(SORT_COLUMNS[query.sort ?? 'issueDate'], { ascending: !(query.desc ?? true), nullsFirst: false }).order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)
  if (error) throw error
  return { ids: (data as { id: string }[]).map((row) => row.id), total: count ?? 0 }
}

/** Cotizaciones por id con sus líneas activas. */
export async function loadQuotesByIds(ids: string[]) {
  const quotes: Quote[] = []
  for (let start = 0; start < ids.length; start += 100) {
    const { data, error } = await supabase.from('quotes').select(QUOTE_COLUMNS).in('id', ids.slice(start, start + 100)).is('deleted_at', null)
    if (error) throw error
    quotes.push(...(data as unknown as QuoteRow[]).map(quoteFromRow))
  }
  return quotes
}

/** Abiertas (borrador o enviada): cuántas y por cuánto, para el inicio. */
export async function openQuotesSummary(ownerId?: string) {
  let request = supabase.from('quotes').select('total').is('deleted_at', null).in('status', ['draft', 'sent'])
  if (ownerId) request = request.eq('owner_id', ownerId)
  const { data, error } = await request
  if (error) throw error
  const rows = data as { total: number | string }[]
  return { count: rows.length, total: rows.reduce((sum, row) => sum + Number(row.total), 0) }
}

export type QuoteInput = Pick<Quote, 'title' | 'issueDate' | 'expiresOn' | 'ownerId' | 'contactId' | 'companyId' | 'dealId' | 'terms' | 'notes' | 'items'>

/** Guarda el borrador y reemplaza sus líneas en una sola transacción (función save_quote). */
export async function saveQuote(id: string | null, input: QuoteInput) {
  const { data, error } = await supabase.rpc('save_quote', {
    p_id: id,
    p_quote: {
      title: input.title.trim(), issue_date: input.issueDate, expires_on: input.expiresOn || null, owner_id: input.ownerId,
      contact_id: input.contactId || null, company_id: input.companyId || null, deal_id: input.dealId || null,
      terms: input.terms?.trim() || null, notes: input.notes?.trim() || null,
    },
    p_items: input.items.map((item) => ({
      product_id: item.productId || null, name: item.name.trim(), description: item.description?.trim() || null, unit: item.unit?.trim() || null,
      quantity: item.quantity, unit_price: item.unitPrice, discount_pct: item.discountPct, tax_rate: item.taxRate,
    })),
  })
  if (error) throw error
  return data as string
}

/** Cambia el estado (la base valida la transición y guarda las fechas de envío y respuesta). */
export async function setQuoteStatus(id: string, status: QuoteStatus) {
  const { data, error } = await supabase.from('quotes').update({ status }).eq('id', id).select('id').single()
  if (error || !data) throw error ?? new Error('No se pudo cambiar el estado')
}

/** Asesor, negocio, validez, términos y notas: cambian en cualquier estado. */
export async function updateQuoteDetails(id: string, patch: Partial<Pick<Quote, 'ownerId' | 'dealId' | 'expiresOn' | 'terms' | 'notes'>>) {
  const row: Record<string, unknown> = {}
  if (patch.ownerId !== undefined) row.owner_id = patch.ownerId
  if (patch.dealId !== undefined) row.deal_id = patch.dealId || null
  if (patch.expiresOn !== undefined) row.expires_on = patch.expiresOn || null
  if (patch.terms !== undefined) row.terms = patch.terms.trim() || null
  if (patch.notes !== undefined) row.notes = patch.notes.trim() || null
  const { data, error } = await supabase.from('quotes').update(row).eq('id', id).select('id').single()
  if (error || !data) throw error ?? new Error('No se pudo actualizar la cotización')
}

/** Eliminar (borrado lógico); una aceptada no se elimina. */
export async function archiveQuote(id: string, userId: string) {
  const { error, count } = await supabase.from('quotes')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId }, { count: 'exact' }).eq('id', id).is('deleted_at', null)
  if (error) throw error
  if (!count) throw Object.assign(new Error('No se pudo eliminar la cotización'), { code: '42501' })
}

/** Factura en borrador con las mismas líneas y cliente; devuelve su id. Sin número, el siguiente de la cuenta. */
export async function convertQuoteToInvoice(id: string, number?: string) {
  const { data, error } = await supabase.rpc('convert_quote_to_invoice', { p_quote_id: id, p_number: number?.trim() || null })
  if (error) throw error
  return data as string
}

export type QuoteSend = { id: string; recipient: string; status: 'queued' | 'sent' | 'failed'; createdAt: string; createdBy: string }

/** Envíos por correo de una cotización, del más reciente al más antiguo. */
export async function loadQuoteSends(quoteId: string) {
  const { data, error } = await supabase.from('quote_sends').select('id,recipient,status,created_at,created_by')
    .eq('quote_id', quoteId).order('created_at', { ascending: false }).limit(20)
  if (error) throw error
  return (data as { id: string; recipient: string; status: QuoteSend['status']; created_at: string; created_by: string }[])
    .map((row): QuoteSend => ({ id: row.id, recipient: row.recipient, status: row.status, createdAt: row.created_at, createdBy: row.created_by }))
}

/** Llama a la función quote-document con la sesión del usuario. */
async function quoteDocumentRequest(quoteId: string, action: 'pdf' | 'send') {
  const { data: { session } } = await supabase.auth.getSession()
  const response = await fetch(`${__SUPABASE_URL__}/functions/v1/quote-document`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: __SUPABASE_PUBLISHABLE_KEY__, Authorization: `Bearer ${session?.access_token ?? ''}` },
    body: JSON.stringify({ quote_id: quoteId, action }),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string }
    throw new Error(body.error || 'No se pudo completar la solicitud')
  }
  return response
}

/** Descarga el PDF de la cotización, generado en el servidor. */
export async function downloadQuotePdf(quoteId: string, number: string) {
  const blob = await (await quoteDocumentRequest(quoteId, 'pdf')).blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `Cotización ${number}.pdf`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Envía la cotización en PDF al correo del contacto; un borrador queda como enviada. */
export async function sendQuoteEmail(quoteId: string) {
  return (await (await quoteDocumentRequest(quoteId, 'send')).json()) as { id: string; recipient: string }
}

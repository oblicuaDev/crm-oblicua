// PDF de una factura y su envío por correo al contacto de facturación.
//   POST { invoice_id, action: 'pdf' }  → el PDF (application/pdf)
//   POST { invoice_id, action: 'send' } → lo envía adjunto y lo registra en invoice_sends
// Todo se lee con la sesión de quien llama: la RLS decide qué puede ver y enviar.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.49.4'
import { sendTemplatedEmail } from '../_shared/mailer.ts'
import { cop, renderInvoicePdf, type InvoicePdfData } from '../_shared/invoicePdf.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Expose-Headers': 'content-disposition',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const FIELD_LABELS: Record<string, string> = {
  client_document: 'Cédula Cliente', client_contact_info: 'Correo y teléfono del cliente', seller_name: 'Vendedor',
  point_of_sale: 'Punto de Venta', owner: 'Asesor', deal: 'Negocio',
}
const COMPANY_COLUMNS = ['company_name', 'address_line1', 'address_line2', 'city', 'state', 'postal_code', 'country'] as const

type Row = Record<string, unknown>
const str = (value: unknown) => (typeof value === 'string' ? value : '')

function longDay(day: unknown) {
  if (typeof day !== 'string' || !day) return ''
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, date)).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

async function one(query: PromiseLike<{ data: Row | null }>) {
  return (await query).data ?? null
}

// Documento de identidad del contacto (igual que contactDocument en src/lib/invoiceSettings.ts):
// «numero_de_cedula» es el campo viejo de HubSpot, de respaldo mientras exista.
const CONTACT_DOCUMENT_KEYS = ['documento_de_identidad', 'numero_de_cedula']

async function contactDocument(supabase: SupabaseClient, contactId: string) {
  const { data: fields } = await supabase.from('custom_fields').select('id, field_key')
    .eq('object_type', 'contact').in('field_key', CONTACT_DOCUMENT_KEYS).is('deleted_at', null)
  if (!fields?.length) return ''
  const { data: values } = await supabase.from('contact_custom_values').select('field_id, value')
    .eq('contact_id', contactId).in('field_id', fields.map((field) => field.id)).is('deleted_at', null)
  const byKey = new Map((fields as Row[]).map((field) => [str(field.id), str(field.field_key)]))
  const found = ((values ?? []) as Row[]).map((row) => ({ key: byKey.get(str(row.field_id)) ?? '', value: str(row.value).trim() })).filter((row) => row.value)
  return CONTACT_DOCUMENT_KEYS.map((key) => found.find((row) => row.key === key)?.value).find(Boolean) ?? ''
}

/** Datos ya resueltos del documento, como los arma la app (InvoiceDocumentPage). */
async function documentData(supabase: SupabaseClient, invoice: Row) {
  const [presets, location, organization, contact, company, deal, members, methods, contactDoc] = await Promise.all([
    supabase.from('invoice_presets').select('*').is('deleted_at', null).then((r) => (r.data ?? []) as Row[]),
    invoice.location_id ? one(supabase.from('locations').select('*').eq('id', invoice.location_id).maybeSingle()) : null,
    one(supabase.from('organizations').select('name, nit, logo_path').eq('id', invoice.organization_id).maybeSingle()),
    invoice.contact_id ? one(supabase.from('contacts').select('first_name, last_name, email').eq('id', invoice.contact_id).maybeSingle()) : null,
    invoice.company_id ? one(supabase.from('companies').select('name').eq('id', invoice.company_id).maybeSingle()) : null,
    invoice.deal_id ? one(supabase.from('deals').select('name').eq('id', invoice.deal_id).maybeSingle()) : null,
    supabase.rpc('organization_members').then((r) => (r.data ?? []) as Row[]),
    supabase.from('payment_methods').select('id, name').then((r) => (r.data ?? []) as Row[]),
    invoice.contact_id && !str(invoice.client_document).trim() ? contactDocument(supabase, str(invoice.contact_id)) : '',
  ])
  // Cédula del cliente: la de la factura o, si no tiene, la del contacto asociado.
  const clientDocument = str(invoice.client_document).trim() || contactDoc
  // El ajuste de la factura si sigue activo; si no, el predeterminado; sin ninguno, los de fábrica.
  const preset: Row = presets.find((p) => p.id === invoice.preset_id) ?? presets.find((p) => p.is_default) ?? {
    document_title: null, document_fields: [], allow_field_changes: false, company_name: organization?.name ?? null,
    country: 'Colombia', tax_ids: [], show_tax_notice: true,
  }
  // La sede, si tiene datos de empresa, reemplaza los del ajuste.
  const place = location && COMPANY_COLUMNS.some((key) => str(location[key])) ? location : preset
  const owner = members.find((m) => m.id === invoice.owner_id)
  const values: Record<string, string> = {
    client_document: clientDocument, client_contact_info: str(invoice.client_contact_info),
    seller_name: str(invoice.seller_name), point_of_sale: str(invoice.point_of_sale),
    owner: owner ? `${str(owner.first_name)} ${str(owner.last_name)}`.trim() : '', deal: str(deal?.name),
  }
  const fields = (preset.allow_field_changes && Array.isArray(invoice.document_fields) ? invoice.document_fields : preset.document_fields) as string[]
  const method = methods.find((m) => m.id === invoice.payment_method_id)
  const contactName = contact ? `${str(contact.first_name)} ${str(contact.last_name)}`.trim() : ''
  const items = ((invoice.invoice_items as Row[]) ?? []).filter((item) => !item.deleted_at).sort((a, b) => Number(a.position) - Number(b.position))

  let logo: InvoicePdfData['logo']
  if (organization?.logo_path) {
    const { data } = await supabase.storage.from('organization-logos').download(str(organization.logo_path))
    if (data) logo = { bytes: new Uint8Array(await data.arrayBuffer()), type: /\.png$/i.test(str(organization.logo_path)) ? 'png' : 'jpg' }
  }

  const pdf: InvoicePdfData = {
    title: str(preset.document_title).trim() || 'Factura',
    logo,
    company: {
      name: str(place.company_name) || str(preset.company_name),
      lines: [
        str(place.address_line1), str(place.address_line2),
        [str(place.city), str(place.state), str(place.postal_code)].filter(Boolean).join(', '),
        str(place.country),
        ...((preset.tax_ids as { type?: string; number?: string }[]) ?? []).map((tax) => `${tax.type ? `${tax.type} ` : ''}${tax.number ?? ''}`),
      ].filter(Boolean),
    },
    // Identificación del cliente siempre visible: nombre y cédula, luego empresa y correo.
    billTo: [contactName, clientDocument && `Cédula: ${clientDocument}`, str(company?.name), str(contact?.email)].filter(Boolean),
    meta: [
      { label: 'Número de factura', value: str(invoice.number) },
      { label: 'Fecha de la factura', value: longDay(invoice.issue_date) },
      { label: 'Fecha de vencimiento', value: longDay(invoice.due_date) },
      ...(method ? [{ label: 'Método de pago', value: str(method.name) }] : []),
      // La cédula ya va en «Facturar a»: no se repite entre los datos.
      ...fields.filter((key) => key !== 'client_document' || !clientDocument)
        .map((key) => ({ label: FIELD_LABELS[key] ?? key, value: values[key] ?? '' })),
    ],
    total: Number(invoice.total),
    subtotal: Number(invoice.subtotal), discountTotal: Number(invoice.discount_total), taxTotal: Number(invoice.tax_total),
    lines: items.map((item) => {
      const quantity = Number(item.quantity), unitPrice = Number(item.unit_price), discountPct = Number(item.discount_pct)
      return {
        name: str(item.name), description: str(item.description) || undefined, unit: str(item.unit) || undefined,
        quantity, unitPrice, discountPct, net: Number(item.net_amount),
      }
    }),
    notes: str(invoice.notes) || undefined,
    taxNotice: preset.show_tax_notice !== false,
  }
  return { pdf, contact, contactName, companyName: pdf.company.name || str(organization?.name) }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (request.method !== 'POST') return json(405, { error: 'Método no permitido' })

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: request.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  })
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return json(401, { error: 'Se requiere una sesión' })

  let body: { invoice_id?: string; action?: string }
  try { body = await request.json() } catch { return json(400, { error: 'Cuerpo JSON inválido' }) }
  if (!body.invoice_id || !/^[0-9a-f-]{36}$/i.test(body.invoice_id)) return json(400, { error: 'Falta la factura' })
  if (body.action !== 'pdf' && body.action !== 'send') return json(400, { error: 'Acción inválida' })

  const { data: invoice } = await supabase.from('invoices')
    .select('*, invoice_items(position, name, description, unit, quantity, unit_price, discount_pct, net_amount, deleted_at)')
    .eq('id', body.invoice_id).is('deleted_at', null).maybeSingle()
  if (!invoice) return json(404, { error: 'La factura no existe o no tienes acceso' })

  const { pdf, contact, contactName, companyName } = await documentData(supabase, invoice)
  const bytes = await renderInvoicePdf(pdf)
  const filename = `Factura ${str(invoice.number)}.pdf`.replace(/[^\w .-]/g, '_')

  if (body.action === 'pdf') {
    return new Response(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), { headers: { ...CORS, 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${filename}"` } })
  }

  // Envío: solo facturas creadas (no borradores ni anuladas), al correo del contacto de facturación.
  if (invoice.status !== 'issued' && invoice.status !== 'paid') return json(409, { error: 'Solo se envían facturas creadas (abiertas o pagadas)' })
  const recipient = str(contact?.email).trim().toLowerCase()
  if (!recipient) return json(422, { error: 'El contacto de facturación no tiene correo' })

  const subject = `${pdf.title} ${str(invoice.number)}${companyName ? ` de ${companyName}` : ''}`.slice(0, 200)
  const { data: log, error: logError } = await supabase.from('email_messages').insert({
    organization_id: invoice.organization_id, created_by: user.id, recipients: [recipient], subject,
  }).select('id').single()
  if (logError) {
    if (logError.code === 'P0429') return json(429, { error: 'Límite de envío de correos alcanzado. Intenta en una hora.' })
    return json(500, { error: 'No se pudo registrar el envío' })
  }
  const { data: send, error: sendError } = await supabase.from('invoice_sends').insert({
    organization_id: invoice.organization_id, invoice_id: invoice.id, recipient, email_message_id: log.id,
  }).select('id').single()
  if (sendError) {
    await supabase.from('email_messages').update({ status: 'failed', error: 'Sin permiso para enviar la factura' }).eq('id', log.id)
    return json(403, { error: 'Solo el asesor, quien la registró o un administrador puede enviar esta factura' })
  }

  try {
    await sendTemplatedEmail({
      to: [recipient],
      subject,
      replyTo: user.email,
      content: {
        title: `${pdf.title} ${str(invoice.number)}`,
        preheader: `Total ${cop(Number(invoice.total))}`,
        paragraphs: [
          contactName ? `Hola ${contactName},` : 'Hola,',
          `Adjuntamos ${pdf.title === 'Factura' ? 'la factura' : `«${pdf.title}»`} ${str(invoice.number)}${companyName ? ` de ${companyName}` : ''}.`,
          'Si tienes alguna pregunta, responde a este correo.',
        ],
        details: pdf.meta.filter((row) => row.value).slice(0, 4).concat({ label: 'Total', value: cop(Number(invoice.total)) }),
      },
      attachments: [{ filename, content: bytes, contentType: 'application/pdf' }],
    })
    await supabase.from('email_messages').update({ status: 'sent' }).eq('id', log.id)
    await supabase.from('invoice_sends').update({ status: 'sent' }).eq('id', send.id)
    return json(200, { id: send.id, recipient })
  } catch (cause) {
    const message = cause instanceof Error ? cause.message.slice(0, 500) : 'Error SMTP'
    await supabase.from('email_messages').update({ status: 'failed', error: message }).eq('id', log.id)
    await supabase.from('invoice_sends').update({ status: 'failed', error: message }).eq('id', send.id)
    return json(502, { id: send.id, error: 'No se pudo enviar el correo' })
  }
})

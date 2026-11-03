// PDF de una cotización y su envío por correo al contacto.
//   POST { quote_id, action: 'pdf' }  → el PDF (application/pdf)
//   POST { quote_id, action: 'send' } → lo envía adjunto, lo registra en quote_sends y,
//                                       si era un borrador, la marca como enviada
// Todo se lee con la sesión de quien llama: la RLS decide qué puede ver y enviar.
// El documento usa el mismo diseño que las facturas (_shared/invoicePdf.ts).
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

/** Datos del documento: la empresa con su marca, el cliente, la cotización y sus líneas. */
async function documentData(supabase: SupabaseClient, quote: Row) {
  const [organization, contact, company, deal, members] = await Promise.all([
    one(supabase.from('organizations').select('name, nit, logo_path, address, phone, contact_email, website').eq('id', quote.organization_id).maybeSingle()),
    quote.contact_id ? one(supabase.from('contacts').select('first_name, last_name, email').eq('id', quote.contact_id).maybeSingle()) : null,
    quote.company_id ? one(supabase.from('companies').select('name').eq('id', quote.company_id).maybeSingle()) : null,
    quote.deal_id ? one(supabase.from('deals').select('name').eq('id', quote.deal_id).maybeSingle()) : null,
    supabase.rpc('organization_members').then((r) => (r.data ?? []) as Row[]),
  ])
  const owner = members.find((m) => m.id === quote.owner_id)
  const ownerName = owner ? `${str(owner.first_name)} ${str(owner.last_name)}`.trim() : ''
  const contactName = contact ? `${str(contact.first_name)} ${str(contact.last_name)}`.trim() : ''
  const items = ((quote.quote_items as Row[]) ?? []).filter((item) => !item.deleted_at).sort((a, b) => Number(a.position) - Number(b.position))

  let logo: InvoicePdfData['logo']
  if (organization?.logo_path) {
    const { data } = await supabase.storage.from('organization-logos').download(str(organization.logo_path))
    if (data) logo = { bytes: new Uint8Array(await data.arrayBuffer()), type: /\.png$/i.test(str(organization.logo_path)) ? 'png' : 'jpg' }
  }

  const pdf: InvoicePdfData = {
    title: 'Cotización',
    logo,
    company: {
      name: str(organization?.name),
      lines: [
        organization?.nit ? `NIT ${str(organization.nit)}` : '', str(organization?.address), str(organization?.phone),
        str(organization?.contact_email), str(organization?.website),
      ].filter(Boolean),
    },
    billTo: [str(company?.name), contactName, str(contact?.email)].filter(Boolean),
    billToLabel: 'Cotizar a',
    meta: [
      { label: 'Cotización', value: str(quote.number) },
      { label: 'Asunto', value: str(quote.title) },
      { label: 'Fecha', value: longDay(quote.issue_date) },
      { label: 'Válida hasta', value: longDay(quote.expires_on) },
      { label: 'Asesor', value: ownerName },
      ...(deal ? [{ label: 'Negocio', value: str(deal.name) }] : []),
    ],
    total: Number(quote.total),
    subtotal: Number(quote.subtotal), discountTotal: Number(quote.discount_total), taxTotal: Number(quote.tax_total),
    lines: items.map((item) => ({
      name: str(item.name), description: str(item.description) || undefined, unit: str(item.unit) || undefined,
      quantity: Number(item.quantity), unitPrice: Number(item.unit_price), discountPct: Number(item.discount_pct), net: Number(item.net_amount),
    })),
    notes: str(quote.terms) || undefined,
    notesLabel: 'Términos y condiciones',
    taxNotice: true,
  }
  return { pdf, contact, contactName, companyName: str(organization?.name) }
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

  let body: { quote_id?: string; action?: string }
  try { body = await request.json() } catch { return json(400, { error: 'Cuerpo JSON inválido' }) }
  if (!body.quote_id || !/^[0-9a-f-]{36}$/i.test(body.quote_id)) return json(400, { error: 'Falta la cotización' })
  if (body.action !== 'pdf' && body.action !== 'send') return json(400, { error: 'Acción inválida' })

  const { data: quote } = await supabase.from('quotes')
    .select('*, quote_items(position, name, description, unit, quantity, unit_price, discount_pct, net_amount, deleted_at)')
    .eq('id', body.quote_id).is('deleted_at', null).maybeSingle()
  if (!quote) return json(404, { error: 'La cotización no existe o no tienes acceso' })

  const { pdf, contact, contactName, companyName } = await documentData(supabase, quote)
  const bytes = await renderInvoicePdf(pdf)
  const filename = `Cotización ${str(quote.number)}.pdf`.replace(/[^\p{L}\w .-]/gu, '_')

  if (body.action === 'pdf') {
    return new Response(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), {
      headers: { ...CORS, 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}` },
    })
  }

  if (!['draft', 'sent', 'accepted'].includes(str(quote.status))) {
    return json(409, { error: 'Una cotización rechazada o vencida vuelve a borrador antes de enviarla' })
  }
  if (!((quote.quote_items as Row[]) ?? []).some((item) => !item.deleted_at)) return json(422, { error: 'La cotización necesita al menos una línea' })
  const recipient = str(contact?.email).trim().toLowerCase()
  if (!recipient) return json(422, { error: 'El contacto de la cotización no tiene correo' })

  const subject = `Cotización ${str(quote.number)}${companyName ? ` de ${companyName}` : ''}: ${str(quote.title)}`.slice(0, 200)
  const { data: log, error: logError } = await supabase.from('email_messages').insert({
    organization_id: quote.organization_id, created_by: user.id, recipients: [recipient], subject,
  }).select('id').single()
  if (logError) {
    if (logError.code === 'P0429') return json(429, { error: 'Límite de envío de correos alcanzado. Intenta en una hora.' })
    return json(500, { error: 'No se pudo registrar el envío' })
  }
  const { data: send, error: sendError } = await supabase.from('quote_sends').insert({
    organization_id: quote.organization_id, quote_id: quote.id, recipient, email_message_id: log.id,
  }).select('id').single()
  if (sendError) {
    await supabase.from('email_messages').update({ status: 'failed', error: 'Sin permiso para enviar la cotización' }).eq('id', log.id)
    return json(403, { error: 'Solo el asesor, quien la registró o un administrador puede enviar esta cotización' })
  }

  try {
    await sendTemplatedEmail({
      to: [recipient],
      subject,
      replyTo: user.email,
      content: {
        title: `Cotización ${str(quote.number)}`,
        preheader: `${str(quote.title)} · Total ${cop(Number(quote.total))}`,
        paragraphs: [
          contactName ? `Hola ${contactName},` : 'Hola,',
          `Adjuntamos la cotización ${str(quote.number)}${companyName ? ` de ${companyName}` : ''}: ${str(quote.title)}.`,
          'Si tienes alguna pregunta o quieres aceptarla, responde a este correo.',
        ],
        details: [
          ...(quote.expires_on ? [{ label: 'Válida hasta', value: longDay(quote.expires_on) }] : []),
          { label: 'Total', value: cop(Number(quote.total)) },
        ],
      },
      attachments: [{ filename, content: bytes, contentType: 'application/pdf' }],
    })
    await supabase.from('email_messages').update({ status: 'sent' }).eq('id', log.id)
    await supabase.from('quote_sends').update({ status: 'sent' }).eq('id', send.id)
    // Un borrador enviado queda como «Enviada» (dispara quote.sent).
    if (quote.status === 'draft') await supabase.from('quotes').update({ status: 'sent' }).eq('id', quote.id)
    return json(200, { id: send.id, recipient })
  } catch (cause) {
    const message = cause instanceof Error ? cause.message.slice(0, 500) : 'Error SMTP'
    await supabase.from('email_messages').update({ status: 'failed', error: message }).eq('id', log.id)
    await supabase.from('quote_sends').update({ status: 'failed', error: message }).eq('id', send.id)
    return json(502, { id: send.id, error: 'No se pudo enviar el correo' })
  }
})

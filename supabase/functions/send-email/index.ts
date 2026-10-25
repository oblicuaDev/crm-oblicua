// Envía correos transaccionales con la plantilla base de Oblicua CRM por el
// SMTP configurado en los secretos de la función (SMTP_SERVER, SMTP_PORT,
// SMTP_USER, SMTP_PASSWORD y SMTP_FROM, el remitente verificado en el proveedor). Solo la llaman usuarios con sesión; cada envío
// queda registrado en email_messages, donde la base limita el volumen.
//
// Supabase bloquea la salida por los puertos 25 y 587: usar 465 (SSL) o 2525
// (STARTTLS, el que ofrece Brevo).
import nodemailer from 'npm:nodemailer@6.9.16'
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'
import { renderEmailHtml, renderEmailText, type EmailContent } from '../_shared/emailTemplate.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/
const MAX_RECIPIENTS = 20

type Payload = EmailContent & { to: string | string[]; subject: string; replyTo?: string }

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

/** Mensaje de error o null: mismas reglas para cualquier llamador. */
function invalid(payload: Payload, recipients: string[]): string | null {
  if (!recipients.length || recipients.length > MAX_RECIPIENTS) return `Entre 1 y ${MAX_RECIPIENTS} destinatarios`
  if (recipients.some((email) => !EMAIL.test(email))) return 'Destinatario inválido'
  if (payload.replyTo && !EMAIL.test(payload.replyTo)) return 'Correo de respuesta inválido'
  if (typeof payload.subject !== 'string' || !payload.subject.trim() || payload.subject.length > 200) return 'Asunto de 1 a 200 caracteres'
  if (typeof payload.title !== 'string' || !payload.title.trim() || payload.title.length > 200) return 'Título de 1 a 200 caracteres'
  const paragraphs = payload.paragraphs ?? []
  if (!Array.isArray(paragraphs) || paragraphs.length > 50 || paragraphs.some((p) => typeof p !== 'string' || p.length > 5000)) return 'Párrafos inválidos'
  const details = payload.details ?? []
  if (!Array.isArray(details) || details.length > 30 || details.some((d) => typeof d?.label !== 'string' || typeof d?.value !== 'string' || d.label.length > 100 || d.value.length > 1000)) return 'Detalles inválidos'
  if (payload.action && (typeof payload.action.label !== 'string' || !/^https:\/\/\S+$/i.test(payload.action.url ?? '') || payload.action.label.length > 60)) return 'El botón necesita un texto y un enlace https'
  if ((payload.preheader?.length ?? 0) > 200 || (payload.footer?.length ?? 0) > 500) return 'Texto demasiado largo'
  return null
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (request.method !== 'POST') return json(405, { error: 'Método no permitido' })

  // Cliente con la sesión de quien llama: la RLS aplica a todo lo que registra.
  const authorization = request.headers.get('Authorization') ?? ''
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  })
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return json(401, { error: 'Se requiere una sesión' })

  let payload: Payload
  try { payload = await request.json() } catch { return json(400, { error: 'Cuerpo JSON inválido' }) }
  const recipients = [...new Set((Array.isArray(payload.to) ? payload.to : [payload.to]).map((email) => String(email ?? '').trim().toLowerCase()).filter(Boolean))]
  const problem = invalid(payload, recipients)
  if (problem) return json(400, { error: problem })

  const { data: profile } = await supabase.from('profiles').select('organization_id').eq('id', user.id).maybeSingle()
  if (!profile) return json(403, { error: 'Tu usuario no pertenece a una empresa activa' })

  // Registro previo: la base rechaza si el usuario superó el límite por hora.
  const { data: log, error: logError } = await supabase.from('email_messages').insert({
    organization_id: profile.organization_id, created_by: user.id, recipients, subject: payload.subject.trim(),
  }).select('id').single()
  if (logError) {
    if (logError.code === 'P0429') return json(429, { error: 'Límite de envío de correos alcanzado. Intenta en una hora.' })
    return json(500, { error: 'No se pudo registrar el envío' })
  }

  const port = Number(Deno.env.get('SMTP_PORT') ?? '465')
  const user_ = Deno.env.get('SMTP_USER') ?? ''
  try {
    const transporter = nodemailer.createTransport({
      host: Deno.env.get('SMTP_SERVER'),
      port,
      secure: port === 465,
      // En los demás puertos se exige STARTTLS: la contraseña nunca viaja sin cifrar.
      requireTLS: port !== 465,
      auth: { user: user_, pass: Deno.env.get('SMTP_PASSWORD') },
    })
    const content: EmailContent = {
      title: payload.title.trim(), preheader: payload.preheader, paragraphs: payload.paragraphs,
      details: payload.details, action: payload.action, footer: payload.footer,
    }
    const info = await transporter.sendMail({
      // El usuario SMTP de Brevo no es un buzón real: el remitente es SMTP_FROM.
      from: `"Oblicua CRM" <${Deno.env.get('SMTP_FROM') || user_}>`,
      to: recipients,
      replyTo: payload.replyTo,
      subject: payload.subject.trim(),
      html: renderEmailHtml(content),
      text: renderEmailText(content),
    })
    await supabase.from('email_messages').update({ status: 'sent' }).eq('id', log.id)
    return json(200, { id: log.id, messageId: info.messageId })
  } catch (cause) {
    // Solo el motivo técnico, nunca credenciales.
    const message = cause instanceof Error ? cause.message.slice(0, 500) : 'Error SMTP'
    await supabase.from('email_messages').update({ status: 'failed', error: message }).eq('id', log.id)
    return json(502, { id: log.id, error: 'No se pudo enviar el correo' })
  }
})

// Envío SMTP con la plantilla base de Oblicua CRM. Lo usan send-email (correos
// que pide un usuario) y task-notifications (avisos automáticos de tareas).
//
// Secretos: SMTP_SERVER, SMTP_PORT, SMTP_USER, SMTP_PASSWORD y SMTP_FROM (el
// remitente verificado en el proveedor). Supabase bloquea la salida por los
// puertos 25 y 587: usar 465 (SSL) o 2525 (STARTTLS, el que ofrece Brevo).
import nodemailer from 'npm:nodemailer@6.9.16'
import { renderEmailHtml, renderEmailText, type EmailContent } from './emailTemplate.ts'

export type OutgoingEmail = {
  to: string[]
  subject: string
  content: EmailContent
  replyTo?: string
  /** Archivos adjuntos (p. ej. el PDF de una factura). */
  attachments?: { filename: string; content: Uint8Array; contentType: string }[]
}

/** Envía un correo con la plantilla base; devuelve el id del mensaje del servidor SMTP. */
export async function sendTemplatedEmail({ to, subject, content, replyTo, attachments }: OutgoingEmail): Promise<string> {
  const port = Number(Deno.env.get('SMTP_PORT') ?? '465')
  const user = Deno.env.get('SMTP_USER') ?? ''
  const transporter = nodemailer.createTransport({
    host: Deno.env.get('SMTP_SERVER'),
    port,
    secure: port === 465,
    // En los demás puertos se exige STARTTLS: la contraseña nunca viaja sin cifrar.
    requireTLS: port !== 465,
    auth: { user, pass: Deno.env.get('SMTP_PASSWORD') },
  })
  const info = await transporter.sendMail({
    // El usuario SMTP de Brevo no es un buzón real: el remitente es SMTP_FROM.
    from: `"Oblicua CRM" <${Deno.env.get('SMTP_FROM') || user}>`,
    to,
    replyTo,
    subject,
    html: renderEmailHtml(content),
    text: renderEmailText(content),
    attachments,
  })
  return info.messageId
}

import { supabase } from './supabase'
import type { EmailContent } from '../../supabase/functions/_shared/emailTemplate'

export type SendEmailInput = EmailContent & {
  /** Uno o varios destinatarios (máximo 20). */
  to: string | string[]
  subject: string
  /** Correo al que llegan las respuestas (p. ej. el del usuario que envía). */
  replyTo?: string
}

/**
 * Envía un correo transaccional con la plantilla base de Oblicua CRM.
 * Usable desde cualquier parte de la aplicación; el envío lo hace la Edge
 * Function `send-email` (las credenciales SMTP nunca llegan al navegador).
 *
 * @example
 * await sendEmail({
 *   to: 'cliente@empresa.com',
 *   subject: 'Tu propuesta está lista',
 *   title: 'Tu propuesta está lista',
 *   paragraphs: ['Hola Ana,', 'Adjuntamos los detalles de la propuesta.'],
 *   details: [{ label: 'Negocio', value: 'Portal web' }],
 *   action: { label: 'Ver propuesta', url: 'https://crm.oblicua.co/deals/…' },
 * })
 */
export async function sendEmail(input: SendEmailInput): Promise<{ id: string }> {
  const { data, error } = await supabase.functions.invoke<{ id: string; error?: string }>('send-email', { body: input })
  if (error) {
    // El cuerpo de la respuesta trae el motivo en español (límite, destinatario inválido…).
    let message = 'No se pudo enviar el correo'
    try { message = ((await (error as { context?: Response }).context?.json()) as { error?: string })?.error ?? message } catch { /* sin cuerpo */ }
    throw new Error(message)
  }
  return { id: data!.id }
}

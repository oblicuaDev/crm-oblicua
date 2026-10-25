/**
 * Plantilla base de todos los correos transaccionales de Oblicua CRM. El
 * diseño (encabezado, tarjeta, botón y pie) es siempre el mismo; solo cambia
 * el contenido. Todo el texto se escapa: el contenido nunca llega como HTML.
 *
 * Hecha con tablas y estilos en línea para que se vea igual en Gmail, Outlook
 * y Apple Mail. Colores de la paleta de src/index.css.
 */

export type EmailContent = {
  /** Título grande del mensaje. */
  title: string
  /** Texto corto que los clientes de correo muestran junto al asunto. */
  preheader?: string
  /** Párrafos del cuerpo, en texto plano. */
  paragraphs?: string[]
  /** Pares etiqueta / valor (p. ej. «Negocio: Portal web»). */
  details?: { label: string; value: string }[]
  /** Botón principal; solo enlaces https. */
  action?: { label: string; url: string }
  /** Texto del pie (por defecto, el de Oblicua CRM). */
  footer?: string
}

const COLORS = {
  chrome: '#111114',
  canvas: '#f7f8fa',
  border: '#dee1e7',
  text: '#111114',
  muted: '#585858',
  brand: '#4824e4',
  button: '#12b76a',
}
const FONT = "Montserrat, 'Helvetica Neue', Arial, sans-serif"

export function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** Saltos de línea del texto como <br>, ya escapado. */
const lines = (value: string) => escapeHtml(value).replace(/\r?\n/g, '<br>')

export function renderEmailHtml(content: EmailContent): string {
  const paragraphs = (content.paragraphs ?? []).map((text) =>
    `<p style="margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:24px;color:${COLORS.text};">${lines(text)}</p>`).join('')
  const details = content.details?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;border:1px solid ${COLORS.border};border-radius:8px;">
        ${content.details.map((item, index) => `<tr>
          <td style="padding:10px 16px;${index ? `border-top:1px solid ${COLORS.border};` : ''}font-family:${FONT};font-size:13px;color:${COLORS.muted};width:40%;">${escapeHtml(item.label)}</td>
          <td style="padding:10px 16px;${index ? `border-top:1px solid ${COLORS.border};` : ''}font-family:${FONT};font-size:14px;color:${COLORS.text};font-weight:600;">${lines(item.value)}</td>
        </tr>`).join('')}
      </table>`
    : ''
  const action = content.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 8px;"><tr>
        <td style="border-radius:999px;background:${COLORS.button};">
          <a href="${escapeHtml(content.action.url)}" target="_blank" rel="noopener"
            style="display:inline-block;padding:12px 28px;font-family:${FONT};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:999px;">${escapeHtml(content.action.label)}</a>
        </td></tr></table>`
    : ''
  const footer = content.footer ?? 'Recibes este correo porque tienes una cuenta en Oblicua CRM o un usuario de Oblicua CRM te lo envió.'

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(content.title)}</title>
</head>
<body style="margin:0;padding:0;background:${COLORS.canvas};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(content.preheader ?? '')}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLORS.canvas};">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
      <tr><td style="background:${COLORS.chrome};border-radius:12px 12px 0 0;padding:22px 32px;">
        <span style="font-family:${FONT};font-size:20px;font-weight:700;letter-spacing:-0.3px;color:#ffffff;">oblicua</span>
        <span style="font-family:${FONT};font-size:12px;font-weight:500;color:#9ca3af;padding-left:6px;">CRM</span>
      </td></tr>
      <tr><td style="height:4px;background:${COLORS.brand};font-size:0;line-height:0;">&nbsp;</td></tr>
      <tr><td style="background:#ffffff;border:1px solid ${COLORS.border};border-top:0;border-radius:0 0 12px 12px;padding:32px;">
        <h1 style="margin:0 0 20px;font-family:${FONT};font-size:22px;line-height:30px;font-weight:700;color:${COLORS.text};">${escapeHtml(content.title)}</h1>
        ${paragraphs}${details}${action}
      </td></tr>
      <tr><td style="padding:20px 32px;text-align:center;font-family:${FONT};font-size:12px;line-height:18px;color:${COLORS.muted};">
        ${escapeHtml(footer)}<br>© Oblicua · oblicua.co
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`
}

/** Versión en texto plano (la envían juntas: mejora la entrega y la accesibilidad). */
export function renderEmailText(content: EmailContent): string {
  return [
    content.title,
    '',
    ...(content.paragraphs ?? []).flatMap((text) => [text, '']),
    ...(content.details ?? []).map((item) => `${item.label}: ${item.value}`),
    ...(content.action ? ['', `${content.action.label}: ${content.action.url}`] : []),
    '',
    '—',
    content.footer ?? 'Oblicua CRM · oblicua.co',
  ].join('\n')
}

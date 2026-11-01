import type { ActivityType } from '../types'

/** Etiqueta, ícono y tono de cada tipo de actividad de la cronología. */
export const activityMeta: Record<
  ActivityType,
  { label: string; icon: string; tone: 'neutral' | 'info' | 'success' | 'warning' }
> = {
  note: { label: 'Nota', icon: '📝', tone: 'warning' },
  call: { label: 'Llamada', icon: '📞', tone: 'info' },
  meeting: { label: 'Reunión', icon: '📅', tone: 'success' },
  email: { label: 'Correo', icon: '✉️', tone: 'neutral' },
  whatsapp: { label: 'WhatsApp', icon: '💬', tone: 'success' },
  association: { label: 'Asociación', icon: '🔗', tone: 'neutral' },
  attachment: { label: 'Adjunto', icon: '📎', tone: 'neutral' },
}

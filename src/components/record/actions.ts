/**
 * Acciones rápidas de un registro, en orden: primero las que ya funcionan
 * (nota, llamada, reunión, WhatsApp y tarea). Las mismas en la ficha, la vista previa y las
 * tarjetas del tablero.
 */
export const RECORD_ACTIONS = [
  { key: 'note', icon: '✎', label: 'Nota', title: 'Crear nota' },
  { key: 'call', icon: '📞', label: 'Llamada', title: 'Registrar llamada' },
  { key: 'meeting', icon: '📅', label: 'Reunión', title: 'Registrar reunión' },
  { key: 'whatsapp', icon: '💬', label: 'WhatsApp', title: 'Registrar mensaje de WhatsApp' },
  { key: 'task', icon: '☑', label: 'Tarea', title: 'Asignar tarea' },
  { key: 'log-email', icon: '✉', label: 'Correo', title: 'Registrar correo' },
  { key: 'send-email', icon: '➤', label: 'Enviar', title: 'Enviar correo' },
] as const

export const ENABLED_ACTIONS = new Set<string>(['note', 'call', 'meeting', 'whatsapp', 'task'])

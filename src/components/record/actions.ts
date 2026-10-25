/**
 * Acciones rápidas de un registro, en orden. Las mismas en la ficha, la vista
 * previa y las tarjetas del tablero. Por ahora están activas la nota, la llamada y la reunión.
 */
export const RECORD_ACTIONS = [
  { key: 'note', icon: '✎', label: 'Nota', title: 'Crear nota' },
  { key: 'task', icon: '☑', label: 'Tarea', title: 'Asignar tarea' },
  { key: 'whatsapp', icon: '💬', label: 'WhatsApp', title: 'Registrar mensaje de WhatsApp' },
  { key: 'log-email', icon: '✉', label: 'Correo', title: 'Registrar correo' },
  { key: 'send-email', icon: '➤', label: 'Enviar', title: 'Enviar correo' },
  { key: 'call', icon: '📞', label: 'Llamada', title: 'Registrar llamada' },
  { key: 'meeting', icon: '📅', label: 'Reunión', title: 'Registrar reunión' },
] as const

export const ENABLED_ACTIONS = new Set<string>(['note', 'call', 'meeting'])

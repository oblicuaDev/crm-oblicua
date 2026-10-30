import { CalendarIcon, ChatIcon, MailIcon, NoteIcon, PhoneIcon, SendIcon, TaskIcon } from '../icons'

/**
 * Acciones rápidas de un registro, en orden: primero las que ya funcionan
 * (nota, llamada, reunión, WhatsApp y tarea). Las mismas en la ficha, la vista previa y las
 * tarjetas del tablero.
 */
export const RECORD_ACTIONS = [
  { key: 'note', icon: NoteIcon, label: 'Nota', title: 'Crear nota' },
  { key: 'call', icon: PhoneIcon, label: 'Llamada', title: 'Registrar llamada' },
  { key: 'meeting', icon: CalendarIcon, label: 'Reunión', title: 'Registrar reunión' },
  { key: 'whatsapp', icon: ChatIcon, label: 'WhatsApp', title: 'Registrar mensaje de WhatsApp' },
  { key: 'task', icon: TaskIcon, label: 'Tarea', title: 'Asignar tarea' },
  { key: 'log-email', icon: MailIcon, label: 'Correo', title: 'Registrar correo' },
  { key: 'send-email', icon: SendIcon, label: 'Enviar', title: 'Enviar correo' },
] as const

export const ENABLED_ACTIONS = new Set<string>(['note', 'call', 'meeting', 'whatsapp', 'task'])

/** Solo se muestran las que ya funcionan; las demás aparecen cuando se habiliten. */
export const AVAILABLE_ACTIONS = RECORD_ACTIONS.filter((action) => ENABLED_ACTIONS.has(action.key))

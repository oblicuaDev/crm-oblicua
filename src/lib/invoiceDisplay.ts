import type { Invoice } from '../types'

/** Emitida con vencimiento anterior a hoy: pendiente de pago y vencida. */
export function isOverdue(invoice: Pick<Invoice, 'status' | 'dueDate'>) {
  return invoice.status === 'issued' && Boolean(invoice.dueDate) && invoice.dueDate! < new Date().toLocaleDateString('en-CA')
}

/** Fecha AAAA-MM-DD sin desfase de zona horaria. */
export function formatDay(day: string | undefined) {
  if (!day) return '—'
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' })
}

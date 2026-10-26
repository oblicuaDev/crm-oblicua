import type { Task } from '../types'

/** Formato de fechas y porcentajes de las tareas (lista, ficha, inicio). */

const percent = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 })

export const formatProgress = (value: number) => `${percent.format(value)} %`

/** Fecha y hora local en el formato de <input type="datetime-local"> (vacío si no hay fecha). */
export function toLocalInput(iso?: string) {
  if (!iso) return ''
  const date = new Date(iso)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

/** Vencida si sigue por hacer y la fecha ya pasó; «hoy» si vence en el día local. */
export function dueState(task: Pick<Task, 'dueAt' | 'status'>): 'overdue' | 'today' | 'later' | 'none' {
  if (!task.dueAt) return 'none'
  const due = new Date(task.dueAt)
  if (task.status === 'todo' && due.getTime() < Date.now()) return 'overdue'
  return due.toDateString() === new Date().toDateString() ? 'today' : 'later'
}

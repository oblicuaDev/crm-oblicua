import { useState } from 'react'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { taskErrorMessage } from '../../lib/taskRepository'
import type { Task } from '../../types'
import { dueState, formatProgress } from '../../lib/taskDisplay'
import { Avatar, Tooltip } from '../ui'
import { formatDateTime } from '../../lib/format'

export function ProgressBar({ value, className = '' }: { value: number; className?: string }) {
  return <div className={`flex items-center gap-2 ${className}`}>
    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label="Progreso de la tarea"
      className="h-1.5 flex-1 min-w-12 rounded-full bg-canvas border border-border-light overflow-hidden">
      <div className={`h-full rounded-full transition-[width] duration-300 ${value >= 100 ? 'bg-success-500' : 'bg-link-500'}`} style={{ width: `${value}%` }} />
    </div>
    <span className="text-xs tabular-nums text-navy-500 w-14 text-right">{formatProgress(value)}</span>
  </div>
}

export function DueLabel({ task }: { task: Pick<Task, 'dueAt' | 'status'> }) {
  const state = dueState(task)
  if (state === 'none') return <span className="text-navy-500">Sin fecha</span>
  return <span className={state === 'overdue' ? 'text-danger-500 font-medium' : state === 'today' ? 'text-tan-700 font-medium' : 'text-navy-700'}>
    {formatDateTime(task.dueAt!)}{state === 'overdue' ? ' · vencida' : state === 'today' ? ' · hoy' : ''}
  </span>
}

/** Iniciales de los responsables; las de quien ya completó su parte llevan ✓. */
export function AssigneeStack({ task, max = 4 }: { task: Task; max?: number }) {
  const { userById } = useCrm()
  if (!task.assignees.length) return <span className="text-navy-500">Sin responsables</span>
  const shown = task.assignees.slice(0, max)
  return <div className="flex items-center -space-x-1.5">
    {shown.map((assignee) => {
      const user = userById(assignee.userId)
      return <Tooltip key={assignee.userId} label={`${user?.name ?? 'Usuario no disponible'} · ${assignee.isCompleted ? 'completó su parte' : 'pendiente'}`}>
        <span className={`relative rounded-full ring-2 ${assignee.isCompleted ? 'ring-success-500' : 'ring-card'}`}>
          <Avatar initials={user?.initials ?? '??'} size="md" />
          {assignee.isCompleted && <span aria-hidden="true" className="absolute -right-0.5 -bottom-0.5 w-3 h-3 rounded-full bg-success-500 text-white text-[8px] leading-3 text-center">✓</span>}
        </span>
      </Tooltip>
    })}
    {task.assignees.length > max && <span className="pl-2.5 text-xs text-navy-500">+{task.assignees.length - max}</span>}
  </div>
}

/**
 * Acción rápida de la tarea para el usuario en sesión: marca o desmarca solo
 * su parte. Sin responsables, termina o reabre la tarea; si el usuario no es
 * responsable, no puede cambiarla.
 */
export function MyPartToggle({ task, withLabel = false }: { task: Task; withLabel?: boolean }) {
  const { currentUser, setMyTaskPart, updateTaskFields } = useCrm()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const mine = task.assignees.find((assignee) => assignee.userId === currentUser.id)
  const unassigned = task.assignees.length === 0
  const checked = mine ? mine.isCompleted : task.status === 'done'
  const disabled = busy || (!mine && !unassigned)
  const label = mine
    ? (mine.isCompleted ? 'Desmarcar mi parte' : 'Marcar mi parte como completada')
    : unassigned ? (task.status === 'done' ? 'Reabrir la tarea' : 'Marcar la tarea como terminada') : 'Solo los responsables marcan su parte'

  async function toggle() {
    setBusy(true)
    try {
      if (mine) await setMyTaskPart(task.id, !mine.isCompleted)
      else await updateTaskFields(task.id, { status: task.status === 'done' ? 'todo' : 'done' })
    } catch (cause) {
      toast.error('No se pudo actualizar la tarea', { description: taskErrorMessage(cause) })
    } finally { setBusy(false) }
  }

  const box = <input type="checkbox" checked={checked} disabled={disabled} onChange={() => { void toggle() }} aria-label={label}
    className="w-4 h-4 rounded border-border accent-success-500 disabled:cursor-not-allowed" />
  if (!withLabel) return <Tooltip label={label}>{box}</Tooltip>
  return <label className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${checked ? 'border-success-500/40 bg-success-50 text-success-600' : 'border-border-light text-navy-700'} ${disabled ? 'opacity-70' : 'cursor-pointer hover:border-border'}`}>
    {box}
    <span className="font-medium">{mine ? (mine.isCompleted ? 'Completaste tu parte' : 'Marcar mi parte como completada') : unassigned ? (task.status === 'done' ? 'Tarea terminada' : 'Marcar como terminada') : 'No eres responsable de esta tarea'}</span>
  </label>
}

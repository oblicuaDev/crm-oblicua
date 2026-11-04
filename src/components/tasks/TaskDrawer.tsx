import { useState } from 'react'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { taskErrorMessage } from '../../lib/taskRepository'
import { useTask } from '../../hooks/useTasks'
import { TASK_STATUS_LABELS } from '../../types'
import RecordAssociations from '../record/RecordAssociations'
import { Avatar, Badge, Button, ConfirmDialog, Drawer, FormattedText } from '../ui'
import { formatDateTime } from '../../lib/format'
import TaskFormDrawer from './TaskFormDrawer'
import { DueLabel, MyPartToggle, ProgressBar } from './TaskParts'

/**
 * Ficha completa de una tarea en un panel lateral: progreso, «mi parte»,
 * responsables, detalles, asociaciones, edición y eliminación.
 */
export default function TaskDrawer({ taskId, onClose }: { taskId: string | null; onClose: () => void }) {
  const { taskTypeById, userById, removeTask, isTaskMissing } = useCrm()
  const toast = useToast()
  // Recuerda la última tarea para que el panel no se vacíe durante la animación de cierre.
  const [lastId, setLastId] = useState(taskId)
  if (taskId && taskId !== lastId) setLastId(taskId)
  const { task, loading } = useTask((taskId ?? lastId) ?? undefined)
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  async function remove() {
    if (!task) return
    setBusy(true)
    try {
      await removeTask(task.id)
      toast.success('Tarea eliminada', { description: task.title })
      setConfirming(false)
      onClose()
    } catch (cause) {
      toast.error('No se pudo eliminar la tarea', { description: taskErrorMessage(cause) })
    } finally { setBusy(false) }
  }

  const completed = task?.assignees.filter((assignee) => assignee.isCompleted).length ?? 0
  const missing = Boolean(taskId && !task && !loading && isTaskMissing(taskId))

  return <>
    <Drawer open={Boolean(taskId)} title="Tarea" onClose={onClose}
      footer={task && <div className="flex items-center justify-end gap-2">
        <Button type="button" onClick={() => setConfirming(true)} className="mr-auto !text-danger-500">Eliminar</Button>
        <Button type="button" variant="primary" onClick={() => setEditing(true)}>Editar</Button>
      </div>}>
      {missing && <p className="py-10 text-center text-sm text-navy-500">Esta tarea no existe o fue eliminada.</p>}
      {!task && !missing && <p className="py-10 text-center text-sm text-navy-500">Cargando tarea…</p>}
      {task && <div className="space-y-5">
        <div>
          <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
            <Badge tone="info">{taskTypeById(task.typeId)?.name ?? 'Tipo no disponible'}</Badge>
            <Badge tone={task.status === 'done' ? 'success' : 'neutral'}>{TASK_STATUS_LABELS[task.status]}</Badge>
          </div>
          <h3 className={`text-lg font-semibold leading-snug ${task.status === 'done' ? 'text-navy-500 line-through' : 'text-navy-700'}`}>{task.title}</h3>
        </div>

        <section className="space-y-2" aria-label="Progreso">
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-semibold text-navy-700">Progreso</span>
            <span className="text-xs text-navy-500">{task.assignees.length
              ? `${completed} de ${task.assignees.length} ${task.assignees.length === 1 ? 'parte completada' : 'partes completadas'}`
              : 'Sin responsables: se termina a mano'}</span>
          </div>
          <ProgressBar value={task.progress} />
          <MyPartToggle task={task} withLabel />
        </section>

        <section className="space-y-2" aria-label="Responsables">
          <p className="text-sm font-semibold text-navy-700">Responsables <span className="font-normal text-navy-500">({task.assignees.length})</span></p>
          {task.assignees.length === 0 && <p className="text-xs text-navy-500">Nadie asignado. Usa «Editar» para agregar responsables.</p>}
          <ul className="space-y-1.5">
            {task.assignees.map((assignee) => {
              const user = userById(assignee.userId)
              return <li key={assignee.userId} className="flex items-center gap-2 rounded-md border border-border-light px-2.5 py-1.5">
                <Avatar initials={user?.initials ?? '??'} size="sm" />
                <span className="min-w-0 flex-1 truncate text-sm text-navy-700">{user?.name ?? 'Usuario no disponible'}</span>
                {assignee.isCompleted
                  ? <span className="text-xs text-success-600" title={assignee.completedAt ? formatDateTime(assignee.completedAt) : undefined}>✓ Completó su parte</span>
                  : <span className="text-xs text-navy-500">Pendiente</span>}
              </li>
            })}
          </ul>
        </section>

        <section className="space-y-3 border-t border-border-light pt-4" aria-label="Detalles">
          <div><p className="text-xs text-navy-500">Fecha de vencimiento</p><p className="text-sm"><DueLabel task={task} /></p></div>
          {task.description && <div><p className="text-xs text-navy-500">Descripción</p><FormattedText text={task.description} className="text-sm text-navy-700" /></div>}
          <div><p className="text-xs text-navy-500">Creada</p><p className="text-sm text-navy-700">{formatDateTime(task.createdAt)} · {userById(task.createdBy)?.name ?? 'usuario no disponible'}</p></div>
          {task.completedAt && <div><p className="text-xs text-navy-500">Terminada</p><p className="text-sm text-navy-700">{formatDateTime(task.completedAt)}</p></div>}
        </section>

        <section className="space-y-3 border-t border-border-light pt-4" aria-label="Asociaciones">
          <RecordAssociations sourceType="task" sourceId={task.id} targets={['contact', 'company', 'deal']} />
        </section>
      </div>}
    </Drawer>
    {/* Fuera del panel: su transformación rompería la posición fija de los otros paneles. */}
    {editing && task && <TaskFormDrawer key={task.id} open task={task} onClose={() => setEditing(false)} />}
    <ConfirmDialog open={confirming} busy={busy} title="Eliminar tarea"
      message={<>¿Seguro que quieres eliminar <strong>{task?.title}</strong>? Dejará de verse en la lista y en los registros asociados.</>}
      onConfirm={() => { void remove() }} onCancel={() => setConfirming(false)} />
  </>
}

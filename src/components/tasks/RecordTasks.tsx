import { useCrm } from '../../context/CrmContext'
import type { AssociableType } from '../../lib/associationRepository'
import { useRecordLinks } from '../../hooks/useRecordData'
import { useTasksById } from '../../hooks/useTasks'
import { TASK_STATUS_LABELS } from '../../types'
import { AssociationCard } from '../record/RecordParts'
import { formatDateTime } from '../../lib/format'
import { formatProgress } from '../../lib/taskDisplay'

/** Tareas asociadas a un registro, en la columna de asociaciones de su ficha. */
export default function RecordTasks({ objectType, objectId, onAdd }: {
  objectType: AssociableType
  objectId: string
  /** Abre el formulario de tarea nueva asociada a este registro. */
  onAdd: () => void
}) {
  const { taskTypeById, dissociate } = useCrm()
  const { idsOf, loading } = useRecordLinks(objectType, objectId)
  const tasks = useTasksById(idsOf('task'))
  // Primero las pendientes, por fecha de vencimiento.
  const ordered = [...tasks.tasks].sort((a, b) => (a.status === b.status ? (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9') : a.status === 'todo' ? -1 : 1))
  return <AssociationCard title="Tareas" loading={loading || tasks.loading} onAdd={onAdd}
    items={ordered.map((task) => ({
      id: task.id,
      title: task.title,
      subtitle: [
        taskTypeById(task.typeId)?.name,
        task.status === 'done' ? TASK_STATUS_LABELS.done : formatProgress(task.progress),
        task.dueAt && `vence ${formatDateTime(task.dueAt)}`,
      ].filter(Boolean).join(' · '),
      to: `/tasks?task=${task.id}`,
    }))}
    onRemove={(item) => dissociate(objectType, objectId, 'task', item.id)} />
}

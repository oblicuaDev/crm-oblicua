import { useState } from 'react'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import type { AssociableType } from '../../lib/associationRepository'
import { TaskSetupError, taskErrorMessage } from '../../lib/taskRepository'
import { toLocalInput } from '../../lib/taskDisplay'
import { useRecordsById, recordHit } from '../../hooks/useRecordData'
import type { Task } from '../../types'
import UserPicker from '../UserPicker'
import { Avatar, Button, Drawer, Input, Select, Textarea } from '../ui'
import { htmlToPlainText, looksLikeHtml } from '../../lib/richText'

export type TaskLink = { type: AssociableType; id: string }

/**
 * Crear o editar una tarea: título, tipo (de la configuración de la cuenta),
 * vencimiento, varios responsables y descripción. Al crearla desde un registro,
 * queda asociada a él.
 */
export default function TaskFormDrawer({ open, onClose, task, links = [], onCreated }: {
  open: boolean
  onClose: () => void
  /** Con tarea: edición. Sin tarea: creación. */
  task?: Task
  /** Registros a los que queda asociada la tarea nueva. */
  links?: TaskLink[]
  onCreated?: (id: string) => void
}) {
  const { taskTypes, users, currentUser, addTask, updateTaskFields, setTaskAssignees } = useCrm()
  const toast = useToast()
  const editing = Boolean(task)
  const [title, setTitle] = useState(task?.title ?? '')
  const [typeId, setTypeId] = useState(task?.typeId ?? '')
  const [dueAt, setDueAt] = useState(toLocalInput(task?.dueAt))
  // Una descripción importada en HTML se edita como texto plano, sin etiquetas.
  const initialDescription = task?.description ? (looksLikeHtml(task.description) ? htmlToPlainText(task.description) : task.description) : ''
  const [description, setDescription] = useState(initialDescription)
  // Por defecto, quien crea la tarea es su responsable.
  const [assigneeIds, setAssigneeIds] = useState<string[]>(task ? task.assignees.map((a) => a.userId) : [currentUser.id])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Si los tipos llegan después de abrir, se toma el primero.
  const effectiveType = taskTypes.some((type) => type.id === typeId) ? typeId : taskTypes[0]?.id ?? ''
  const available = users.filter((user) => !assigneeIds.includes(user.id))

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    setError('')
    if (!title.trim()) { setError('Escribe el título de la tarea.'); return }
    if (!effectiveType) { setError('Elige el tipo de tarea.'); return }
    const due = dueAt ? new Date(dueAt).toISOString() : ''
    setBusy(true)
    try {
      if (task) {
        const patch = {
          ...(title.trim() !== task.title && { title }),
          ...(description.trim() !== initialDescription.trim() && { description }),
          ...(effectiveType !== task.typeId && { typeId: effectiveType }),
          ...(due !== (task.dueAt ? new Date(task.dueAt).toISOString() : '') && { dueAt: due }),
        }
        if (Object.keys(patch).length) await updateTaskFields(task.id, patch)
        await setTaskAssignees(task.id, assigneeIds)
        toast.success('Tarea actualizada', { description: title.trim() })
        onClose()
        return
      }
      const id = await addTask({ title, description, typeId: effectiveType, dueAt: due, assigneeIds, links })
      onCreated?.(id)
      onClose()
      toast.success('Tarea creada', { description: title.trim(), action: { label: 'Ver tarea', to: `/tasks?task=${id}` } })
    } catch (cause) {
      if (cause instanceof TaskSetupError) {
        onClose()
        toast.warning('La tarea se creó, pero faltaron responsables o asociaciones', {
          description: 'Ábrela para revisarla.', action: { label: 'Ver tarea', to: `/tasks?task=${cause.taskId}` }, duration: 0,
        })
      } else setError(taskErrorMessage(cause))
    } finally { setBusy(false) }
  }

  return <Drawer open={open} title={editing ? 'Editar tarea' : 'Crear tarea'} onClose={onClose}
    footer={<div className="flex justify-end gap-2">
      <Button type="button" onClick={onClose}>Cancelar</Button>
      <Button type="submit" form="task-form" variant="primary" disabled={busy}>{busy ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear tarea'}</Button>
    </div>}>
    <form id="task-form" onSubmit={submit} className="space-y-4" noValidate>
      <label className="block text-xs font-medium text-navy-500">Título
        <Input className="mt-1" required autoFocus maxLength={200} value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs font-medium text-navy-500">Tipo de tarea
          <Select className="mt-1 w-full" value={effectiveType} disabled={busy || !taskTypes.length} onChange={setTypeId}
            options={taskTypes.length ? taskTypes.map((type) => ({ value: type.id, label: type.name })) : [{ value: '', label: 'Cargando tipos…' }]} />
        </label>
        <label className="block text-xs font-medium text-navy-500">Fecha de vencimiento
          <Input className="mt-1" type="datetime-local" value={dueAt} disabled={busy} onChange={(e) => setDueAt(e.target.value)} />
        </label>
      </div>
      <fieldset className="text-xs font-medium text-navy-500">
        <legend>Responsables</legend>
        <p className="mt-0.5 font-normal">El progreso se reparte por igual entre ellos: cada uno marca su parte.</p>
        <ul className="mt-2 space-y-1.5">
          {assigneeIds.map((userId) => {
            const user = users.find((item) => item.id === userId)
            const done = task?.assignees.find((a) => a.userId === userId)?.isCompleted
            return <li key={userId} className="flex items-center gap-2 rounded-md border border-border-light px-2.5 py-1.5">
              <Avatar initials={user?.initials ?? '??'} size="sm" />
              <span className="min-w-0 flex-1 truncate text-sm font-normal text-navy-700">{user?.name ?? 'Usuario no disponible'}{userId === currentUser.id && ' (tú)'}</span>
              {done && <span className="text-xs font-normal text-success-600">✓ completó su parte</span>}
              <button type="button" disabled={busy} onClick={() => setAssigneeIds((ids) => ids.filter((id) => id !== userId))}
                aria-label={`Quitar a ${user?.name ?? 'este usuario'}`} className="text-navy-500 hover:text-danger-500">×</button>
            </li>
          })}
          {!assigneeIds.length && <li className="text-sm font-normal text-navy-500">Sin responsables: la tarea se termina a mano.</li>}
        </ul>
        {available.length > 0
          ? <div className="mt-2">
            <UserPicker users={available} value="" placeholder="+ Agregar responsable" disabled={busy} className="w-full"
              onChange={(userId) => setAssigneeIds((ids) => (ids.includes(userId) ? ids : [...ids, userId]))} />
          </div>
          : <p className="mt-2 font-normal">{users.length <= 1
            ? 'No hay otros usuarios en la cuenta para asignar.'
            : 'Todos los usuarios de la cuenta ya son responsables.'}</p>}
      </fieldset>
      <label className="block text-xs font-medium text-navy-500">Descripción
        <Textarea className="mt-1" rows={4} maxLength={4000} value={description} disabled={busy} onChange={(e) => setDescription(e.target.value)} />
      </label>
      {!editing && links.length > 0 && <LinkedRecords links={links} />}
      {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
    </form>
  </Drawer>
}

/** Registros a los que quedará asociada la tarea nueva. */
function LinkedRecords({ links }: { links: TaskLink[] }) {
  const contacts = useRecordsById('contact', links.filter((l) => l.type === 'contact').map((l) => l.id)).records
  const companies = useRecordsById('company', links.filter((l) => l.type === 'company').map((l) => l.id)).records
  const deals = useRecordsById('deal', links.filter((l) => l.type === 'deal').map((l) => l.id)).records
  const hits = [...contacts.map((r) => recordHit('contact', r)), ...companies.map((r) => recordHit('company', r)), ...deals.map((r) => recordHit('deal', r))]
  return <div className="text-xs font-medium text-navy-500">Asociada a
    <ul className="mt-1 flex flex-wrap gap-1.5">
      {hits.map((hit) => <li key={`${hit.objectType}-${hit.id}`} className="rounded-full border border-border-light bg-canvas px-2.5 py-1 text-xs font-normal text-navy-700">{hit.title}</li>)}
    </ul>
  </div>
}

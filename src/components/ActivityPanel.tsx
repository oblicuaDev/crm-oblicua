import { useMemo, useState } from 'react'
import { useCrm } from '../context/CrmContext'
import CommentThread from './CommentThread'
import type { ActivityType, ObjectType } from '../types'
import {
  Avatar,
  Badge,
  Button,
  Input,
  Label,
  Modal,
  Select,
  Textarea,
  activityMeta,
  formatDateTime,
} from './ui'

const composerTypes: ActivityType[] = ['note', 'call', 'meeting', 'email', 'whatsapp']

export default function ActivityPanel({
  objectType,
  objectId,
}: {
  objectType: ObjectType
  objectId: string
}) {
  const { activities, addActivity, addTask, currentUser, users, userById, objectLabel } = useCrm()
  const [composer, setComposer] = useState<ActivityType>('note')
  const [body, setBody] = useState('')
  const [subject, setSubject] = useState('')
  const [outcome, setOutcome] = useState('Conectado')
  const [duration, setDuration] = useState('15')
  const [direction, setDirection] = useState<'entrante' | 'saliente'>('saliente')
  const [filter, setFilter] = useState<'all' | ActivityType>('all')
  const [taskOpen, setTaskOpen] = useState(false)

  const list = useMemo(() => {
    return activities
      .filter((a) => a.objectType === objectType && a.objectId === objectId)
      .filter((a) => filter === 'all' || a.type === filter)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  }, [activities, objectType, objectId, filter])

  function submit() {
    if (!body.trim()) return
    addActivity({
      type: composer,
      objectType,
      objectId,
      authorId: currentUser.id,
      body: body.trim(),
      subject: subject.trim() || undefined,
      outcome: composer === 'call' ? outcome : undefined,
      durationMin:
        composer === 'call' || composer === 'meeting' ? Number(duration) || undefined : undefined,
      direction:
        composer === 'email' || composer === 'whatsapp' || composer === 'call'
          ? direction
          : undefined,
    })
    setBody('')
    setSubject('')
  }

  const needsSubject = composer === 'email' || composer === 'meeting'
  const needsDuration = composer === 'call' || composer === 'meeting'
  const needsDirection = composer === 'email' || composer === 'whatsapp' || composer === 'call'

  return (
    <div className="space-y-4">
      {/* Composer */}
      <div className="bg-white border border-border-light rounded-lg">
        <div className="flex items-center gap-1 border-b border-border-light px-2 overflow-x-auto">
          {composerTypes.map((t) => (
            <button
              key={t}
              onClick={() => setComposer(t)}
              className={`px-3 py-2.5 text-sm whitespace-nowrap border-b-2 -mb-px transition-colors ${
                composer === t
                  ? 'border-accent-500 text-navy-700 font-medium'
                  : 'border-transparent text-navy-500 hover:text-navy-700'
              }`}
            >
              {activityMeta[t].icon} {activityMeta[t].label}
            </button>
          ))}
          <button
            onClick={() => setTaskOpen(true)}
            className="ml-auto px-3 py-2.5 text-sm text-link-500 hover:text-link-600 whitespace-nowrap"
          >
            + Tarea
          </button>
        </div>

        <div className="p-3 space-y-3">
          {needsSubject && (
            <div>
              <Label>{composer === 'email' ? 'Asunto' : 'Título de la reunión'}</Label>
              <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
            </div>
          )}
          <Textarea
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={
              composer === 'note'
                ? 'Escribe una nota interna…'
                : composer === 'call'
                  ? 'Resumen de la llamada…'
                  : composer === 'meeting'
                    ? 'Notas de la reunión…'
                    : composer === 'email'
                      ? 'Cuerpo del correo…'
                      : 'Mensaje de WhatsApp…'
            }
          />
          <div className="flex flex-wrap items-end gap-3">
            {composer === 'call' && (
              <div>
                <Label>Resultado</Label>
                <Select
                  value={outcome}
                  onChange={setOutcome}
                  options={['Conectado', 'Buzón de voz', 'Sin respuesta', 'Número equivocado'].map(
                    (o) => ({ value: o, label: o }),
                  )}
                />
              </div>
            )}
            {needsDuration && (
              <div>
                <Label>Duración (min)</Label>
                <Input
                  type="number"
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  className="w-24"
                />
              </div>
            )}
            {needsDirection && (
              <div>
                <Label>Dirección</Label>
                <Select
                  value={direction}
                  onChange={(v) => setDirection(v as 'entrante' | 'saliente')}
                  options={[
                    { value: 'saliente', label: 'Saliente' },
                    { value: 'entrante', label: 'Entrante' },
                  ]}
                />
              </div>
            )}
            <Button variant="primary" onClick={submit} className="ml-auto">
              Registrar {activityMeta[composer].label.toLowerCase()}
            </Button>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs text-navy-500">Filtrar:</span>
        {(['all', ...composerTypes] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`text-xs rounded-full border px-2.5 py-1 transition-colors ${
              filter === f
                ? 'bg-navy-700 text-white border-navy-700'
                : 'bg-white text-navy-500 border-border-light hover:text-navy-700'
            }`}
          >
            {f === 'all' ? 'Todas' : activityMeta[f].label}
          </button>
        ))}
      </div>

      {/* Timeline */}
      <div className="space-y-3">
        {list.length === 0 && (
          <div className="bg-white border border-border-light rounded-lg p-8 text-center text-sm text-navy-500">
            Sin actividades registradas todavía.
          </div>
        )}
        {list.map((a) => {
          const meta = activityMeta[a.type]
          const author = userById(a.authorId)
          return (
            <div key={a.id} className="bg-white border border-border-light rounded-lg p-4">
              <div className="flex items-center gap-2 mb-2 flex-wrap">
                <span>{meta.icon}</span>
                <Badge tone={meta.tone}>{meta.label}</Badge>
                {a.direction && <span className="text-xs text-navy-500">{a.direction}</span>}
                {a.outcome && <Badge tone="info">{a.outcome}</Badge>}
                {a.durationMin != null && (
                  <span className="text-xs text-navy-500">{a.durationMin} min</span>
                )}
                <span className="ml-auto text-xs text-navy-500">{formatDateTime(a.createdAt)}</span>
              </div>
              {a.subject && <p className="font-medium text-sm text-navy-700 mb-1">{a.subject}</p>}
              <p className="text-sm text-navy-700 whitespace-pre-wrap">{a.body}</p>
              <div className="flex items-center gap-2 mt-3 pt-2 border-t border-border-light">
                <Avatar initials={author?.initials ?? '??'} size="sm" />
                <span className="text-xs text-navy-500">{author?.name}</span>
              </div>
              <CommentThread activityId={a.id} />
            </div>
          )
        })}
      </div>

      <TaskModal
        open={taskOpen}
        onClose={() => setTaskOpen(false)}
        objectType={objectType}
        objectId={objectId}
        objectName={objectLabel(objectType, objectId)}
        users={users}
        defaultAssignee={currentUser.id}
        onCreate={addTask}
      />
    </div>
  )
}

function TaskModal({
  open,
  onClose,
  objectType,
  objectId,
  objectName,
  users,
  defaultAssignee,
  onCreate,
}: {
  open: boolean
  onClose: () => void
  objectType: ObjectType
  objectId: string
  objectName: string
  users: ReturnType<typeof useCrm>['users']
  defaultAssignee: string
  onCreate: ReturnType<typeof useCrm>['addTask']
}) {
  const [title, setTitle] = useState('')
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10))
  const [assigneeId, setAssigneeId] = useState(defaultAssignee)
  const [priority, setPriority] = useState<'Baja' | 'Media' | 'Alta'>('Media')
  const [notes, setNotes] = useState('')

  return (
    <Modal open={open} title="Crear tarea" onClose={onClose}>
      <div className="space-y-4">
        <div className="text-sm text-navy-500">
          Relacionada con: <span className="text-navy-700 font-medium">{objectName}</span>
        </div>
        <div>
          <Label>Título</Label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="¿Qué hay que hacer?" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Fecha de caducidad</Label>
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
          <div>
            <Label>Prioridad</Label>
            <Select
              value={priority}
              onChange={(v) => setPriority(v as 'Baja' | 'Media' | 'Alta')}
              options={['Baja', 'Media', 'Alta'].map((p) => ({ value: p, label: p }))}
              className="w-full"
            />
          </div>
        </div>
        <div>
          <Label>Usuario responsable</Label>
          <Select
            value={assigneeId}
            onChange={setAssigneeId}
            options={users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name }))}
            className="w-full"
          />
        </div>
        <div>
          <Label>Notas</Label>
          <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button
            variant="primary"
            onClick={() => {
              if (!title.trim()) return
              onCreate({
                title: title.trim(),
                dueDate,
                status: 'Pendiente',
                priority,
                assigneeId,
                objectType,
                objectId,
                notes: notes.trim() || undefined,
              })
              setTitle('')
              setNotes('')
              onClose()
            }}
          >
            Crear tarea
          </Button>
        </div>
      </div>
    </Modal>
  )
}

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import {
  Avatar,
  Badge,
  Button,
  Card,
  Input,
  Label,
  Modal,
  Select,
  Textarea,
  formatDate,
} from '../components/ui'
import type { ObjectType, TaskStatus } from '../types'
import { useRecordSearch } from '../hooks/useRecordData'
import type { Company, Contact, Deal } from '../types'

const TODAY = '2026-08-23'

function Tasks() {
  const { tasks, users, userById, updateTask, addTask, objectLabel } =
    useCrm()
  // Prototipo: opciones de los primeros 200 por nombre (los registros ya no se cargan todos).
  const contacts = useRecordSearch('contact', '', 200).records
  const companies = useRecordSearch('company', '', 200).records
  const deals = useRecordSearch('deal', '', 200).records
  const [search, setSearch] = useState('')
  const [assigneeFilter, setAssigneeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [priorityFilter, setPriorityFilter] = useState('all')
  const [objectTypeFilter, setObjectTypeFilter] = useState('all')
  const [dueFilter, setDueFilter] = useState('all')
  const [open, setOpen] = useState(false)

  const filtered = useMemo(
    () =>
      tasks
        .filter((t) => !search || t.title.toLowerCase().includes(search.toLowerCase()))
        .filter((t) => assigneeFilter === 'all' || t.assigneeId === assigneeFilter)
        .filter((t) => statusFilter === 'all' || t.status === statusFilter)
        .filter((t) => priorityFilter === 'all' || t.priority === priorityFilter)
        .filter((t) => {
          if (objectTypeFilter === 'all') return true
          if (objectTypeFilter === 'none') return !t.objectType
          return t.objectType === objectTypeFilter
        })
        .filter((t) => {
          if (dueFilter === 'all') return true
          if (dueFilter === 'overdue') return t.status !== 'Completada' && t.dueDate < TODAY
          if (dueFilter === 'today') return t.dueDate === TODAY
          if (dueFilter === 'upcoming') return t.dueDate > TODAY
          return true
        })
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [tasks, search, assigneeFilter, statusFilter, priorityFilter, objectTypeFilter, dueFilter],
  )

  const hasFilters =
    search ||
    assigneeFilter !== 'all' ||
    statusFilter !== 'all' ||
    priorityFilter !== 'all' ||
    objectTypeFilter !== 'all' ||
    dueFilter !== 'all'

  function clearFilters() {
    setSearch('')
    setAssigneeFilter('all')
    setStatusFilter('all')
    setPriorityFilter('all')
    setObjectTypeFilter('all')
    setDueFilter('all')
  }

  function objectPath(type: ObjectType, id: string) {
    return type === 'contact' ? `/contacts/${id}` : type === 'company' ? `/companies/${id}` : `/deals/${id}`
  }

  return (
    <div className="p-6">
      <div className="flex items-center gap-3 mb-4">
        <h1 className="text-xl font-semibold text-navy-700">Tareas</h1>
        <Button variant="primary" className="ml-auto" onClick={() => setOpen(true)}>
          Crear tarea
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          type="search"
          placeholder="Buscar tareas"
          className="w-56"
        />
        <Select
          value={assigneeFilter}
          onChange={setAssigneeFilter}
          options={[
            { value: 'all', label: 'Todos los responsables' },
            ...users.map((u) => ({ value: u.id, label: u.name })),
          ]}
        />
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: 'all', label: 'Todos los estados' },
            ...['Pendiente', 'En progreso', 'Completada'].map((s) => ({ value: s, label: s })),
          ]}
        />
        <Select
          value={priorityFilter}
          onChange={setPriorityFilter}
          options={[
            { value: 'all', label: 'Todas las prioridades' },
            ...['Baja', 'Media', 'Alta'].map((p) => ({ value: p, label: p })),
          ]}
        />
        <Select
          value={objectTypeFilter}
          onChange={setObjectTypeFilter}
          options={[
            { value: 'all', label: 'Todos los objetos' },
            { value: 'contact', label: 'Contactos' },
            { value: 'company', label: 'Empresas' },
            { value: 'deal', label: 'Negocios' },
            { value: 'none', label: 'Sin relación' },
          ]}
        />
        <Select
          value={dueFilter}
          onChange={setDueFilter}
          options={[
            { value: 'all', label: 'Cualquier fecha' },
            { value: 'overdue', label: 'Vencidas' },
            { value: 'today', label: 'Vencen hoy' },
            { value: 'upcoming', label: 'Próximas' },
          ]}
        />
        {hasFilters && (
          <button onClick={clearFilters} className="text-sm text-link-500 hover:text-link-600">
            Limpiar filtros
          </button>
        )}
      </div>

      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border-light text-left text-navy-500">
              <th className="py-2.5 px-3 font-medium w-10"></th>
              <th className="py-2.5 px-3 font-medium">Tarea</th>
              <th className="py-2.5 px-3 font-medium">Caducidad</th>
              <th className="py-2.5 px-3 font-medium">Responsable</th>
              <th className="py-2.5 px-3 font-medium">Objeto relacionado</th>
              <th className="py-2.5 px-3 font-medium">Prioridad</th>
              <th className="py-2.5 px-3 font-medium">Estado</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((t) => {
              const overdue = t.status !== 'Completada' && t.dueDate < TODAY
              const assignee = userById(t.assigneeId)
              return (
                <tr key={t.id} className="border-b border-border-light last:border-0 hover:bg-canvas">
                  <td className="py-2.5 px-3">
                    <input
                      type="checkbox"
                      checked={t.status === 'Completada'}
                      onChange={(e) =>
                        updateTask(t.id, { status: e.target.checked ? 'Completada' : 'Pendiente' })
                      }
                      className="rounded border-border"
                    />
                  </td>
                  <td className="py-2.5 px-3">
                    <p
                      className={`font-medium ${t.status === 'Completada' ? 'text-navy-500 line-through' : 'text-navy-700'}`}
                    >
                      {t.title}
                    </p>
                    {t.notes && <p className="text-xs text-navy-500 mt-0.5">{t.notes}</p>}
                  </td>
                  <td className="py-2.5 px-3">
                    <span className={overdue ? 'text-danger-500 font-medium' : 'text-navy-700'}>
                      {formatDate(t.dueDate)}
                      {overdue && ' · vencida'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2">
                      <Avatar initials={assignee?.initials ?? '??'} size="sm" />
                      <span className="text-navy-700">{assignee?.name}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    {t.objectType && t.objectId ? (
                      <Link
                        to={objectPath(t.objectType, t.objectId)}
                        className="text-link-500 hover:text-link-600"
                      >
                        {objectLabel(t.objectType, t.objectId)}
                      </Link>
                    ) : (
                      <span className="text-navy-500">—</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <Badge tone={t.priority === 'Alta' ? 'warning' : 'neutral'}>{t.priority}</Badge>
                  </td>
                  <td className="py-2.5 px-3">
                    <Select
                      value={t.status}
                      onChange={(v) => updateTask(t.id, { status: v as TaskStatus })}
                      options={['Pendiente', 'En progreso', 'Completada'].map((s) => ({
                        value: s,
                        label: s,
                      }))}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Card>
      <p className="text-sm text-navy-500 mt-3">{filtered.length} tareas</p>

      <NewTaskModal
        open={open}
        onClose={() => setOpen(false)}
        users={users}
        addTask={addTask}
        options={{ contacts, companies, deals }}
      />
    </div>
  )
}

function NewTaskModal({
  open,
  onClose,
  users,
  addTask,
  options,
}: {
  open: boolean
  onClose: () => void
  users: ReturnType<typeof useCrm>['users']
  addTask: ReturnType<typeof useCrm>['addTask']
  options: {
    contacts: Contact[]
    companies: Company[]
    deals: Deal[]
  }
}) {
  const [title, setTitle] = useState('')
  const [dueDate, setDueDate] = useState(TODAY)
  const [assigneeId, setAssigneeId] = useState(users[0].id)
  const [priority, setPriority] = useState<'Baja' | 'Media' | 'Alta'>('Media')
  const [objectType, setObjectType] = useState<'none' | ObjectType>('none')
  const [objectId, setObjectId] = useState('')
  const [notes, setNotes] = useState('')

  const objectOptions =
    objectType === 'contact'
      ? options.contacts.map((c) => ({ value: c.id, label: `${c.firstName} ${c.lastName}` }))
      : objectType === 'company'
        ? options.companies.map((c) => ({ value: c.id, label: c.name }))
        : objectType === 'deal'
          ? options.deals.map((d) => ({ value: d.id, label: d.name }))
          : []

  return (
    <Modal open={open} title="Crear tarea" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <Label>Título</Label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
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
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Tipo de objeto</Label>
            <Select
              value={objectType}
              onChange={(v) => {
                setObjectType(v as 'none' | ObjectType)
                setObjectId('')
              }}
              options={[
                { value: 'none', label: 'Sin relación' },
                { value: 'contact', label: 'Contacto' },
                { value: 'company', label: 'Empresa' },
                { value: 'deal', label: 'Negocio' },
              ]}
              className="w-full"
            />
          </div>
          {objectType !== 'none' && (
            <div>
              <Label>Registro relacionado</Label>
              <Select
                value={objectId}
                onChange={setObjectId}
                options={[{ value: '', label: 'Selecciona…' }, ...objectOptions]}
                className="w-full"
              />
            </div>
          )}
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
              addTask({
                title: title.trim(),
                dueDate,
                status: 'Pendiente',
                priority,
                assigneeId,
                objectType: objectType === 'none' ? undefined : objectType,
                objectId: objectType === 'none' ? undefined : objectId || undefined,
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

export default Tasks

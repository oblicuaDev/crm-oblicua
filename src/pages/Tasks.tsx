import { usePageSize } from '../hooks/usePageSize'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { Pagination } from '../components/list/RecordListPage'
import TaskDrawer from '../components/tasks/TaskDrawer'
import TaskFormDrawer from '../components/tasks/TaskFormDrawer'
import { AssigneeStack, DueLabel, MyPartToggle, ProgressBar } from '../components/tasks/TaskParts'
import { Badge, Button, Card, Input, PageHeader, Select, SortMenu, SortableHeader, TableSkeleton, type SortOption, type SortState } from '../components/ui'
import { formatDateTime } from '../lib/format'
import { FilterIcon } from '../components/icons'
import { recordHit, useRecordsById } from '../hooks/useRecordData'
import { useTaskList } from '../hooks/useTasks'
import type { TaskDue, TaskQuery } from '../lib/taskRepository'
import type { Task, TaskStatus } from '../types'

type SortKey = NonNullable<TaskQuery['sort']>
const SORT_OPTIONS: SortOption<SortKey>[] = [
  { value: 'title', label: 'Tarea', kind: 'text' },
  { value: 'dueAt', label: 'Vencimiento', kind: 'date' },
  { value: 'progress', label: 'Progreso', kind: 'number' },
  { value: 'createdAt', label: 'Fecha de creación', kind: 'date' },
]
type Scope = 'mine' | 'all'

function readScope(): Scope {
  try { return localStorage.getItem('crm-tasks-scope') === 'all' ? 'all' : 'mine' } catch { return 'mine' }
}

/**
 * Lista de tareas paginada en la base, con búsqueda, filtros (estado, tipo,
 * responsable y vencimiento) y orden. La ficha se abre en un panel lateral;
 * `?task=<id>` la abre directamente (enlaces desde registros y el inicio).
 */
export default function Tasks() {
  const { taskTypes, taskTypeById, users, currentUser, taskOf } = useCrm()
  const [params, setParams] = useSearchParams()
  const openId = params.get('task')
  const [scope, setScope] = useState<Scope>(readScope)
  const [search, setSearch] = useState('')
  // La base se consulta cuando se deja de escribir.
  const [debouncedSearch, setDebouncedSearch] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])
  const [showFilters, setShowFilters] = useState(false)
  const [status, setStatus] = useState<'' | TaskStatus>('todo')
  const [typeId, setTypeId] = useState('')
  const [assigneeId, setAssigneeId] = useState('')
  const [due, setDue] = useState<'' | TaskDue>('')
  const [sort, setSort] = useState<SortState<SortKey>>({ key: 'dueAt', direction: 'asc' })
  const [creating, setCreating] = useState(false)
  const [page, setPage] = useState(1)
  const { pageSize, changePageSize } = usePageSize('task', () => setPage(1))

  const query: TaskQuery = {
    search: debouncedSearch || undefined,
    status: status || undefined,
    typeId: typeId || undefined,
    assigneeId: scope === 'mine' ? currentUser.id : assigneeId || undefined,
    due: due || undefined,
    sort: sort.key,
    desc: sort.direction === 'desc',
  }
  // Cualquier cambio de búsqueda, filtros u orden vuelve a la primera página.
  const signature = JSON.stringify(query)
  const [lastSignature, setLastSignature] = useState(signature)
  if (signature !== lastSignature) { setLastSignature(signature); setPage(1) }

  const list = useTaskList(query, (page - 1) * pageSize, pageSize)
  const loading = list.loading && list.signature !== signature
  const rows = list.ids.map((id) => taskOf(id)).filter((task): task is Task => Boolean(task))
  const activeCount = [status !== 'todo' ? 'status' : '', typeId, scope === 'all' ? assigneeId : '', due].filter(Boolean).length
  const hasQuery = Boolean(debouncedSearch) || activeCount > 0

  function changeScope(next: Scope) {
    setScope(next)
    try { localStorage.setItem('crm-tasks-scope', next) } catch { /* sin almacenamiento */ }
  }
  function clearFilters() {
    setSearch('')
    setStatus('todo')
    setTypeId('')
    setAssigneeId('')
    setDue('')
  }
  function openTask(id: string | null) {
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (id) next.set('task', id)
      else next.delete('task')
      return next
    }, { replace: !id })
  }

  const header = (key: SortKey, label: string) => <SortableHeader label={label} column={key} sort={sort} onSort={setSort} />

  return <div className="p-4 sm:p-6 max-w-[1500px] mx-auto">
    <PageHeader title="Tareas" subtitle="Pendientes del equipo; cada responsable marca su parte."
      actions={<Button variant="primary" onClick={() => setCreating(true)}>Crear tarea</Button>} />

    <div className="flex flex-wrap items-center gap-2 mb-3">
      <div className="flex border border-border-light rounded-full overflow-hidden" role="group" aria-label="Tareas que se muestran">
        {([['mine', 'Mis tareas'], ['all', 'Todas']] as const).map(([value, label]) => <button key={value} type="button" onClick={() => changeScope(value)} aria-pressed={scope === value}
          className={`px-3 py-1.5 text-sm ${scope === value ? 'bg-selected text-selected-text' : 'bg-card text-navy-700 hover:bg-canvas'}`}>{label}</button>)}
      </div>
      <Input value={search} type="search" onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por título" aria-label="Buscar tareas" className="w-full sm:w-72" />
      <Button onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters} aria-controls="task-filters"
        className={`inline-flex items-center gap-1.5 ${showFilters || activeCount ? '!border-link-500 !text-link-600' : ''}`}>
        <FilterIcon /> Filtros{activeCount ? ` (${activeCount})` : ''}
      </Button>
      <SortMenu options={SORT_OPTIONS} sort={sort} onSort={setSort} />
      {(activeCount > 0 || search) && <button onClick={clearFilters} className="text-sm text-link-500 hover:text-link-600">Limpiar filtros</button>}
    </div>
    {showFilters && <div id="task-filters" className="flex flex-wrap items-end gap-3 mb-4 rounded-lg border border-border-light bg-card p-3">
      <label className="text-xs font-medium text-navy-500">Estado
        <Select value={status} onChange={(value) => setStatus(value as '' | TaskStatus)} className="mt-1 block min-w-40"
          options={[{ value: 'todo', label: 'Por hacer' }, { value: 'done', label: 'Terminada' }, { value: '', label: 'Todos' }]} />
      </label>
      <label className="text-xs font-medium text-navy-500">Tipo de tarea
        <Select value={typeId} onChange={setTypeId} className="mt-1 block min-w-40"
          options={[{ value: '', label: 'Todos' }, ...taskTypes.map((type) => ({ value: type.id, label: type.name }))]} />
      </label>
      {scope === 'all' && <label className="text-xs font-medium text-navy-500">Responsable
        <Select value={assigneeId} onChange={setAssigneeId} className="mt-1 block min-w-48"
          options={[{ value: '', label: 'Todos' }, ...users.map((user) => ({ value: user.id, label: user.name }))]} />
      </label>}
      <label className="text-xs font-medium text-navy-500">Vencimiento
        <Select value={due} onChange={(value) => setDue(value as '' | TaskDue)} className="mt-1 block min-w-40"
          options={[{ value: '', label: 'Cualquier fecha' }, { value: 'overdue', label: 'Vencidas' }, { value: 'today', label: 'Vencen hoy' },
            { value: 'upcoming', label: 'Próximas' }, { value: 'none', label: 'Sin fecha' }]} />
      </label>
    </div>}
    {list.error && <p role="alert" className="mb-4 rounded-md bg-danger-500/10 px-4 py-3 text-sm text-danger-500">{list.error}</p>}

    <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[900px]">
      <thead><tr className="border-b border-border-light text-left text-navy-500">
        <th scope="col" className="py-3 pl-4 w-8"><span className="sr-only">Mi parte</span></th>
        {header('title', 'Tarea')}
        <th scope="col" className="py-3 px-4 font-medium">Tipo</th>
        {header('dueAt', 'Vencimiento')}
        <th scope="col" className="py-3 px-4 font-medium">Responsables</th>
        {header('progress', 'Progreso')}
        <th scope="col" className="py-3 px-4 font-medium">Asociada a</th>
        {header('createdAt', 'Fecha de creación')}
      </tr></thead>
      <tbody className={loading ? 'opacity-50 transition-opacity' : undefined}>
        {loading && rows.length === 0 && <TableSkeleton columns={8} />}
        {rows.map((task) => <tr key={task.id}
        className={`border-b border-border-light last:border-0 hover:bg-canvas ${openId === task.id ? 'bg-canvas' : ''}`}>
        <td className="py-3 pl-4"><MyPartToggle task={task} /></td>
        <td className="py-3 px-4 max-w-80">
          <button type="button" onClick={() => openTask(task.id)}
            className={`block max-w-full truncate text-left font-medium hover:underline ${task.status === 'done' ? 'text-navy-500 line-through' : 'text-link-500 hover:text-link-600'}`}>{task.title}</button>
          {task.status === 'done' && <Badge tone="success">Terminada</Badge>}
        </td>
        <td className="py-3 px-4 whitespace-nowrap text-navy-700">{taskTypeById(task.typeId)?.name ?? '—'}</td>
        <td className="py-3 px-4 whitespace-nowrap"><DueLabel task={task} /></td>
        <td className="py-2 px-4"><AssigneeStack task={task} /></td>
        <td className="py-3 px-4 w-44"><ProgressBar value={task.progress} /></td>
        <td className="py-3 px-4"><LinkedCell task={task} /></td>
        <td className="py-3 px-4 whitespace-nowrap text-navy-500">{formatDateTime(task.createdAt)}</td>
      </tr>)}</tbody></table>
      {!loading && list.total === 0 && !list.error && <p className="p-8 text-center text-sm text-navy-500">
        {hasQuery ? 'No hay tareas que coincidan con los filtros.' : scope === 'mine' ? 'No tienes tareas por hacer.' : 'No hay tareas por hacer.'}
        {!hasQuery && <button type="button" onClick={() => setCreating(true)} className="block mx-auto mt-2 text-link-600 hover:underline">Crear una tarea</button>}
      </p>}
      {loading && rows.length === 0 && <p role="status" className="sr-only">Cargando tareas…</p>}
    </Card>
    <Pagination total={list.total} shown={rows.length} page={Math.min(page, Math.max(1, Math.ceil(list.total / pageSize)))}
      pageSize={pageSize} plural="tareas" onPage={setPage} onPageSize={changePageSize} />

    {creating && <TaskFormDrawer open onClose={() => setCreating(false)} onCreated={(id) => openTask(id)} />}
    <TaskDrawer taskId={openId} onClose={() => openTask(null)} />
  </div>
}

/** Primer registro asociado (enlazado a su ficha) y cuántos más hay. */
function LinkedCell({ task }: { task: Task }) {
  const contacts = useRecordsById('contact', task.contactIds.slice(0, 1)).records
  const companies = useRecordsById('company', task.contactIds.length ? [] : task.companyIds.slice(0, 1)).records
  const deals = useRecordsById('deal', task.contactIds.length || task.companyIds.length ? [] : task.dealIds.slice(0, 1)).records
  const first = contacts[0] ? recordHit('contact', contacts[0]) : companies[0] ? recordHit('company', companies[0]) : deals[0] ? recordHit('deal', deals[0]) : undefined
  const total = task.contactIds.length + task.companyIds.length + task.dealIds.length
  if (!total) return <span className="text-navy-500">—</span>
  return <span className="whitespace-nowrap">
    {first ? <Link to={first.to} className="text-link-500 hover:text-link-600 hover:underline">{first.title}</Link> : <span className="text-navy-500">…</span>}
    {total > 1 && <span className="text-navy-500"> +{total - 1}</span>}
  </span>
}

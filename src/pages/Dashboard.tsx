import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { Avatar, Badge, Card, Select } from '../components/ui'
import { cop, formatDate } from '../lib/format'
import { AssigneeStack, ProgressBar } from '../components/tasks/TaskParts'
import { dueState } from '../lib/taskDisplay'
import { quoteTotals, type Contact, type Task } from '../types'
import { useDealStageSummary, useRecordList } from '../hooks/useRecordData'
import { useTaskList } from '../hooks/useTasks'

function greeting(date: Date) {
  const hour = date.getHours()
  if (hour < 12) return 'Buenos días'
  if (hour < 19) return 'Buenas tardes'
  return 'Buenas noches'
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

const rangeOptions = [
  { value: '7', label: 'Últimos 7 días' },
  { value: '30', label: 'Últimos 30 días' },
  { value: '90', label: 'Últimos 90 días' },
  { value: 'all', label: 'Todo el tiempo' },
]

function Dashboard() {
  const { quotes, users, currentUser, userById, stages, pipelines, stagesFor, recordOf, taskOf } = useCrm()
  const [range, setRange] = useState('30')
  const [ownerFilter, setOwnerFilter] = useState('all')

  const cutoff = useMemo(() => {
    if (range === 'all') return new Date('2000-01-01')
    const d = new Date()
    d.setDate(d.getDate() - Number(range))
    return d
  }, [range])

  const byOwner = (ownerId: string) => ownerFilter === 'all' || ownerId === ownerFilter

  // Conteos y sumas calculados en la base; de los contactos solo se traen los 6 más recientes.
  const ownerId = ownerFilter === 'all' ? undefined : ownerFilter
  const recent = useRecordList('contact', { ownerId, from: range === 'all' ? undefined : cutoff.toISOString() }, 0, 6)
  const recentContacts = recent.ids.map((id) => recordOf('contact', id)).filter((c): c is Contact => Boolean(c))
  const { summary } = useDealStageSummary({ ownerId })
  // Tareas reales: el total de vencidas y las 5 próximas por hacer, consultados en la base.
  const overdue = useTaskList({ assigneeId: ownerId, due: 'overdue' }, 0, 1)
  const upcoming = useTaskList({ assigneeId: ownerId, status: 'todo', sort: 'dueAt' }, 0, 5)
  const upcomingTasks = upcoming.ids.map((id) => taskOf(id)).filter((t): t is Task => Boolean(t))

  // Ganado/perdido salen del resultado de la etapa que configuró la cuenta.
  const outcomeOf = (stageId: string) => stages.find((stage) => stage.id === stageId)?.outcome ?? 'open'
  const totalsBy = (outcome: string) => [...summary].filter(([stageId]) => outcomeOf(stageId) === outcome)
    .reduce((sum, [, stage]) => ({ count: sum.count + stage.count, amount: sum.amount + stage.amount }), { count: 0, amount: 0 })
  const openDeals = totalsBy('open')
  const wonDeals = totalsBy('won')
  const boardPipeline = pipelines[0]
  const boardStages = boardPipeline ? stagesFor(boardPipeline.id) : []
  const pipelineValue = openDeals.amount
  const wonValue = wonDeals.amount
  const openQuotes = quotes.filter(
    (q) => byOwner(q.ownerId) && (q.status === 'Borrador' || q.status === 'Enviada'),
  )
  const openQuotesValue = openQuotes.reduce((s, q) => s + quoteTotals(q).total, 0)

  // Frase del encabezado según lo que hay pendiente para el usuario o el equipo filtrado.
  const subject = ownerFilter === 'all' ? 'El equipo tiene' : ownerFilter === currentUser.id ? 'Tienes' : `${userById(ownerFilter)?.name.split(' ')[0] ?? 'Este usuario'} tiene`
  const headline = overdue.loading || upcoming.loading
    ? 'Este es el resumen de tu CRM.'
    : overdue.total > 0
      ? `${subject} ${plural(overdue.total, 'tarea vencida', 'tareas vencidas')} por atender.`
      : upcomingTasks.length > 0
        ? `${subject} seguimientos listos para avanzar.`
        : 'Todo al día: buen momento para abrir nuevos negocios.'
  const periodLabel = rangeOptions.find((option) => option.value === range)?.label

  return (
    <div className="p-4 sm:p-6 max-w-[1500px] mx-auto">
      <p className="text-sm text-navy-500 mb-1">{greeting(new Date())}, {currentUser.name.split(' ')[0]}</p>
      <h1 className="font-serif text-2xl sm:text-3xl text-navy-700 mb-5 leading-snug">
        {headline}
      </h1>

      <div className="flex flex-wrap items-center gap-2 mb-5">
        <Select value={range} onChange={setRange} options={rangeOptions} aria-label="Periodo" />
        <Select
          aria-label="Usuario"
          value={ownerFilter}
          onChange={setOwnerFilter}
          options={[
            { value: 'all', label: 'Todos los usuarios' },
            ...users.map((u) => ({ value: u.id, label: u.name })),
          ]}
        />
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4 mb-6">
        <Stat label="Contactos creados" value={recent.total} sub={periodLabel} to="/contacts" />
        <Stat
          label="Negocios abiertos"
          value={openDeals.count}
          sub={cop.format(pipelineValue)}
          to="/deals"
        />
        <Stat
          label="Negocios ganados"
          value={wonDeals.count}
          sub={cop.format(wonValue)}
          to="/deals"
        />
        <Stat
          label="Cotizaciones abiertas"
          value={openQuotes.length}
          sub={cop.format(openQuotesValue)}
          to="/quotes"
        />
        <Stat label="Tareas vencidas" value={overdue.total} tone="danger" to="/tasks" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
        {/* Pipeline por etapa */}
        <Card className="p-4">
          <p className="font-semibold text-navy-700 mb-4">Negocios por etapa{boardPipeline ? ` · ${boardPipeline.name}` : ''}</p>
          <div className="space-y-3">
            {boardStages.length === 0 && <p className="text-sm text-navy-500">Aún no hay pipelines configurados.</p>}
            {boardStages.map((stage) => {
              const count = summary.get(stage.id)?.count ?? 0
              const total = summary.get(stage.id)?.amount ?? 0
              const maxCount = Math.max(1, ...boardStages.map((s) => summary.get(s.id)?.count ?? 0))
              return (
                <Link key={stage.id} to={`/deals?pipeline=${boardPipeline.id}`} className="block group">
                  <div className="flex items-center justify-between text-sm mb-1">
                    <span className="text-navy-700 group-hover:text-link-600">{stage.name}</span>
                    <span className="text-navy-500">
                      {count} · {cop.format(total)}
                    </span>
                  </div>
                  <div className="h-2 bg-canvas rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        stage.outcome === 'won'
                          ? 'bg-success-500'
                          : stage.outcome === 'lost'
                            ? 'bg-danger-500'
                            : 'bg-link-500'
                      }`}
                      style={{ width: `${(count / maxCount) * 100}%` }}
                    />
                  </div>
                </Link>
              )
            })}
          </div>
        </Card>

        {/* Contactos recientes */}
        <Card className="p-4">
          <p className="font-semibold text-navy-700 mb-3">Contactos creados</p>
          {recentContacts.length === 0 ? (
            <p className="text-sm text-navy-500">Sin contactos en este periodo.</p>
          ) : (
            <div className="space-y-2">
              {recentContacts.map((c) => (
                <Link
                  key={c.id}
                  to={`/contacts/${c.id}`}
                  className="flex items-center gap-2 border border-border-light rounded-md p-2 hover:bg-canvas"
                >
                  <Avatar initials={`${c.firstName[0]}${c.lastName[0]}`} size="md" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-link-500 truncate">
                      {c.firstName} {c.lastName}
                    </p>
                    <p className="text-xs text-navy-500 truncate">
                      {formatDate(c.createdAt)} · {userById(c.ownerId)?.name}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Tareas próximas */}
      <Card className="p-4 mt-5">
        <p className="font-semibold text-navy-700 mb-3">Tareas próximas</p>
        <div className="space-y-2">
          {!upcoming.loading && upcomingTasks.length === 0 && <p className="text-sm text-navy-500">No hay tareas por hacer.</p>}
          {upcomingTasks.map((t) => (
            <Link
              key={t.id}
              to={`/tasks?task=${t.id}`}
              className="flex items-center gap-3 border border-border-light rounded-md p-2.5 hover:bg-canvas transition-colors"
            >
              <AssigneeStack task={t} max={3} />
              <span className="text-sm text-navy-700 flex-1 truncate">{t.title}</span>
              <span className="w-32"><ProgressBar value={t.progress} /></span>
              <Badge tone={dueState(t) === 'overdue' ? 'danger' : 'neutral'}>
                {t.dueAt ? formatDate(t.dueAt) : 'Sin fecha'}
                {dueState(t) === 'overdue' ? ' · vencida' : ''}
              </Badge>
            </Link>
          ))}
        </div>
      </Card>
    </div>
  )
}

function Stat({
  label,
  value,
  sub,
  tone = 'neutral',
  to,
}: {
  label: string
  value: number
  sub?: string
  tone?: 'neutral' | 'danger'
  to?: string
}) {
  const card = (
    <Card className={`p-4 h-full ${to ? 'hover:border-border transition-colors' : ''}`}>
      <p
        className={`text-3xl font-semibold ${tone === 'danger' ? 'text-danger-500' : 'text-navy-700'}`}
      >
        {value}
      </p>
      <p className="text-sm text-navy-500">{label}</p>
      {sub && <p className="text-xs text-navy-500 mt-1">{sub}</p>}
    </Card>
  )
  return to ? (
    <Link to={to} className="block">
      {card}
    </Link>
  ) : (
    card
  )
}

export default Dashboard

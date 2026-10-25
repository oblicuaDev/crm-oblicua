import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { Avatar, Badge, Card, Select, cop, formatDate } from '../components/ui'
import { quoteTotals } from '../types'

const TODAY = new Date('2026-08-23')

const rangeOptions = [
  { value: '7', label: 'Últimos 7 días' },
  { value: '30', label: 'Últimos 30 días' },
  { value: '90', label: 'Últimos 90 días' },
  { value: 'all', label: 'Todo el tiempo' },
]

function Dashboard() {
  const { contacts, deals, tasks, quotes, users, currentUser, userById, stages, pipelines, stagesFor } = useCrm()
  const [range, setRange] = useState('30')
  const [ownerFilter, setOwnerFilter] = useState('all')

  const cutoff = useMemo(() => {
    if (range === 'all') return new Date('2000-01-01')
    const d = new Date(TODAY)
    d.setDate(d.getDate() - Number(range))
    return d
  }, [range])

  const inRange = (iso: string) => new Date(iso) >= cutoff
  const byOwner = (ownerId: string) => ownerFilter === 'all' || ownerId === ownerFilter

  const filteredContacts = contacts.filter((c) => inRange(c.createdAt) && byOwner(c.ownerId))
  const filteredDeals = deals.filter((d) => byOwner(d.ownerId))
  const filteredTasks = tasks.filter((t) => byOwner(t.assigneeId))

  // Ganado/perdido salen del resultado de la etapa que configuró la cuenta.
  const outcomeOf = (stageId: string) => stages.find((stage) => stage.id === stageId)?.outcome ?? 'open'
  const openDeals = filteredDeals.filter((d) => outcomeOf(d.stageId) === 'open')
  const wonDeals = filteredDeals.filter((d) => outcomeOf(d.stageId) === 'won')
  const boardPipeline = pipelines[0]
  const boardStages = boardPipeline ? stagesFor(boardPipeline.id) : []
  const pipelineValue = openDeals.reduce((s, d) => s + d.amount, 0)
  const wonValue = wonDeals.reduce((s, d) => s + d.amount, 0)
  const overdueTasks = filteredTasks.filter(
    (t) => t.status !== 'Completada' && new Date(t.dueDate) < TODAY,
  )
  const openQuotes = quotes.filter(
    (q) => byOwner(q.ownerId) && (q.status === 'Borrador' || q.status === 'Enviada'),
  )
  const openQuotesValue = openQuotes.reduce((s, q) => s + quoteTotals(q).total, 0)

  return (
    <div className="p-6">
      <p className="text-sm text-navy-500 mb-1">Buenas tardes, {currentUser.name.split(' ')[0]}</p>
      <h1 className="font-serif text-3xl text-navy-700 mb-5 leading-snug">
        Tenés algunos seguimientos listos para avanzar.
      </h1>

      <div className="flex flex-wrap items-center gap-2 mb-5">
        <Select value={range} onChange={setRange} options={rangeOptions} />
        <Select
          value={ownerFilter}
          onChange={setOwnerFilter}
          options={[
            { value: 'all', label: 'Todos los usuarios' },
            ...users.map((u) => ({ value: u.id, label: u.name })),
          ]}
        />
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-5 gap-4 mb-6">
        <Stat label="Contactos creados" value={filteredContacts.length} to="/contacts" />
        <Stat
          label="Negocios abiertos"
          value={openDeals.length}
          sub={cop.format(pipelineValue)}
          to="/deals"
        />
        <Stat
          label="Negocios ganados"
          value={wonDeals.length}
          sub={cop.format(wonValue)}
          to="/deals"
        />
        <Stat
          label="Cotizaciones abiertas"
          value={openQuotes.length}
          sub={cop.format(openQuotesValue)}
          to="/quotes"
        />
        <Stat label="Tareas vencidas" value={overdueTasks.length} tone="danger" to="/tasks" />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
        {/* Pipeline por etapa */}
        <Card className="p-4">
          <p className="font-semibold text-navy-700 mb-4">Negocios por etapa{boardPipeline ? ` · ${boardPipeline.name}` : ''}</p>
          <div className="space-y-3">
            {boardStages.length === 0 && <p className="text-sm text-navy-500">Aún no hay pipelines configurados.</p>}
            {boardStages.map((stage) => {
              const stageDeals = filteredDeals.filter((d) => d.stageId === stage.id)
              const total = stageDeals.reduce((s, d) => s + d.amount, 0)
              const maxCount = Math.max(
                1,
                ...boardStages.map((s) => filteredDeals.filter((d) => d.stageId === s.id).length),
              )
              return (
                <Link key={stage.id} to="/deals" className="block group">
                  <div className="flex items-center justify-between text-sm mb-1">
                    <span className="text-navy-700 group-hover:text-teal-600">{stage.name}</span>
                    <span className="text-navy-500">
                      {stageDeals.length} · {cop.format(total)}
                    </span>
                  </div>
                  <div className="h-2 bg-canvas rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        stage.outcome === 'won'
                          ? 'bg-green-500'
                          : stage.outcome === 'lost'
                            ? 'bg-orange-600'
                            : 'bg-teal-500'
                      }`}
                      style={{ width: `${(stageDeals.length / maxCount) * 100}%` }}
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
          {filteredContacts.length === 0 ? (
            <p className="text-sm text-navy-500">Sin contactos en este periodo.</p>
          ) : (
            <div className="space-y-2">
              {filteredContacts.slice(0, 6).map((c) => (
                <Link
                  key={c.id}
                  to={`/contacts/${c.id}`}
                  className="flex items-center gap-2 border border-border-light rounded-md p-2 hover:bg-canvas"
                >
                  <Avatar initials={`${c.firstName[0]}${c.lastName[0]}`} size="md" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-teal-500 truncate">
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
          {filteredTasks
            .filter((t) => t.status !== 'Completada')
            .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
            .slice(0, 5)
            .map((t) => {
              const overdue = new Date(t.dueDate) < TODAY
              const to =
                t.objectType && t.objectId
                  ? t.objectType === 'contact'
                    ? `/contacts/${t.objectId}`
                    : t.objectType === 'company'
                      ? `/companies/${t.objectId}`
                      : `/deals/${t.objectId}`
                  : '/tasks'
              return (
                <Link
                  key={t.id}
                  to={to}
                  className="flex items-center gap-3 border border-border-light rounded-md p-2.5 hover:bg-canvas transition-colors"
                >
                  <Avatar initials={userById(t.assigneeId)?.initials ?? '??'} size="sm" />
                  <span className="text-sm text-navy-700 flex-1">{t.title}</span>
                  <Badge tone={overdue ? 'danger' : 'neutral'}>
                    {formatDate(t.dueDate)}
                    {overdue ? ' · vencida' : ''}
                  </Badge>
                </Link>
              )
            })}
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
        className={`text-3xl font-semibold ${tone === 'danger' ? 'text-orange-600' : 'text-navy-700'}`}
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

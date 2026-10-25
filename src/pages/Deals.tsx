import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { Avatar, Badge, Button, Card, Input, Select, cop, formatDate } from '../components/ui'
import { DEAL_STAGES, type DealStage } from '../types'

function Deals() {
  const { deals, companies, users, userById, moveDeal } = useCrm()
  const navigate = useNavigate()
  const [view, setView] = useState<'board' | 'list'>('board')
  const [search, setSearch] = useState('')
  const [ownerFilter, setOwnerFilter] = useState('all')
  const [stageFilter, setStageFilter] = useState('all')
  const [priorityFilter, setPriorityFilter] = useState('all')
  const [companyFilter, setCompanyFilter] = useState('all')
  const [minAmount, setMinAmount] = useState('')

  const filtered = useMemo(
    () =>
      deals.filter((d) => {
        const q = search.toLowerCase()
        const matchesSearch = !q || d.name.toLowerCase().includes(q)
        const matchesOwner = ownerFilter === 'all' || d.ownerId === ownerFilter
        const matchesStage = stageFilter === 'all' || d.stage === stageFilter
        const matchesPriority = priorityFilter === 'all' || d.priority === priorityFilter
        const matchesCompany = companyFilter === 'all' || d.companyId === companyFilter
        const matchesAmount = !minAmount || d.amount >= Number(minAmount)
        return (
          matchesSearch &&
          matchesOwner &&
          matchesStage &&
          matchesPriority &&
          matchesCompany &&
          matchesAmount
        )
      }),
    [deals, search, ownerFilter, stageFilter, priorityFilter, companyFilter, minAmount],
  )

  const hasFilters =
    search ||
    ownerFilter !== 'all' ||
    stageFilter !== 'all' ||
    priorityFilter !== 'all' ||
    companyFilter !== 'all' ||
    minAmount

  function clearFilters() {
    setSearch('')
    setOwnerFilter('all')
    setStageFilter('all')
    setPriorityFilter('all')
    setCompanyFilter('all')
    setMinAmount('')
  }

  return (
    <div className="p-6 h-full flex flex-col">
      <div className="flex items-center gap-3 mb-4">
        <h1 className="text-xl font-semibold text-navy-700">Negocios</h1>
        <div className="ml-auto flex items-center gap-2">
          <div className="flex border border-border-light rounded-full overflow-hidden">
            <button
              onClick={() => setView('board')}
              className={`px-3 py-1.5 text-sm ${view === 'board' ? 'bg-navy-700 text-white' : 'bg-white text-navy-700'}`}
            >
              Panel
            </button>
            <button
              onClick={() => setView('list')}
              className={`px-3 py-1.5 text-sm ${view === 'list' ? 'bg-navy-700 text-white' : 'bg-white text-navy-700'}`}
            >
              Lista
            </button>
          </div>
          <Button variant="primary">Agregar negocios</Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          type="search"
          placeholder="Buscar negocios"
          className="w-64"
        />
        <Select
          value={ownerFilter}
          onChange={setOwnerFilter}
          options={[
            { value: 'all', label: 'Todos los propietarios' },
            ...users.map((u) => ({ value: u.id, label: u.name })),
          ]}
        />
        {view === 'list' && (
          <Select
            value={stageFilter}
            onChange={setStageFilter}
            options={[
              { value: 'all', label: 'Todas las etapas' },
              ...DEAL_STAGES.map((s) => ({ value: s, label: s })),
            ]}
          />
        )}
        <Select
          value={priorityFilter}
          onChange={setPriorityFilter}
          options={[
            { value: 'all', label: 'Todas las prioridades' },
            ...['Baja', 'Media', 'Alta'].map((p) => ({ value: p, label: p })),
          ]}
        />
        <Select
          value={companyFilter}
          onChange={setCompanyFilter}
          options={[
            { value: 'all', label: 'Todas las empresas' },
            ...companies.map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
        <Input
          type="number"
          value={minAmount}
          onChange={(e) => setMinAmount(e.target.value)}
          placeholder="Valor mínimo"
          className="w-36"
        />
        {hasFilters && (
          <button onClick={clearFilters} className="text-sm text-teal-500 hover:text-teal-600">
            Limpiar filtros
          </button>
        )}
      </div>

      {view === 'board' ? (
        <div className="flex-1 overflow-x-auto">
          <div className="flex gap-4 min-w-max pb-2 items-start">
            {DEAL_STAGES.map((stage) => {
              const stageDeals = filtered.filter((d) => d.stage === stage)
              const total = stageDeals.reduce((sum, d) => sum + d.amount, 0)
              return (
                <div
                  key={stage}
                  className="w-72 shrink-0"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const dealId = e.dataTransfer.getData('text/plain')
                    if (dealId) moveDeal(dealId, stage as DealStage)
                  }}
                >
                  <div className="mb-2">
                    <p className="text-sm font-semibold text-navy-700">
                      {stage}{' '}
                      <span className="text-navy-500 font-normal">{stageDeals.length}</span>
                    </p>
                    <p className="text-xs text-navy-500">{cop.format(total)} | Cantidad total</p>
                  </div>
                  <div className="space-y-3 min-h-24">
                    {stageDeals.map((d) => (
                      <div
                        key={d.id}
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData('text/plain', d.id)}
                        onClick={() => navigate(`/deals/${d.id}`)}
                        className="bg-white border border-border-light rounded-lg p-3 cursor-pointer hover:border-border"
                      >
                        <p className="text-teal-500 font-medium text-sm mb-1 leading-snug">
                          {d.name}
                        </p>
                        <p className="text-xs text-navy-500 mb-1">Valor: {cop.format(d.amount)}</p>
                        <p className="text-xs text-navy-500 mb-2">
                          Cierre: {formatDate(d.closeDate)}
                        </p>
                        {d.priority === 'Alta' && (
                          <div className="mb-2">
                            <Badge tone="warning">Prioridad alta</Badge>
                          </div>
                        )}
                        <div className="flex items-center gap-1.5">
                          <Avatar initials={userById(d.ownerId)?.initials ?? '??'} size="sm" />
                          <span className="text-xs text-navy-700">
                            {userById(d.ownerId)?.name}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        <Card className="overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-light text-left text-navy-500">
                <th className="py-2.5 px-3 font-medium">Nombre del negocio</th>
                <th className="py-2.5 px-3 font-medium">Etapa</th>
                <th className="py-2.5 px-3 font-medium">Valor</th>
                <th className="py-2.5 px-3 font-medium">Empresa</th>
                <th className="py-2.5 px-3 font-medium">Fecha de cierre</th>
                <th className="py-2.5 px-3 font-medium">Prioridad</th>
                <th className="py-2.5 px-3 font-medium">Propietario</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((d) => (
                <tr
                  key={d.id}
                  onClick={() => navigate(`/deals/${d.id}`)}
                  className="border-b border-border-light last:border-0 cursor-pointer hover:bg-canvas"
                >
                  <td className="py-2.5 px-3 text-teal-500 font-medium">{d.name}</td>
                  <td className="py-2.5 px-3">
                    <Badge tone={d.stage === 'Cierre ganado' ? 'success' : 'neutral'}>
                      {d.stage}
                    </Badge>
                  </td>
                  <td className="py-2.5 px-3 text-navy-700">{cop.format(d.amount)}</td>
                  <td className="py-2.5 px-3 text-navy-700">
                    {companies.find((c) => c.id === d.companyId)?.name ?? '—'}
                  </td>
                  <td className="py-2.5 px-3 text-navy-700">{formatDate(d.closeDate)}</td>
                  <td className="py-2.5 px-3">
                    <Badge tone={d.priority === 'Alta' ? 'warning' : 'neutral'}>{d.priority}</Badge>
                  </td>
                  <td className="py-2.5 px-3 text-navy-700">{userById(d.ownerId)?.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <p className="text-sm text-navy-500 mt-3">{filtered.length} negocios</p>
    </div>
  )
}

export default Deals

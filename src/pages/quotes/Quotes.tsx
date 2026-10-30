import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { Badge, Button, Card, Input, Select, cop, formatDate } from '../../components/ui'
import { QUOTE_STATUSES, quoteTotals } from '../../types'
import { statusTone } from './QuoteDetail'
import { useRecordSearch } from '../../hooks/useRecordData'

function Quotes() {
  const { quotes, users, userById } = useCrm()
  // Prototipo: opciones de los primeros 200 por nombre (los registros ya no se cargan todos).
  const companies = useRecordSearch('company', '', 200).records
  const deals = useRecordSearch('deal', '', 200).records
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [ownerFilter, setOwnerFilter] = useState('all')
  const [companyFilter, setCompanyFilter] = useState('all')
  const [dealFilter, setDealFilter] = useState('all')

  const filtered = useMemo(
    () =>
      quotes
        .filter((q) => {
          const s = search.toLowerCase()
          const matchesSearch =
            !s || q.title.toLowerCase().includes(s) || q.number.toLowerCase().includes(s)
          const matchesStatus = statusFilter === 'all' || q.status === statusFilter
          const matchesOwner = ownerFilter === 'all' || q.ownerId === ownerFilter
          const matchesCompany = companyFilter === 'all' || q.companyId === companyFilter
          const matchesDeal = dealFilter === 'all' || q.dealId === dealFilter
          return matchesSearch && matchesStatus && matchesOwner && matchesCompany && matchesDeal
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [quotes, search, statusFilter, ownerFilter, companyFilter, dealFilter],
  )

  const hasFilters =
    search ||
    statusFilter !== 'all' ||
    ownerFilter !== 'all' ||
    companyFilter !== 'all' ||
    dealFilter !== 'all'

  function clearFilters() {
    setSearch('')
    setStatusFilter('all')
    setOwnerFilter('all')
    setCompanyFilter('all')
    setDealFilter('all')
  }

  const totalValue = filtered.reduce((sum, q) => sum + quoteTotals(q).total, 0)

  return (
    <div className="p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <h1 className="text-xl font-semibold text-navy-700">Cotizaciones</h1>
        <Button variant="primary" className="ml-auto" onClick={() => navigate('/quotes/new')}>
          Crear cotización
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          type="search"
          aria-label="Buscar cotizaciones"
          placeholder="Buscar por título o número"
          className="w-full sm:w-60"
        />
        <Select
          aria-label="Estado"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: 'all', label: 'Todos los estados' },
            ...QUOTE_STATUSES.map((s) => ({ value: s, label: s })),
          ]}
        />
        <Select
          aria-label="Propietario"
          value={ownerFilter}
          onChange={setOwnerFilter}
          options={[
            { value: 'all', label: 'Todos los propietarios' },
            ...users.map((u) => ({ value: u.id, label: u.name })),
          ]}
        />
        <Select
          aria-label="Empresa"
          value={companyFilter}
          onChange={setCompanyFilter}
          options={[
            { value: 'all', label: 'Todas las empresas' },
            ...companies.map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
        <Select
          aria-label="Negocio"
          value={dealFilter}
          onChange={setDealFilter}
          options={[
            { value: 'all', label: 'Todos los negocios' },
            ...deals.map((d) => ({ value: d.id, label: d.name })),
          ]}
        />
        {hasFilters && (
          <button onClick={clearFilters} className="text-sm text-link-500 hover:text-link-600">
            Limpiar filtros
          </button>
        )}
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm min-w-[640px]">
          <thead>
            <tr className="border-b border-border-light text-left text-navy-500">
              <th className="py-2.5 px-3 font-medium">Número</th>
              <th className="py-2.5 px-3 font-medium">Título</th>
              <th className="py-2.5 px-3 font-medium">Negocio</th>
              <th className="py-2.5 px-3 font-medium">Empresa</th>
              <th className="py-2.5 px-3 font-medium">Estado</th>
              <th className="py-2.5 px-3 font-medium text-right">Total</th>
              <th className="py-2.5 px-3 font-medium">Vence</th>
              <th className="py-2.5 px-3 font-medium">Propietario</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((q) => (
              <tr
                key={q.id}
                onClick={() => navigate(`/quotes/${q.id}`)}
                className="border-b border-border-light last:border-0 cursor-pointer hover:bg-canvas"
              >
                <td className="py-2.5 px-3 text-navy-700 font-medium">{q.number}</td>
                <td className="py-2.5 px-3 text-link-500 font-medium">{q.title}</td>
                <td className="py-2.5 px-3 text-navy-700">
                  {deals.find((d) => d.id === q.dealId)?.name ?? '—'}
                </td>
                <td className="py-2.5 px-3 text-navy-700">
                  {companies.find((c) => c.id === q.companyId)?.name ?? '—'}
                </td>
                <td className="py-2.5 px-3">
                  <Badge tone={statusTone[q.status]}>{q.status}</Badge>
                </td>
                <td className="py-2.5 px-3 text-right text-navy-700">
                  {cop.format(quoteTotals(q).total)}
                </td>
                <td className="py-2.5 px-3 text-navy-700">{formatDate(q.expiresAt)}</td>
                <td className="py-2.5 px-3 text-navy-700">{userById(q.ownerId)?.name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <p className="text-sm text-navy-500 mt-3">
        {filtered.length} cotizaciones · {cop.format(totalValue)} en total
      </p>
    </div>
  )
}

export default Quotes

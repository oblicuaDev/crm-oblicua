import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { Avatar, Badge, Button, Card, Input, Select, formatDate } from '../components/ui'

function Companies() {
  const { companies, contacts, deals, users, userById } = useCrm()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [ownerFilter, setOwnerFilter] = useState('all')
  const [industryFilter, setIndustryFilter] = useState('all')
  const [cityFilter, setCityFilter] = useState('all')
  const [stageFilter, setStageFilter] = useState('all')

  const industries = useMemo(
    () => Array.from(new Set(companies.map((c) => c.industry))).sort(),
    [companies],
  )
  const cities = useMemo(
    () => Array.from(new Set(companies.map((c) => c.city))).sort(),
    [companies],
  )

  const filtered = useMemo(
    () =>
      companies.filter((c) => {
        const q = search.toLowerCase()
        const matchesSearch = !q || c.name.toLowerCase().includes(q) || c.domain.includes(q)
        const matchesOwner = ownerFilter === 'all' || c.ownerId === ownerFilter
        const matchesIndustry = industryFilter === 'all' || c.industry === industryFilter
        const matchesCity = cityFilter === 'all' || c.city === cityFilter
        const matchesStage = stageFilter === 'all' || c.lifecycleStage === stageFilter
        return matchesSearch && matchesOwner && matchesIndustry && matchesCity && matchesStage
      }),
    [companies, search, ownerFilter, industryFilter, cityFilter, stageFilter],
  )

  const hasFilters =
    search || ownerFilter !== 'all' || industryFilter !== 'all' || cityFilter !== 'all' || stageFilter !== 'all'

  function clearFilters() {
    setSearch('')
    setOwnerFilter('all')
    setIndustryFilter('all')
    setCityFilter('all')
    setStageFilter('all')
  }

  return (
    <div className="p-6">
      <div className="flex items-center gap-3 mb-4">
        <h1 className="text-xl font-semibold text-navy-700">Empresas</h1>
        <Button variant="primary" className="ml-auto">
          Agregar empresas
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          type="search"
          placeholder="Buscar empresas"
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
        <Select
          value={industryFilter}
          onChange={setIndustryFilter}
          options={[
            { value: 'all', label: 'Todas las industrias' },
            ...industries.map((i) => ({ value: i, label: i })),
          ]}
        />
        <Select
          value={cityFilter}
          onChange={setCityFilter}
          options={[
            { value: 'all', label: 'Todas las ciudades' },
            ...cities.map((c) => ({ value: c, label: c })),
          ]}
        />
        <Select
          value={stageFilter}
          onChange={setStageFilter}
          options={[
            { value: 'all', label: 'Todas las etapas' },
            ...['Suscriptor', 'Lead', 'Lead calificado por ventas', 'Oportunidad', 'Cliente'].map(
              (s) => ({ value: s, label: s }),
            ),
          ]}
        />
        {hasFilters && (
          <button onClick={clearFilters} className="text-sm text-teal-500 hover:text-teal-600">
            Limpiar filtros
          </button>
        )}
      </div>

      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border-light text-left text-navy-500">
              <th className="py-2.5 px-3 font-medium">Nombre</th>
              <th className="py-2.5 px-3 font-medium">Dominio</th>
              <th className="py-2.5 px-3 font-medium">Industria</th>
              <th className="py-2.5 px-3 font-medium">Ciudad</th>
              <th className="py-2.5 px-3 font-medium">Contactos</th>
              <th className="py-2.5 px-3 font-medium">Negocios</th>
              <th className="py-2.5 px-3 font-medium">Etapa</th>
              <th className="py-2.5 px-3 font-medium">Propietario</th>
              <th className="py-2.5 px-3 font-medium">Creado</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((c) => (
              <tr
                key={c.id}
                onClick={() => navigate(`/companies/${c.id}`)}
                className="border-b border-border-light last:border-0 cursor-pointer hover:bg-canvas"
              >
                <td className="py-2.5 px-3">
                  <div className="flex items-center gap-2">
                    <Avatar initials={c.name.slice(0, 2).toUpperCase()} size="md" />
                    <span className="text-teal-500 font-medium">{c.name}</span>
                  </div>
                </td>
                <td className="py-2.5 px-3 text-navy-700">{c.domain}</td>
                <td className="py-2.5 px-3 text-navy-700">{c.industry}</td>
                <td className="py-2.5 px-3 text-navy-700">{c.city}</td>
                <td className="py-2.5 px-3 text-navy-700">
                  {contacts.filter((x) => x.companyId === c.id).length}
                </td>
                <td className="py-2.5 px-3 text-navy-700">
                  {deals.filter((x) => x.companyId === c.id).length}
                </td>
                <td className="py-2.5 px-3">
                  <Badge tone="info">{c.lifecycleStage}</Badge>
                </td>
                <td className="py-2.5 px-3 text-navy-700">{userById(c.ownerId)?.name}</td>
                <td className="py-2.5 px-3 text-navy-500">{formatDate(c.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <p className="text-sm text-navy-500 mt-3">{filtered.length} empresas</p>
    </div>
  )
}

export default Companies

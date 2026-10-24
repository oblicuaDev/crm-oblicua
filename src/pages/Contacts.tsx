import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { Avatar, Badge, Button, Card, Input, Select, formatDate } from '../components/ui'

function Contacts() {
  const { contacts, companies, users, userById } = useCrm()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [ownerFilter, setOwnerFilter] = useState('all')
  const [stageFilter, setStageFilter] = useState('all')
  const [leadStatusFilter, setLeadStatusFilter] = useState('all')
  const [companyFilter, setCompanyFilter] = useState('all')

  const filtered = useMemo(
    () =>
      contacts.filter((c) => {
        const q = search.toLowerCase()
        const matchesSearch =
          !q ||
          `${c.firstName} ${c.lastName}`.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          c.phone.includes(q)
        const matchesOwner = ownerFilter === 'all' || c.ownerId === ownerFilter
        const matchesStage = stageFilter === 'all' || c.lifecycleStage === stageFilter
        const matchesLeadStatus = leadStatusFilter === 'all' || c.leadStatus === leadStatusFilter
        const matchesCompany = companyFilter === 'all' || c.companyId === companyFilter
        return matchesSearch && matchesOwner && matchesStage && matchesLeadStatus && matchesCompany
      }),
    [contacts, search, ownerFilter, stageFilter, leadStatusFilter, companyFilter],
  )

  const hasFilters =
    search ||
    ownerFilter !== 'all' ||
    stageFilter !== 'all' ||
    leadStatusFilter !== 'all' ||
    companyFilter !== 'all'

  function clearFilters() {
    setSearch('')
    setOwnerFilter('all')
    setStageFilter('all')
    setLeadStatusFilter('all')
    setCompanyFilter('all')
  }

  return (
    <div className="p-6">
      <div className="flex items-center gap-3 mb-4">
        <h1 className="text-xl font-semibold text-navy-700">Contactos</h1>
        <Button variant="primary" className="ml-auto">
          Agregar contactos
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar contactos"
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
          value={stageFilter}
          onChange={setStageFilter}
          options={[
            { value: 'all', label: 'Todas las etapas' },
            ...['Suscriptor', 'Lead', 'Lead calificado por ventas', 'Oportunidad', 'Cliente'].map(
              (s) => ({ value: s, label: s }),
            ),
          ]}
        />
        <Select
          value={leadStatusFilter}
          onChange={setLeadStatusFilter}
          options={[
            { value: 'all', label: 'Todos los estados del lead' },
            ...['Nuevo', 'En proceso', 'Conectado', 'Abierto', 'Sin interés'].map((s) => ({
              value: s,
              label: s,
            })),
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
              <th className="py-2.5 px-3 font-medium">Correo</th>
              <th className="py-2.5 px-3 font-medium">Teléfono</th>
              <th className="py-2.5 px-3 font-medium">Empresa</th>
              <th className="py-2.5 px-3 font-medium">Etapa</th>
              <th className="py-2.5 px-3 font-medium">Propietario</th>
              <th className="py-2.5 px-3 font-medium">Creado</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((c) => (
              <tr
                key={c.id}
                onClick={() => navigate(`/contacts/${c.id}`)}
                className="border-b border-border-light last:border-0 cursor-pointer hover:bg-canvas"
              >
                <td className="py-2.5 px-3">
                  <div className="flex items-center gap-2">
                    <Avatar initials={`${c.firstName[0]}${c.lastName[0]}`} size="md" />
                    <span className="text-teal-500 font-medium">
                      {c.firstName} {c.lastName}
                    </span>
                  </div>
                </td>
                <td className="py-2.5 px-3 text-navy-700">{c.email}</td>
                <td className="py-2.5 px-3 text-navy-700">{c.phone}</td>
                <td className="py-2.5 px-3 text-navy-700">
                  {companies.find((co) => co.id === c.companyId)?.name ?? '—'}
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
      <p className="text-sm text-navy-500 mt-3">{filtered.length} contactos</p>
    </div>
  )
}

export default Contacts

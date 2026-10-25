import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import NewContactModal from '../components/NewContactModal'
import { Avatar, Button, Card, Input, Select, formatDate } from '../components/ui'
import type { CustomField } from '../types'

function optionsFor(field: CustomField) {
  const values = field.type === 'checkbox' ? ['true', 'false'] : field.options ?? []
  return [{ value: '', label: `Todos: ${field.label}` }, ...values.map((value) => ({
    value, label: field.type === 'checkbox' ? (value === 'true' ? 'Sí' : 'No') : value,
  }))]
}

export default function Contacts() {
  const { contacts, contactLoading, contactError, fieldsFor, valuesFor } = useCrm()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<Record<string, string>>({})
  const [groups, setGroups] = useState<Record<string, 'all' | 'any'>>({})
  const [showMore, setShowMore] = useState(false)
  const [creating, setCreating] = useState(false)
  const closedFields = fieldsFor('contact').filter((field) => field.type === 'select' || field.type === 'checkbox')
  const inlineFields = closedFields.slice(0, 5)
  const extraFields = closedFields.slice(5)
  const activeCount = Object.values(filters).filter(Boolean).length
  function setFilter(key: string, value: string) { setFilters((previous) => ({ ...previous, [key]: value })) }
  const filtered = useMemo(() => contacts.filter((contact) => {
    const query = search.trim().toLocaleLowerCase('es-CO')
    if (query && ![contact.firstName, contact.lastName, contact.email, contact.phone].join(' ').toLocaleLowerCase('es-CO').includes(query)) return false
    const values = valuesFor('contact', contact.id)
    const first = inlineFields.filter((field) => filters[field.key])
    const extra = extraFields.filter((field) => filters[field.key])
    const all = extra.filter((field) => groups[field.key] !== 'any')
    const any = extra.filter((field) => groups[field.key] === 'any')
    return first.every((field) => values[field.key] === filters[field.key]) &&
      all.every((field) => values[field.key] === filters[field.key]) &&
      (any.length === 0 || any.some((field) => values[field.key] === filters[field.key]))
  }), [contacts, search, filters, groups, inlineFields, extraFields, valuesFor])

  return <div className="p-6 max-w-[1500px] mx-auto">
    <div className="flex items-center gap-3 mb-5"><div>
      <h1 className="text-xl font-semibold text-navy-700">Contactos</h1>
      <p className="text-sm text-navy-500 mt-0.5">Personas vinculadas a tu empresa.</p>
    </div><Button variant="primary" className="ml-auto" onClick={() => setCreating(true)}>Agregar contacto</Button></div>
    <div className="flex flex-wrap items-center gap-2 mb-4">
      <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nombre, correo o teléfono" aria-label="Buscar contactos" className="w-72" />
      {inlineFields.map((field) => <Select key={field.id} value={filters[field.key] ?? ''} onChange={(value) => setFilter(field.key, value)} options={optionsFor(field)} />)}
      {extraFields.length > 0 && <Button onClick={() => setShowMore(true)}>Más filtros{activeCount ? ` (${activeCount})` : ''}</Button>}
      {(activeCount > 0 || search) && <button onClick={() => { setSearch(''); setFilters({}) }} className="text-sm text-teal-500 hover:text-teal-600">Limpiar filtros</button>}
    </div>
    {contactError && <p role="alert" className="mb-4 rounded-md bg-orange-600/10 px-4 py-3 text-sm text-orange-600">{contactError}</p>}
    <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[650px]">
      <thead><tr className="border-b border-border-light text-left text-navy-500">
        <th className="py-3 px-4 font-medium">Nombre</th><th className="py-3 px-4 font-medium">Correo electrónico</th>
        <th className="py-3 px-4 font-medium">Número telefónico</th><th className="py-3 px-4 font-medium">Creado</th>
      </tr></thead><tbody>{filtered.map((contact) => <tr key={contact.id} onClick={() => navigate(`/contacts/${contact.id}`)} className="border-b border-border-light last:border-0 cursor-pointer hover:bg-canvas">
        <td className="py-3 px-4"><div className="flex items-center gap-2"><Avatar initials={`${contact.firstName[0] ?? ''}${contact.lastName[0] ?? ''}`} size="md" /><span className="font-medium text-teal-500">{contact.firstName} {contact.lastName}</span></div></td>
        <td className="py-3 px-4 text-navy-700">{contact.email}</td><td className="py-3 px-4 text-navy-700">{contact.phone}</td>
        <td className="py-3 px-4 text-navy-500">{formatDate(contact.createdAt)}</td>
      </tr>)}</tbody></table>
      {!contactLoading && filtered.length === 0 && <p className="p-8 text-center text-sm text-navy-500">{contacts.length === 0 ? 'Aún no hay contactos. Agrega el primero para comenzar.' : 'No hay contactos que coincidan con los filtros.'}</p>}
      {contactLoading && <p className="p-8 text-center text-sm text-navy-500">Cargando contactos…</p>}
    </Card><p className="text-sm text-navy-500 mt-3">{filtered.length} contactos</p>
    {showMore && <div className="fixed inset-0 z-40 flex justify-end bg-navy-900/35" onClick={() => setShowMore(false)}>
      <aside className="w-full max-w-sm h-full bg-white shadow-xl p-5 overflow-y-auto" aria-label="Filtros avanzados" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 mb-5"><div><h2 className="font-semibold text-navy-700">Filtros de contactos</h2><p className="text-xs text-navy-500 mt-1">Agrupa campos con «Y» para exigir todos, o con «O» para aceptar cualquiera.</p></div><button onClick={() => setShowMore(false)} aria-label="Cerrar filtros" className="text-xl text-navy-500">×</button></div>
        <div className="space-y-4">{extraFields.map((field) => <div key={field.id} className="rounded-lg border border-border-light p-3 space-y-2">
          <label className="block text-sm font-medium text-navy-700">{field.label}</label>
          <Select value={filters[field.key] ?? ''} onChange={(value) => setFilter(field.key, value)} options={optionsFor(field)} className="w-full" />
          <Select value={groups[field.key] ?? 'all'} onChange={(value) => setGroups((previous) => ({ ...previous, [field.key]: value as 'all' | 'any' }))} options={[{ value: 'all', label: 'Grupo Y · debe coincidir' }, { value: 'any', label: 'Grupo O · cualquiera' }]} className="w-full" />
        </div>)}</div><Button variant="primary" className="w-full mt-6" onClick={() => setShowMore(false)}>Ver {filtered.length} contactos</Button>
      </aside>
    </div>}
    <NewContactModal open={creating} onClose={() => setCreating(false)} />
  </div>
}

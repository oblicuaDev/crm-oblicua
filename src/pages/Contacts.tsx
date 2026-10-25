import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import NewContactDrawer from '../components/NewContactDrawer'
import ImportContactsModal from '../components/ImportContactsModal'
import ContactPreviewDrawer from '../components/ContactPreviewDrawer'
import ContactOwnerSelect from '../components/ContactOwnerSelect'
import { Avatar, Button, Card, Input, Select, SortableHeader, formatDateTime, type SortState } from '../components/ui'
import type { CustomField } from '../types'

function optionsFor(field: CustomField) {
  const values = field.type === 'checkbox' ? ['true', 'false'] : field.options ?? []
  return [{ value: '', label: 'Todos' }, ...values.map((value) => ({
    value, label: field.type === 'checkbox' ? (value === 'true' ? 'Sí' : 'No') : value,
  }))]
}

type ContactSortKey = 'name' | 'email' | 'phone' | 'owner' | 'createdAt'

const PAGE_SIZE = 50
/** Campos cerrados que caben en la fila de filtros; el resto va a «Más filtros». */
const MAX_INLINE_FILTERS = 6

/** Números de página visibles: primera, última y vecinas de la actual, con huecos (null). */
function pageWindow(current: number, total: number): (number | null)[] {
  const pages = new Set([1, total, current - 1, current, current + 1].filter((n) => n >= 1 && n <= total))
  const sorted = [...pages].sort((a, b) => a - b)
  return sorted.flatMap((n, i) => (i > 0 && n - sorted[i - 1] > 1 ? [null, n] : [n]))
}

export default function Contacts() {
  const { contacts, users, contactLoading, contactError, fieldsFor, valuesFor } = useCrm()
  // Por defecto: más recientes primero.
  const [sort, setSort] = useState<SortState<ContactSortKey>>({ key: 'createdAt', direction: 'desc' })
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<Record<string, string>>({})
  const [groups, setGroups] = useState<Record<string, 'all' | 'any'>>({})
  const [showMore, setShowMore] = useState(false)
  // La fila de filtros está oculta hasta que se pulsa «Filtros».
  const [showFilters, setShowFilters] = useState(false)
  const [ownerFilter, setOwnerFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [creating, setCreating] = useState(false)
  const [addMenu, setAddMenu] = useState(false)
  const [importing, setImporting] = useState(false)
  const closedFields = fieldsFor('contact').filter((field) => field.type === 'select' || field.type === 'checkbox')
  const inlineFields = closedFields.slice(0, MAX_INLINE_FILTERS)
  const extraFields = closedFields.slice(MAX_INLINE_FILTERS)
  const activeCount = Object.values(filters).filter(Boolean).length + [ownerFilter, dateFrom, dateTo].filter(Boolean).length
  const [page, setPage] = useState(1)
  // Cualquier cambio de búsqueda o filtros vuelve a la primera página.
  const filterSignature = JSON.stringify([search, filters, groups, sort, ownerFilter, dateFrom, dateTo])
  const [lastSignature, setLastSignature] = useState(filterSignature)
  if (filterSignature !== lastSignature) { setLastSignature(filterSignature); setPage(1) }
  function setFilter(key: string, value: string) { setFilters((previous) => ({ ...previous, [key]: value })) }
  const filtered = useMemo(() => contacts.filter((contact) => {
    const query = search.trim().toLocaleLowerCase('es-CO')
    if (query && ![contact.firstName, contact.lastName, contact.email, contact.phone].join(' ').toLocaleLowerCase('es-CO').includes(query)) return false
    if (ownerFilter && contact.ownerId !== ownerFilter) return false
    // Rango inclusivo en la hora local del usuario.
    const created = new Date(contact.createdAt).getTime()
    if (dateFrom && created < new Date(`${dateFrom}T00:00:00`).getTime()) return false
    if (dateTo && created > new Date(`${dateTo}T23:59:59.999`).getTime()) return false
    const values = valuesFor('contact', contact.id)
    const first = inlineFields.filter((field) => filters[field.key])
    const extra = extraFields.filter((field) => filters[field.key])
    const all = extra.filter((field) => groups[field.key] !== 'any')
    const any = extra.filter((field) => groups[field.key] === 'any')
    return first.every((field) => values[field.key] === filters[field.key]) &&
      all.every((field) => values[field.key] === filters[field.key]) &&
      (any.length === 0 || any.some((field) => values[field.key] === filters[field.key]))
  }), [contacts, search, filters, groups, inlineFields, extraFields, valuesFor, ownerFilter, dateFrom, dateTo])

  function clearFilters() {
    setSearch('')
    setFilters({})
    setOwnerFilter('')
    setDateFrom('')
    setDateTo('')
  }

  const sorted = useMemo(() => {
    const ownerName = (id: string) => users.find((user) => user.id === id)?.name ?? ''
    const valueOf = (contact: (typeof filtered)[number]): string => {
      switch (sort.key) {
        case 'name': return `${contact.firstName} ${contact.lastName}`
        case 'email': return contact.email
        case 'phone': return contact.phone
        case 'owner': return ownerName(contact.ownerId)
        default: return contact.createdAt
      }
    }
    const factor = sort.direction === 'asc' ? 1 : -1
    // Fechas ISO se comparan como texto; el resto con reglas de idioma español.
    return [...filtered].sort((a, b) => factor * (sort.key === 'createdAt'
      ? valueOf(a).localeCompare(valueOf(b))
      : valueOf(a).localeCompare(valueOf(b), 'es-CO', { sensitivity: 'base', numeric: true })))
  }, [filtered, sort, users])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const firstIndex = (currentPage - 1) * PAGE_SIZE
  const pageRows = sorted.slice(firstIndex, firstIndex + PAGE_SIZE)
  const pageNumbers = pageWindow(currentPage, totalPages)

  return <div className="p-6 max-w-[1500px] mx-auto">
    <div className="flex items-center gap-3 mb-5"><div>
      <h1 className="text-xl font-semibold text-navy-700">Contactos</h1>
      <p className="text-sm text-navy-500 mt-0.5">Personas vinculadas a tu empresa.</p>
    </div><div className="ml-auto relative">
      <Button variant="primary" onClick={() => setAddMenu((v) => !v)} aria-haspopup="menu" aria-expanded={addMenu}>Agregar contactos ▾</Button>
      {addMenu && <>
        <div className="fixed inset-0 z-10" onClick={() => setAddMenu(false)} />
        <div role="menu" className="absolute right-0 top-11 z-20 w-48 bg-white border border-border-light rounded-lg shadow-lg py-1">
          <button role="menuitem" type="button" onClick={() => { setAddMenu(false); setCreating(true) }} className="w-full text-left px-4 py-2 text-sm text-navy-700 hover:bg-canvas">Crear nuevo</button>
          <button role="menuitem" type="button" onClick={() => { setAddMenu(false); setImporting(true) }} className="w-full text-left px-4 py-2 text-sm text-navy-700 hover:bg-canvas">Importar</button>
        </div>
      </>}
    </div></div>
    <div className="flex flex-wrap items-center gap-2 mb-3">
      <Input value={search} type="search" onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nombre, correo o teléfono" aria-label="Buscar contactos" className="w-72" />
      <Button onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters} aria-controls="contact-filters"
        className={showFilters || activeCount ? '!border-teal-500 !text-teal-600' : ''}>
        ⚲ Filtros{activeCount ? ` (${activeCount})` : ''}
      </Button>
      {(activeCount > 0 || search) && <button onClick={clearFilters} className="text-sm text-teal-500 hover:text-teal-600">Limpiar filtros</button>}
    </div>
    {showFilters && <div id="contact-filters" className="flex flex-wrap items-end gap-3 mb-4 rounded-lg border border-border-light p-3">
      <label className="text-xs font-medium text-navy-500">Propietario del contacto
        <Select value={ownerFilter} onChange={setOwnerFilter} className="mt-1 block min-w-48"
          options={[{ value: '', label: 'Todos' }, ...users.map((user) => ({ value: user.id, label: user.name }))]} />
      </label>
      <fieldset className="text-xs font-medium text-navy-500">
        <legend>Fecha de creación</legend>
        <div className="mt-1 flex items-center gap-1.5">
          <Input type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => setDateFrom(event.target.value)} aria-label="Desde" className="w-40" />
          <span className="text-navy-500 font-normal">a</span>
          <Input type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => setDateTo(event.target.value)} aria-label="Hasta" className="w-40" />
        </div>
      </fieldset>
      {inlineFields.map((field) => <label key={field.id} className="text-xs font-medium text-navy-500">{field.label}
        <Select value={filters[field.key] ?? ''} onChange={(value) => setFilter(field.key, value)} options={optionsFor(field)} className="mt-1 block min-w-40" />
      </label>)}
      {extraFields.length > 0 && <Button onClick={() => setShowMore(true)}>Más filtros</Button>}
    </div>}
    {contactError && <p role="alert" className="mb-4 rounded-md bg-orange-600/10 px-4 py-3 text-sm text-orange-600">{contactError}</p>}
    <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[650px]">
      <thead><tr className="border-b border-border-light text-left text-navy-500">
        <SortableHeader label="Nombre" column="name" sort={sort} onSort={setSort} />
        <SortableHeader label="Correo electrónico" column="email" sort={sort} onSort={setSort} />
        <SortableHeader label="Número telefónico" column="phone" sort={sort} onSort={setSort} />
        <SortableHeader label="Propietario" column="owner" sort={sort} onSort={setSort} />
        <SortableHeader label="Fecha de creación" column="createdAt" sort={sort} onSort={setSort} />
      </tr></thead><tbody>{pageRows.map((contact) => <tr key={contact.id} className={`group border-b border-border-light last:border-0 hover:bg-canvas ${previewId === contact.id ? 'bg-canvas' : ''}`}>
        <td className="py-3 px-4"><div className="flex items-center gap-2">
          <Avatar initials={`${contact.firstName[0] ?? ''}${contact.lastName[0] ?? ''}`} size="md" />
          <Link to={`/contacts/${contact.id}`} className="font-medium text-teal-500 hover:text-teal-600 hover:underline">{contact.firstName} {contact.lastName}</Link>
          <button type="button" onClick={() => setPreviewId(contact.id)} title="Vista previa" aria-label={`Vista previa de ${contact.firstName} ${contact.lastName}`}
            className="ml-1 rounded-full border border-border-light bg-white px-1.5 py-0.5 text-xs text-navy-500 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-navy-700 transition-opacity">
            Vista previa
          </button>
        </div></td>
        <td className="py-3 px-4 text-navy-700">{contact.email}</td><td className="py-3 px-4 text-navy-700">{contact.phone}</td>
        <td className="py-2 px-4"><ContactOwnerSelect contactId={contact.id} /></td>
        <td className="py-3 px-4 text-navy-500">{formatDateTime(contact.createdAt)}</td>
      </tr>)}</tbody></table>
      {!contactLoading && filtered.length === 0 && <p className="p-8 text-center text-sm text-navy-500">{contacts.length === 0 ? 'Aún no hay contactos. Agrega el primero para comenzar.' : 'No hay contactos que coincidan con los filtros.'}</p>}
      {contactLoading && <p className="p-8 text-center text-sm text-navy-500">Cargando contactos…</p>}
    </Card>
    <div className="flex flex-wrap items-center gap-3 mt-3 text-sm text-navy-500">
      <p>{filtered.length === 0 ? '0 contactos' : `${firstIndex + 1}–${firstIndex + pageRows.length} de ${filtered.length} contactos`}</p>
      {totalPages > 1 && <nav aria-label="Paginación de contactos" className="ml-auto flex items-center gap-1">
        <Button size="sm" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>‹ Anterior</Button>
        {pageNumbers.map((number, index) => number === null
          ? <span key={`gap-${index}`} className="px-1">…</span>
          : <button key={number} type="button" onClick={() => setPage(number)} aria-current={number === currentPage ? 'page' : undefined}
            className={`min-w-8 h-8 px-2 rounded-full text-sm ${number === currentPage ? 'bg-navy-700 text-white' : 'text-navy-700 hover:bg-white border border-transparent hover:border-border-light'}`}>{number}</button>)}
        <Button size="sm" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>Siguiente ›</Button>
      </nav>}
    </div>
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
    <NewContactDrawer open={creating} onClose={() => setCreating(false)} />
    <ImportContactsModal open={importing} onClose={() => setImporting(false)} />
    <ContactPreviewDrawer contactId={previewId} onClose={() => setPreviewId(null)} />
  </div>
}

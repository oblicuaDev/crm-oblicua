import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { Button, Card, Input, Select, SortableHeader, type SortState } from '../ui'
import type { CustomField } from '../../types'

/** Registro mínimo que puede listarse: contactos, empresas… */
export type ListRecord = { id: string; ownerId: string; createdAt: string }

export type ListColumn<T> = {
  key: string
  label: string
  /** Valor para ordenar; las columnas sin él no se pueden ordenar. */
  sortValue?: (record: T) => string
  render: (record: T, tools: { openPreview: () => void }) => ReactNode
  className?: string
}

const PAGE_SIZE = 50
/** Campos cerrados que caben en la fila de filtros; el resto va a «Más filtros». */
const MAX_INLINE_FILTERS = 6

function optionsFor(field: CustomField) {
  const values = field.type === 'checkbox' ? ['true', 'false'] : field.options ?? []
  return [{ value: '', label: 'Todos' }, ...values.map((value) => ({
    value, label: field.type === 'checkbox' ? (value === 'true' ? 'Sí' : 'No') : value,
  }))]
}

/** Números de página visibles: primera, última y vecinas de la actual, con huecos (null). */
function pageWindow(current: number, total: number): (number | null)[] {
  const pages = new Set([1, total, current - 1, current, current + 1].filter((n) => n >= 1 && n <= total))
  const sorted = [...pages].sort((a, b) => a - b)
  return sorted.flatMap((n, i) => (i > 0 && n - sorted[i - 1] > 1 ? [null, n] : [n]))
}

const normalize = (value: string) => value.toLocaleLowerCase('es-CO').normalize('NFD').replace(/[̀-ͯ]/g, '')

/**
 * Vista de lista común a todos los objetos: búsqueda, fila de filtros
 * (propietario, fecha de creación y campos cerrados), orden por columnas,
 * paginación de 50, menú «Agregar» (crear/importar) y vista previa.
 */
export default function RecordListPage<T extends ListRecord>({
  objectType, title, subtitle, plural, addLabel, ownerLabel, records, loading, error,
  searchPlaceholder, searchText, columns, emptyMessage, renderCreate, renderImport, renderPreview,
  toolbarExtra, alternateView,
}: {
  objectType: 'contact' | 'company' | 'deal'
  title: string
  subtitle: string
  /** «contactos», «empresas»: para contadores y mensajes. */
  plural: string
  addLabel: string
  ownerLabel: string
  records: T[]
  loading: boolean
  error: string
  searchPlaceholder: string
  searchText: (record: T) => string
  columns: ListColumn<T>[]
  emptyMessage: string
  renderCreate: (open: boolean, onClose: () => void) => ReactNode
  renderImport: (open: boolean, onClose: () => void) => ReactNode
  renderPreview: (id: string | null, onClose: () => void) => ReactNode
  /** Controles adicionales junto a «Filtros» (p. ej. selector de pipeline). */
  toolbarExtra?: ReactNode
  /** Vista alternativa (p. ej. tablero) sobre los registros ya filtrados; reemplaza la tabla. */
  alternateView?: (records: T[], openPreview: (id: string) => void) => ReactNode
}) {
  const { users, fieldsFor, valuesFor } = useCrm()
  // Por defecto: más recientes primero.
  const [sort, setSort] = useState<SortState<string>>({ key: 'createdAt', direction: 'desc' })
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
  const closedFields = fieldsFor(objectType).filter((field) => field.type === 'select' || field.type === 'checkbox')
  const inlineFields = closedFields.slice(0, MAX_INLINE_FILTERS)
  const extraFields = closedFields.slice(MAX_INLINE_FILTERS)
  const activeCount = Object.values(filters).filter(Boolean).length + [ownerFilter, dateFrom, dateTo].filter(Boolean).length
  const [page, setPage] = useState(1)
  // Cualquier cambio de búsqueda, filtros u orden vuelve a la primera página.
  const filterSignature = JSON.stringify([search, filters, groups, sort, ownerFilter, dateFrom, dateTo])
  const [lastSignature, setLastSignature] = useState(filterSignature)
  if (filterSignature !== lastSignature) { setLastSignature(filterSignature); setPage(1) }
  function setFilter(key: string, value: string) { setFilters((previous) => ({ ...previous, [key]: value })) }

  const filtered = useMemo(() => records.filter((record) => {
    const query = normalize(search.trim())
    if (query && !normalize(searchText(record)).includes(query)) return false
    if (ownerFilter && record.ownerId !== ownerFilter) return false
    // Rango inclusivo en la hora local del usuario.
    const created = new Date(record.createdAt).getTime()
    if (dateFrom && created < new Date(`${dateFrom}T00:00:00`).getTime()) return false
    if (dateTo && created > new Date(`${dateTo}T23:59:59.999`).getTime()) return false
    const values = valuesFor(objectType, record.id)
    const first = inlineFields.filter((field) => filters[field.key])
    const extra = extraFields.filter((field) => filters[field.key])
    const all = extra.filter((field) => groups[field.key] !== 'any')
    const any = extra.filter((field) => groups[field.key] === 'any')
    return first.every((field) => values[field.key] === filters[field.key]) &&
      all.every((field) => values[field.key] === filters[field.key]) &&
      (any.length === 0 || any.some((field) => values[field.key] === filters[field.key]))
  }), [records, search, searchText, filters, groups, inlineFields, extraFields, valuesFor, objectType, ownerFilter, dateFrom, dateTo])

  function clearFilters() {
    setSearch('')
    setFilters({})
    setOwnerFilter('')
    setDateFrom('')
    setDateTo('')
  }

  const sorted = useMemo(() => {
    const column = columns.find((item) => item.key === sort.key)
    const valueOf = (record: T) => (sort.key === 'createdAt' ? record.createdAt : column?.sortValue?.(record) ?? '')
    const factor = sort.direction === 'asc' ? 1 : -1
    // Fechas ISO se comparan como texto; el resto con reglas de idioma español.
    return [...filtered].sort((a, b) => factor * (sort.key === 'createdAt'
      ? valueOf(a).localeCompare(valueOf(b))
      : valueOf(a).localeCompare(valueOf(b), 'es-CO', { sensitivity: 'base', numeric: true })))
  }, [filtered, sort, columns])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const firstIndex = (currentPage - 1) * PAGE_SIZE
  const pageRows = sorted.slice(firstIndex, firstIndex + PAGE_SIZE)
  const pageNumbers = pageWindow(currentPage, totalPages)
  const filtersId = `${objectType}-filters`

  return <div className="p-6 max-w-[1500px] mx-auto">
    <div className="flex items-center gap-3 mb-5"><div>
      <h1 className="text-xl font-semibold text-navy-700">{title}</h1>
      <p className="text-sm text-navy-500 mt-0.5">{subtitle}</p>
    </div><div className="ml-auto relative">
      <Button variant="primary" onClick={() => setAddMenu((v) => !v)} aria-haspopup="menu" aria-expanded={addMenu}>{addLabel} ▾</Button>
      {addMenu && <>
        <div className="fixed inset-0 z-10" onClick={() => setAddMenu(false)} />
        <div role="menu" className="absolute right-0 top-11 z-20 w-48 bg-white border border-border-light rounded-lg shadow-lg py-1">
          <button role="menuitem" type="button" onClick={() => { setAddMenu(false); setCreating(true) }} className="w-full text-left px-4 py-2 text-sm text-navy-700 hover:bg-canvas">Crear nuevo</button>
          <button role="menuitem" type="button" onClick={() => { setAddMenu(false); setImporting(true) }} className="w-full text-left px-4 py-2 text-sm text-navy-700 hover:bg-canvas">Importar</button>
        </div>
      </>}
    </div></div>
    <div className="flex flex-wrap items-center gap-2 mb-3">
      <Input value={search} type="search" onChange={(event) => setSearch(event.target.value)} placeholder={searchPlaceholder} aria-label={`Buscar ${plural}`} className="w-72" />
      <Button onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters} aria-controls={filtersId}
        className={showFilters || activeCount ? '!border-teal-500 !text-teal-600' : ''}>
        ⚲ Filtros{activeCount ? ` (${activeCount})` : ''}
      </Button>
      {(activeCount > 0 || search) && <button onClick={clearFilters} className="text-sm text-teal-500 hover:text-teal-600">Limpiar filtros</button>}
      {toolbarExtra && <div className="ml-auto flex items-center gap-2">{toolbarExtra}</div>}
    </div>
    {showFilters && <div id={filtersId} className="flex flex-wrap items-end gap-3 mb-4 rounded-lg border border-border-light p-3">
      <label className="text-xs font-medium text-navy-500">{ownerLabel}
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
    {error && <p role="alert" className="mb-4 rounded-md bg-orange-600/10 px-4 py-3 text-sm text-orange-600">{error}</p>}
    {alternateView ? alternateView(sorted, setPreviewId) : <>
    <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[650px]">
      <thead><tr className="border-b border-border-light text-left text-navy-500">
        {columns.map((column) => column.sortValue || column.key === 'createdAt'
          ? <SortableHeader key={column.key} label={column.label} column={column.key} sort={sort} onSort={setSort} />
          : <th key={column.key} scope="col" className="py-3 px-4 font-medium whitespace-nowrap">{column.label}</th>)}
      </tr></thead><tbody>{pageRows.map((record) => <tr key={record.id} className={`group border-b border-border-light last:border-0 hover:bg-canvas ${previewId === record.id ? 'bg-canvas' : ''}`}>
        {columns.map((column) => <td key={column.key} className={`whitespace-nowrap ${column.className ?? 'py-3 px-4 text-navy-700'}`}>
          {column.render(record, { openPreview: () => setPreviewId(record.id) })}
        </td>)}
      </tr>)}</tbody></table>
      {!loading && filtered.length === 0 && <p className="p-8 text-center text-sm text-navy-500">{records.length === 0 ? emptyMessage : `No hay ${plural} que coincidan con los filtros.`}</p>}
      {loading && <p className="p-8 text-center text-sm text-navy-500">Cargando {plural}…</p>}
    </Card>
    <div className="flex flex-wrap items-center gap-3 mt-3 text-sm text-navy-500">
      <p>{filtered.length === 0 ? `0 ${plural}` : `${firstIndex + 1}–${firstIndex + pageRows.length} de ${filtered.length} ${plural}`}</p>
      {totalPages > 1 && <nav aria-label={`Paginación de ${plural}`} className="ml-auto flex items-center gap-1">
        <Button size="sm" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>‹ Anterior</Button>
        {pageNumbers.map((number, index) => number === null
          ? <span key={`gap-${index}`} className="px-1">…</span>
          : <button key={number} type="button" onClick={() => setPage(number)} aria-current={number === currentPage ? 'page' : undefined}
            className={`min-w-8 h-8 px-2 rounded-full text-sm ${number === currentPage ? 'bg-navy-700 text-white' : 'text-navy-700 hover:bg-white border border-transparent hover:border-border-light'}`}>{number}</button>)}
        <Button size="sm" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>Siguiente ›</Button>
      </nav>}
    </div>
    </>}
    {showMore && <div className="fixed inset-0 z-40 flex justify-end bg-navy-900/35" onClick={() => setShowMore(false)}>
      <aside className="w-full max-w-sm h-full bg-white shadow-xl p-5 overflow-y-auto" aria-label="Filtros avanzados" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 mb-5"><div><h2 className="font-semibold text-navy-700">Filtros de {plural}</h2><p className="text-xs text-navy-500 mt-1">Agrupa campos con «Y» para exigir todos, o con «O» para aceptar cualquiera.</p></div><button onClick={() => setShowMore(false)} aria-label="Cerrar filtros" className="text-xl text-navy-500">×</button></div>
        <div className="space-y-4">{extraFields.map((field) => <div key={field.id} className="rounded-lg border border-border-light p-3 space-y-2">
          <label className="block text-sm font-medium text-navy-700">{field.label}</label>
          <Select value={filters[field.key] ?? ''} onChange={(value) => setFilter(field.key, value)} options={optionsFor(field)} className="w-full" />
          <Select value={groups[field.key] ?? 'all'} onChange={(value) => setGroups((previous) => ({ ...previous, [field.key]: value as 'all' | 'any' }))} options={[{ value: 'all', label: 'Grupo Y · debe coincidir' }, { value: 'any', label: 'Grupo O · cualquiera' }]} className="w-full" />
        </div>)}</div><Button variant="primary" className="w-full mt-6" onClick={() => setShowMore(false)}>Ver {filtered.length} {plural}</Button>
      </aside>
    </div>}
    {renderCreate(creating, () => setCreating(false))}
    {renderImport(importing, () => setImporting(false))}
    {renderPreview(previewId, () => setPreviewId(null))}
  </div>
}

/** Nombre enlazado a la ficha con el botón «Vista previa» al pasar el mouse. */
export function NameCell({ avatar, label, to, onPreview }: {
  avatar: ReactNode
  label: string
  to: string
  onPreview: () => void
}) {
  return <div className="flex items-center gap-2">
    {avatar}
    <Link to={to} className="font-medium text-teal-500 hover:text-teal-600 hover:underline">{label}</Link>
    <button type="button" onClick={onPreview} title="Vista previa" aria-label={`Vista previa de ${label}`}
      className="ml-1 rounded-full border border-border-light bg-white px-1.5 py-0.5 text-xs text-navy-500 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-navy-700 transition-opacity">
      Vista previa
    </button>
  </div>
}

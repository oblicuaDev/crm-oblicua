import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useRecordList } from '../../hooks/useRecordData'
import type { ListQuery, RecordOf } from '../../lib/recordQueries'
import { Button, Card, Drawer, Input, Menu, MenuItem, PageHeader, Select, SortMenu, SortableHeader, TableSkeleton, type SortOption, type SortState } from '../ui'
import { FilterIcon } from '../icons'
import type { CustomField } from '../../types'

export type ListColumn<T> = {
  /** También es la clave de orden que entiende la base (list_records). */
  key: string
  label: string
  sortable?: boolean
  render: (record: T, tools: { openPreview: () => void }) => ReactNode
  className?: string
}

const PAGE_SIZE = 50

type ListTab = 'all' | 'mine'
function readTab(objectType: string): ListTab {
  try { return localStorage.getItem(`crm-${objectType}-tab`) === 'mine' ? 'mine' : 'all' } catch { return 'all' }
}

/** La primera columna (el nombre) queda fija al desplazar la tabla en pantallas angostas. */
const stickyFirst = 'sticky left-0 z-[1] bg-card'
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

/**
 * Vista de lista común a todos los objetos: búsqueda, fila de filtros
 * (propietario, fecha de creación y campos cerrados), orden por columnas,
 * paginación de 50, menú «Agregar» (crear/importar) y vista previa. Todo se
 * resuelve en la base: solo se consulta la página visible.
 */
export default function RecordListPage<O extends 'contact' | 'company' | 'deal'>({
  objectType, title, subtitle, plural, allLabel, mineLabel, addLabel, ownerLabel, baseQuery, error: extraError,
  searchPlaceholder, columns, emptyMessage, renderCreate, renderImport, renderPreview,
  toolbarExtra, alternateView,
}: {
  objectType: O
  title: string
  subtitle: string
  /** «contactos», «empresas»: para contadores y mensajes. */
  plural: string
  /** Pestañas de la vista: «Todos los contactos» y «Mis contactos». */
  allLabel: string
  mineLabel: string
  addLabel: string
  ownerLabel: string
  /** Condiciones fijas de la vista (p. ej. el pipeline elegido). */
  baseQuery?: Pick<ListQuery, 'pipelineId'>
  error?: string
  searchPlaceholder: string
  columns: ListColumn<RecordOf<O>>[]
  emptyMessage: string
  renderCreate: (open: boolean, onClose: () => void) => ReactNode
  renderImport: (open: boolean, onClose: () => void) => ReactNode
  renderPreview: (id: string | null, onClose: () => void) => ReactNode
  /** Controles adicionales junto a «Filtros» (p. ej. selector de pipeline). */
  toolbarExtra?: ReactNode
  /** Vista alternativa (p. ej. tablero) con la misma consulta; reemplaza la tabla. */
  alternateView?: (query: ListQuery, openPreview: (id: string) => void) => ReactNode
}) {
  const { users, fieldsFor, recordOf, currentUser, effectivePermissions } = useCrm()
  const [tab, setTab] = useState<ListTab>(() => readTab(objectType))
  function changeTab(next: ListTab) {
    setTab(next)
    // En «Mis…» el propietario ya es fijo: el filtro no debe quedar activo a escondidas.
    if (next === 'mine') setOwnerFilter('')
    try { localStorage.setItem(`crm-${objectType}-tab`, next) } catch { /* sin almacenamiento */ }
  }
  // Quien solo puede ver lo suyo tampoco ve más en «Todos». currentUser.role agrupa superadmin en admin.
  const onlyOwn = currentUser.role !== 'admin' && effectivePermissions[objectType].viewScope === 'own'
  const fixedOwner = tab === 'mine' || onlyOwn
  // Por defecto: más recientes primero.
  const [sort, setSort] = useState<SortState<string>>({ key: 'createdAt', direction: 'desc' })
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  // La base se consulta cuando se deja de escribir.
  const [debouncedSearch, setDebouncedSearch] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])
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
  const filterSignature = JSON.stringify([tab, debouncedSearch, filters, groups, sort, ownerFilter, dateFrom, dateTo, baseQuery])
  const [lastSignature, setLastSignature] = useState(filterSignature)
  if (filterSignature !== lastSignature) { setLastSignature(filterSignature); setPage(1) }
  function setFilter(key: string, value: string) { setFilters((previous) => ({ ...previous, [key]: value })) }

  // Se compara por contenido (JSON) al consultar, así que no hace falta memorizarla.
  const query: ListQuery = (() => {
    const all: Record<string, string> = {}
    const any: Record<string, string> = {}
    for (const field of closedFields) {
      const value = filters[field.key]
      if (!value) continue
      if (extraFields.includes(field) && groups[field.key] === 'any') any[field.id] = value
      else all[field.id] = value
    }
    return {
      ...baseQuery,
      search: debouncedSearch, ownerId: fixedOwner ? currentUser.id : ownerFilter || undefined,
      // Rango inclusivo en la hora local del usuario.
      from: dateFrom ? new Date(`${dateFrom}T00:00:00`).toISOString() : undefined,
      to: dateTo ? new Date(`${dateTo}T23:59:59.999`).toISOString() : undefined,
      all, any, sort: sort.key, desc: sort.direction === 'desc',
    }
  })()

  function clearFilters() {
    setSearch('')
    setFilters({})
    setOwnerFilter('')
    setDateFrom('')
    setDateTo('')
  }

  const list = useRecordList(objectType, query, (page - 1) * PAGE_SIZE, PAGE_SIZE, !alternateView)
  const loading = list.loading && list.signature !== JSON.stringify(query)
  const error = extraError || list.error
  const totalPages = Math.max(1, Math.ceil(list.total / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const pageRows = list.ids.map((id) => recordOf(objectType, id)).filter((record): record is RecordOf<O> => Boolean(record))
  const hasQuery = Boolean(debouncedSearch) || activeCount > 0
  const filtersId = `${objectType}-filters`
  const sortOptions = columns.filter((column) => column.sortable || column.key === 'createdAt').map((column): SortOption<string> => ({
    value: column.key, label: column.label,
    kind: column.key.endsWith('At') ? 'date' : column.key === 'amount' ? 'number' : 'text',
  }))

  return <div className="p-4 sm:p-6 max-w-[1500px] mx-auto">
    <PageHeader title={title} subtitle={subtitle} actions={<div className="relative">
      <Button variant="primary" onClick={() => setAddMenu((v) => !v)} aria-haspopup="menu" aria-expanded={addMenu}>{addLabel} ▾</Button>
      <Menu open={addMenu} onClose={() => setAddMenu(false)} className="right-0 top-11 w-48">
        <MenuItem onClick={() => { setAddMenu(false); setCreating(true) }}>Crear nuevo</MenuItem>
        <MenuItem onClick={() => { setAddMenu(false); setImporting(true) }}>Importar</MenuItem>
      </Menu>
    </div>} />
    <div role="tablist" aria-label={`Vistas de ${plural}`} className="flex overflow-x-auto border-b border-border mb-4">
      {([['all', allLabel], ['mine', mineLabel]] as const).map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => changeTab(value)}
        className={`shrink-0 whitespace-nowrap px-4 py-2 text-sm -mb-px border-b-2 ${tab === value ? 'border-accent-500 text-navy-700 font-medium' : 'border-transparent text-navy-500 hover:text-navy-700'}`}>{label}</button>)}
    </div>
    <div className="flex flex-wrap items-center gap-2 mb-3">
      <Input value={search} type="search" onChange={(event) => setSearch(event.target.value)} placeholder={searchPlaceholder} aria-label={`Buscar ${plural}`} className="w-full sm:w-72" />
      <Button onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters} aria-controls={filtersId}
        className={`inline-flex items-center gap-1.5 ${showFilters || activeCount ? '!border-link-500 !text-link-600' : ''}`}>
        <FilterIcon /> Filtros{activeCount ? ` (${activeCount})` : ''}
      </Button>
      <SortMenu options={sortOptions} sort={sort} onSort={setSort} />
      {(activeCount > 0 || search) && <button onClick={clearFilters} className="text-sm text-link-500 hover:text-link-600">Limpiar filtros</button>}
      {toolbarExtra && <div className="ml-auto flex items-center gap-2">{toolbarExtra}</div>}
    </div>
    {showFilters && <div id={filtersId} className="flex flex-wrap items-end gap-3 mb-4 rounded-lg border border-border-light bg-card p-3">
      {!fixedOwner && <label className="text-xs font-medium text-navy-500">{ownerLabel}
        <Select value={ownerFilter} onChange={setOwnerFilter} className="mt-1 block min-w-48"
          options={[{ value: '', label: 'Todos' }, ...users.map((user) => ({ value: user.id, label: user.name }))]} />
      </label>}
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
    {error && <p role="alert" className="mb-4 rounded-md bg-danger-500/10 px-4 py-3 text-sm text-danger-500">{error}</p>}
    {alternateView ? alternateView(query, setPreviewId) : <>
    <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[650px]">
      <thead><tr className="border-b border-border-light text-left text-navy-500">
        {columns.map((column, index) => column.sortable || column.key === 'createdAt'
          ? <SortableHeader key={column.key} label={column.label} column={column.key} sort={sort} onSort={setSort} className={index === 0 ? stickyFirst : ''} />
          : <th key={column.key} scope="col" className={`py-3 px-4 font-medium whitespace-nowrap ${index === 0 ? stickyFirst : ''}`}>{column.label}</th>)}
      </tr></thead><tbody className={loading ? 'opacity-50 transition-opacity' : undefined}>
        {loading && pageRows.length === 0 && <TableSkeleton columns={columns.length} />}
        {pageRows.map((record) => <tr key={record.id} className={`group border-b border-border-light last:border-0 hover:bg-canvas ${previewId === record.id ? 'bg-canvas' : ''}`}>
        {columns.map((column, index) => <td key={column.key} className={`whitespace-nowrap ${column.className ?? 'py-3 px-4 text-navy-700'} ${index === 0 ? `${stickyFirst} group-hover:bg-canvas ${previewId === record.id ? '!bg-canvas' : ''}` : ''}`}>
          {column.render(record, { openPreview: () => setPreviewId(record.id) })}
        </td>)}
      </tr>)}</tbody></table>
      {loading && pageRows.length === 0 && <p role="status" className="sr-only">Cargando {plural}…</p>}
      {!loading && list.total === 0 && <div className="p-8 text-center text-sm text-navy-500">
        <p>{hasQuery ? `No hay ${plural} que coincidan con los filtros.` : emptyMessage}</p>
        {hasQuery
          ? <button type="button" onClick={clearFilters} className="mt-2 text-link-600 hover:underline">Limpiar filtros</button>
          : <Button variant="primary" size="sm" className="mt-3" onClick={() => setCreating(true)}>Crear nuevo</Button>}
      </div>}
    </Card>
    <Pagination total={list.total} shown={pageRows.length} page={currentPage} pageSize={PAGE_SIZE} plural={plural} onPage={setPage} />
    </>}
    <Drawer open={showMore} title={`Filtros de ${plural}`} onClose={() => setShowMore(false)}
      footer={<Button variant="primary" className="w-full" onClick={() => setShowMore(false)}>Ver {alternateView ? plural : `${list.total} ${plural}`}</Button>}>
      <p className="text-xs text-navy-500 mb-5">Agrupa campos con «Y» para exigir todos, o con «O» para aceptar cualquiera.</p>
      <div className="space-y-4">{extraFields.map((field) => <div key={field.id} className="rounded-lg border border-border-light p-3 space-y-2">
        <label htmlFor={`more-${field.id}`} className="block text-sm font-medium text-navy-700">{field.label}</label>
        <Select id={`more-${field.id}`} value={filters[field.key] ?? ''} onChange={(value) => setFilter(field.key, value)} options={optionsFor(field)} className="w-full" />
        <Select value={groups[field.key] ?? 'all'} onChange={(value) => setGroups((previous) => ({ ...previous, [field.key]: value as 'all' | 'any' }))} aria-label={`Grupo de ${field.label}`} options={[{ value: 'all', label: 'Grupo Y · debe coincidir' }, { value: 'any', label: 'Grupo O · cualquiera' }]} className="w-full" />
      </div>)}</div>
    </Drawer>
    {renderCreate(creating, () => setCreating(false))}
    {renderImport(importing, () => setImporting(false))}
    {renderPreview(previewId, () => setPreviewId(null))}
  </div>
}

/** Contador «1–50 de 120» y páginas de una lista paginada en la base. */
export function Pagination({ total, shown, page, pageSize, plural, onPage }: {
  total: number
  /** Filas de la página actual. */
  shown: number
  page: number
  pageSize: number
  plural: string
  onPage: (page: number) => void
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const firstIndex = (page - 1) * pageSize
  return <div className="flex flex-wrap items-center gap-3 mt-3 text-sm text-navy-500">
    <p>{total === 0 ? `0 ${plural}` : `${firstIndex + 1}–${firstIndex + shown} de ${total} ${plural}`}</p>
    {totalPages > 1 && <nav aria-label={`Paginación de ${plural}`} className="ml-auto flex items-center gap-1">
      <Button size="sm" disabled={page === 1} onClick={() => onPage(page - 1)}>‹ Anterior</Button>
      {pageWindow(page, totalPages).map((number, index) => number === null
        ? <span key={`gap-${index}`} className="px-1">…</span>
        : <button key={number} type="button" onClick={() => onPage(number)} aria-current={number === page ? 'page' : undefined}
          className={`min-w-8 h-8 px-2 rounded-full text-sm ${number === page ? 'bg-selected text-selected-text' : 'text-navy-700 hover:bg-card border border-transparent hover:border-border-light'}`}>{number}</button>)}
      <Button size="sm" disabled={page === totalPages} onClick={() => onPage(page + 1)}>Siguiente ›</Button>
    </nav>}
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
    <Link to={to} className="font-medium text-link-500 hover:text-link-600 hover:underline">{label}</Link>
    <button type="button" onClick={onPreview} title="Vista previa" aria-label={`Vista previa de ${label}`}
      className="ml-1 rounded-full border border-border-light bg-card px-1.5 py-0.5 text-xs text-navy-500 opacity-0 group-hover:opacity-100 focus:opacity-100 pointer-coarse:opacity-100 hover:text-navy-700 transition-opacity">
      Vista previa
    </button>
  </div>
}

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useAuth } from '../../context/AuthContext'
import { useRecordList } from '../../hooks/useRecordData'
import type { ListQuery, RecordOf } from '../../lib/recordQueries'
import { Button, Card, Input, Menu, MenuItem, PageHeader, Select, SortMenu, SortableHeader, TableSkeleton, Tooltip, type SortOption, type SortState } from '../ui'
import { FilterIcon, PlusIcon } from '../icons'
import { useTableColumns, useViewFilters } from '../../hooks/useViewFilters'
import { PAGE_SIZES, usePageSize } from '../../hooks/usePageSize'
import type { CustomField } from '../../types'

export type ListColumn<T> = {
  /** También es la clave de orden que entiende la base (list_records). */
  key: string
  label: string
  sortable?: boolean
  render: (record: T, tools: { openPreview: () => void }) => ReactNode
  className?: string
}

type ListTab = 'all' | 'mine'
function readTab(objectType: string): ListTab {
  try { return localStorage.getItem(`crm-${objectType}-tab`) === 'mine' ? 'mine' : 'all' } catch { return 'all' }
}

/** La primera columna (el nombre) queda fija al desplazar la tabla en pantallas angostas. */
const stickyFirst = 'sticky left-0 z-[1] bg-card'

function optionsFor(field: CustomField) {
  const values = field.type === 'checkbox' ? ['true', 'false'] : field.options ?? []
  return [{ value: '', label: 'Todos' }, ...values.map((value) => ({
    value, label: field.type === 'checkbox' ? (value === 'true' ? 'Sí' : 'No') : value,
  }))]
}

/** Hasta 11 páginas seguidas alrededor de la actual. */
const VISIBLE_PAGES = 11
function pageWindow(current: number, total: number) {
  const first = Math.max(1, Math.min(current - Math.floor(VISIBLE_PAGES / 2), total - VISIBLE_PAGES + 1))
  return Array.from({ length: Math.min(VISIBLE_PAGES, total) }, (_, index) => first + index)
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
  const { users, fieldsFor, valuesFor, recordOf, currentUser, effectivePermissions } = useCrm()
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'superadmin' || profile?.role === 'admin'
  const canCreate = isAdmin || effectivePermissions[objectType].canCreate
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
  const [addingFilter, setAddingFilter] = useState(false)
  // La fila de filtros está oculta hasta que se pulsa «Filtros».
  const [showFilters, setShowFilters] = useState(false)
  const [ownerFilter, setOwnerFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [creating, setCreating] = useState(false)
  const [addMenu, setAddMenu] = useState(false)
  const [importing, setImporting] = useState(false)
  const closedFields = fieldsFor(objectType).filter((field) => field.type === 'select' || field.type === 'checkbox')
  // Propietario y fecha de creación son fijos; el resto lo agrega cada usuario a cada vista.
  const viewFilters = useViewFilters(`${objectType}:${tab}`)
  const addedFields = viewFilters.fieldIds.map((id) => closedFields.find((field) => field.id === id)).filter((field): field is CustomField => Boolean(field))
  const availableFields = closedFields.filter((field) => !viewFilters.fieldIds.includes(field.id))
  // Las columnas por defecto son fijas; el resto las agrega cada usuario por tipo de registro.
  const tableColumns = useTableColumns(objectType)
  const addedColumns = tableColumns.fieldIds.map((id) => fieldsFor(objectType).find((field) => field.id === id)).filter((field): field is CustomField => Boolean(field))
  const availableColumns = fieldsFor(objectType).filter((field) => field.type !== 'file' && !tableColumns.fieldIds.includes(field.id))
  // Orden del usuario; la primera columna es fija y lo que no esté guardado va al final.
  const columnByKey = new Map(columns.map((column) => [column.key, column]))
  const fieldByKey = new Map(addedColumns.map((field) => [`cf:${field.id}`, field]))
  const movableKeys = [...columns.slice(1).map((column) => column.key), ...fieldByKey.keys()]
  const savedPosition = (key: string) => { const at = tableColumns.order.indexOf(key); return at < 0 ? tableColumns.order.length : at }
  const tableKeys = [columns[0].key, ...[...movableKeys].sort((a, b) => savedPosition(a) - savedPosition(b))]
  const [draggingColumn, setDraggingColumn] = useState<string | null>(null)
  const [dropColumn, setDropColumn] = useState<string | null>(null)
  /** Ocupa el lugar de la columna donde se soltó: a la derecha queda después de ella; a la izquierda, antes. */
  function moveColumn(target: string) {
    const source = draggingColumn
    setDraggingColumn(null)
    setDropColumn(null)
    if (!source || source === target) return
    const keys = tableKeys.slice(1)
    const next = keys.filter((key) => key !== source)
    next.splice(keys.indexOf(target), 0, source)
    void tableColumns.saveOrder(next)
  }
  const activeCount = addedFields.filter((field) => filters[field.key]).length + [ownerFilter, dateFrom, dateTo].filter(Boolean).length
  const [page, setPage] = useState(1)
  const { pageSize, changePageSize } = usePageSize(objectType, () => setPage(1))
  // Cualquier cambio de búsqueda, filtros u orden vuelve a la primera página.
  const filterSignature = JSON.stringify([tab, debouncedSearch, filters, viewFilters.fieldIds, sort, ownerFilter, dateFrom, dateTo, baseQuery])
  const [lastSignature, setLastSignature] = useState(filterSignature)
  if (filterSignature !== lastSignature) { setLastSignature(filterSignature); setPage(1) }
  function setFilter(key: string, value: string) { setFilters((previous) => ({ ...previous, [key]: value })) }

  // Se compara por contenido (JSON) al consultar, así que no hace falta memorizarla.
  const query: ListQuery = (() => {
    const all: Record<string, string> = {}
    for (const field of addedFields) {
      const value = filters[field.key]
      if (value) all[field.id] = value
    }
    return {
      ...baseQuery,
      search: debouncedSearch, ownerId: fixedOwner ? currentUser.id : ownerFilter || undefined,
      // Rango inclusivo en la hora local del usuario.
      from: dateFrom ? new Date(`${dateFrom}T00:00:00`).toISOString() : undefined,
      to: dateTo ? new Date(`${dateTo}T23:59:59.999`).toISOString() : undefined,
      all, any: {}, sort: sort.key, desc: sort.direction === 'desc',
    }
  })()

  function clearFilters() {
    setSearch('')
    setFilters({})
    setOwnerFilter('')
    setDateFrom('')
    setDateTo('')
  }

  const list = useRecordList(objectType, query, (page - 1) * pageSize, pageSize, !alternateView)
  const loading = list.loading && list.signature !== JSON.stringify(query)
  const error = extraError || list.error
  const totalPages = Math.max(1, Math.ceil(list.total / pageSize))
  const currentPage = Math.min(page, totalPages)
  const pageRows = list.ids.map((id) => recordOf(objectType, id)).filter((record): record is RecordOf<O> => Boolean(record))
  const hasQuery = Boolean(debouncedSearch) || activeCount > 0
  const filtersId = `${objectType}-filters`
  const sortOptions = columns.filter((column) => column.sortable || column.key === 'createdAt').map((column): SortOption<string> => ({
    value: column.key, label: column.label,
    kind: column.key.endsWith('At') ? 'date' : column.key === 'amount' ? 'number' : 'text',
  }))

  return <div className="p-4 sm:p-6 max-w-[1500px] mx-auto">
    <PageHeader title={title} subtitle={subtitle} actions={canCreate ? <div className="relative">
      <Button variant="primary" onClick={() => setAddMenu((v) => !v)} aria-haspopup="menu" aria-expanded={addMenu}>{addLabel} ▾</Button>
      <Menu open={addMenu} onClose={() => setAddMenu(false)} className="right-0 top-11 w-48">
        <MenuItem onClick={() => { setAddMenu(false); setCreating(true) }}>Crear nuevo</MenuItem>
        <MenuItem onClick={() => { setAddMenu(false); setImporting(true) }}>Importar</MenuItem>
      </Menu>
    </div> : undefined} />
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
      {addedFields.map((field) => <div key={field.id} className="text-xs font-medium text-navy-500">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={`filter-${field.id}`}>{field.label}</label>
          <button type="button" onClick={() => { setFilter(field.key, ''); void viewFilters.save(viewFilters.fieldIds.filter((id) => id !== field.id)) }}
            aria-label={`Quitar filtro ${field.label}`} title="Quitar filtro" className="text-base leading-none text-navy-500 hover:text-danger-500">×</button>
        </div>
        <Select id={`filter-${field.id}`} value={filters[field.key] ?? ''} onChange={(value) => setFilter(field.key, value)} options={optionsFor(field)} className="mt-1 block min-w-40" />
      </div>)}
      <div className="relative">
        <Tooltip label="Agregar filtro"><button type="button" onClick={() => setAddingFilter((v) => !v)} aria-label="Agregar filtro" aria-haspopup="menu" aria-expanded={addingFilter}
          className="w-9 h-9 rounded-full border border-border bg-card text-navy-700 hover:bg-canvas flex items-center justify-center"><PlusIcon /></button></Tooltip>
        <Menu open={addingFilter} onClose={() => setAddingFilter(false)} className="left-0 top-11 w-64 max-h-72 overflow-y-auto">
          {availableFields.map((field) => <MenuItem key={field.id} onClick={() => { setAddingFilter(false); void viewFilters.save([...viewFilters.fieldIds, field.id]) }}>{field.label}</MenuItem>)}
          {availableFields.length === 0 && <p className="px-3 py-2 text-sm text-navy-500">{closedFields.length ? 'Ya agregaste todos los filtros disponibles.' : 'No hay campos de lista o casilla para filtrar.'}</p>}
        </Menu>
      </div>
    </div>}
    {error && <p role="alert" className="mb-4 rounded-md bg-danger-500/10 px-4 py-3 text-sm text-danger-500">{error}</p>}
    {alternateView ? alternateView(query, setPreviewId) : <>
    <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[650px]">
      <thead><tr className="border-b border-border-light text-left text-navy-500">
        {tableKeys.map((key, index) => {
          const column = columnByKey.get(key)
          const field = fieldByKey.get(key)
          // La primera columna queda anclada: no se arrastra ni recibe otras antes.
          const drag = index === 0 ? {} : {
            draggable: true,
            onDragStart: (event: React.DragEvent) => { event.dataTransfer.effectAllowed = 'move'; setDraggingColumn(key) },
            onDragEnd: () => { setDraggingColumn(null); setDropColumn(null) },
            onDragOver: (event: React.DragEvent) => { if (draggingColumn) { event.preventDefault(); setDropColumn(key) } },
            onDrop: (event: React.DragEvent) => { event.preventDefault(); moveColumn(key) },
          }
          const dragClass = index === 0 ? stickyFirst : `cursor-grab active:cursor-grabbing ${dropColumn === key && draggingColumn && draggingColumn !== key
            ? tableKeys.indexOf(draggingColumn) < index ? 'shadow-[inset_-2px_0_0_var(--color-link-500)]' : 'shadow-[inset_2px_0_0_var(--color-link-500)]' : ''} ${draggingColumn === key ? 'opacity-50' : ''}`
          if (field) return <th key={key} {...drag} scope="col" className={`group/col py-3 px-4 font-medium whitespace-nowrap ${dragClass}`}>
            <span className="inline-flex items-center gap-1.5">{field.label}
              <button type="button" onClick={() => { void tableColumns.save(tableColumns.fieldIds.filter((id) => id !== field.id)) }}
                aria-label={`Quitar columna ${field.label}`} title="Quitar columna"
                className="text-base leading-none opacity-0 group-hover/col:opacity-100 focus:opacity-100 pointer-coarse:opacity-100 hover:text-danger-500">×</button>
            </span>
          </th>
          if (!column) return null
          return column.sortable || column.key === 'createdAt'
            ? <SortableHeader key={key} {...drag} label={column.label} column={column.key} sort={sort} onSort={setSort} className={dragClass} />
            : <th key={key} {...drag} scope="col" className={`py-3 px-4 font-medium whitespace-nowrap ${dragClass}`}>{column.label}</th>
        })}
        <th scope="col" className="py-2 px-3 w-12"><AddColumnButton fields={availableColumns} hasFields={fieldsFor(objectType).length > 0}
          onAdd={(field) => { void tableColumns.save([...tableColumns.fieldIds, field.id]) }} /></th>
      </tr></thead><tbody className={loading ? 'opacity-50 transition-opacity' : undefined}>
        {loading && pageRows.length === 0 && <TableSkeleton columns={columns.length + addedColumns.length + 1} />}
        {pageRows.map((record) => <tr key={record.id} className={`group border-b border-border-light last:border-0 hover:bg-canvas ${previewId === record.id ? 'bg-canvas' : ''}`}>
        {tableKeys.map((key, index) => {
          const column = columnByKey.get(key)
          const field = fieldByKey.get(key)
          if (field) {
            const value = fieldDisplay(field, valuesFor(objectType, record.id)[field.key])
            return <td key={key} className="whitespace-nowrap py-3 px-4 text-navy-700"><span className="block max-w-64 truncate" title={value}>{value}</span></td>
          }
          if (!column) return null
          return <td key={key} className={`whitespace-nowrap ${column.className ?? 'py-3 px-4 text-navy-700'} ${index === 0 ? `${stickyFirst} group-hover:bg-canvas ${previewId === record.id ? '!bg-canvas' : ''}` : ''}`}>
            {column.render(record, { openPreview: () => setPreviewId(record.id) })}
          </td>
        })}
        <td aria-hidden="true" />
      </tr>)}</tbody></table>
      {loading && pageRows.length === 0 && <p role="status" className="sr-only">Cargando {plural}…</p>}
      {!loading && list.total === 0 && <div className="p-8 text-center text-sm text-navy-500">
        <p>{hasQuery ? `No hay ${plural} que coincidan con los filtros.` : emptyMessage}</p>
        {hasQuery
          ? <button type="button" onClick={clearFilters} className="mt-2 text-link-600 hover:underline">Limpiar filtros</button>
          : <Button variant="primary" size="sm" className="mt-3" onClick={() => setCreating(true)}>Crear nuevo</Button>}
      </div>}
    </Card>
    <Pagination total={list.total} shown={pageRows.length} page={currentPage} pageSize={pageSize} plural={plural} onPage={setPage} onPageSize={changePageSize} />
    </>}
    {renderCreate(creating, () => setCreating(false))}
    {renderImport(importing, () => setImporting(false))}
    {renderPreview(previewId, () => setPreviewId(null))}
  </div>
}

/** Valor de un campo personalizado en una celda. */
function fieldDisplay(field: CustomField, value: string | undefined) {
  if (!value) return '—'
  if (field.type === 'checkbox') return value === 'true' ? 'Sí' : 'No'
  return value
}

/** Botón «+» de las cabeceras. El menú es fijo para que el scroll de la tabla no lo recorte. */
function AddColumnButton({ fields, hasFields, onAdd }: {
  fields: CustomField[]
  hasFields: boolean
  onAdd: (field: CustomField) => void
}) {
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const MENU_WIDTH = 256
  function toggle() {
    if (position || !button.current) { setPosition(null); return }
    const box = button.current.getBoundingClientRect()
    setPosition({ top: box.bottom + 4, left: Math.max(8, box.right - MENU_WIDTH) })
  }
  return <>
    <Tooltip label="Agregar columna" side="bottom"><button ref={button} type="button" onClick={toggle} aria-label="Agregar columna" aria-haspopup="menu" aria-expanded={Boolean(position)}
      className="w-7 h-7 rounded-full border border-border bg-card text-navy-700 hover:bg-canvas flex items-center justify-center"><PlusIcon /></button></Tooltip>
    <Menu open={Boolean(position)} onClose={() => setPosition(null)} style={position ?? undefined} className="!fixed w-64 max-h-72 overflow-y-auto font-normal">
      {fields.map((field) => <MenuItem key={field.id} onClick={() => { setPosition(null); onAdd(field) }}>{field.label}</MenuItem>)}
      {fields.length === 0 && <p className="px-3 py-2 text-sm text-navy-500">{hasFields ? 'Ya agregaste todas las columnas disponibles.' : 'No hay campos personalizados para agregar.'}</p>}
    </Menu>
  </>
}

/** Contador «1–50 de 120» y páginas de una lista paginada en la base. */
export function Pagination({ total, shown, page, pageSize, plural, onPage, onPageSize }: {
  total: number
  /** Filas de la página actual. */
  shown: number
  page: number
  pageSize: number
  plural: string
  onPage: (page: number) => void
  /** Sin él no se ofrece elegir la cantidad por página. */
  onPageSize?: (size: number) => void
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const firstIndex = (page - 1) * pageSize
  const pageLink = 'inline-flex items-center gap-1.5 px-1.5 py-1 font-semibold text-navy-700 hover:text-link-600 disabled:font-medium disabled:text-navy-300'
  // El contador a la izquierda y el espacio simétrico a la derecha dejan el paginado centrado.
  return <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] items-center gap-x-4 gap-y-2 mt-3 text-sm text-navy-500">
    <p className="text-center lg:text-left">{total === 0 ? `0 ${plural}` : `${firstIndex + 1}–${firstIndex + shown} de ${total} ${plural}`}</p>
    <div className="flex flex-wrap items-center justify-center gap-x-1 gap-y-2">
      {totalPages > 1 && <nav aria-label={`Paginación de ${plural}`} className="flex flex-wrap items-center justify-center gap-1">
        <button type="button" disabled={page === 1} onClick={() => onPage(page - 1)} className={pageLink}><span aria-hidden="true">‹</span> Anterior</button>
        {pageWindow(page, totalPages).map((number) => <button key={number} type="button" onClick={() => onPage(number)} aria-current={number === page ? 'page' : undefined}
          className={`min-w-8 h-8 px-2 rounded-lg border text-sm font-semibold text-navy-700 ${number === page ? 'border-border bg-canvas' : 'border-transparent hover:bg-card hover:border-border-light'}`}>{number}</button>)}
        <button type="button" disabled={page === totalPages} onClick={() => onPage(page + 1)} className={pageLink}>Siguiente <span aria-hidden="true">›</span></button>
      </nav>}
      {onPageSize && <Select value={String(pageSize)} onChange={(value) => onPageSize(Number(value))} aria-label="Registros por página"
        className="!border-transparent !bg-transparent !py-1 font-semibold hover:!border-border-light sm:ml-2"
        options={PAGE_SIZES.map((size) => ({ value: String(size), label: `${size} por página` }))} />}
    </div>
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

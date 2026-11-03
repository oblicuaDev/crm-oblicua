import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { usePageSize } from '../../hooks/usePageSize'
import { useQuoteList } from '../../hooks/useQuotes'
import { Pagination } from '../../components/list/RecordListPage'
import { RecordLink } from '../../components/invoices/InvoiceParts'
import { QuoteStatusBadge } from '../../components/quotes/QuoteParts'
import { Button, Card, Input, PageHeader, Select, SortMenu, SortableHeader, type SortOption, type SortState } from '../../components/ui'
import { cop } from '../../lib/format'
import { formatDay } from '../../lib/invoiceDisplay'
import type { QuoteQuery } from '../../lib/quoteRepository'
import { QUOTE_STATUS_LABELS, type QuoteStatus } from '../../types'

type SortKey = NonNullable<QuoteQuery['sort']>
const SORT_OPTIONS: SortOption<SortKey>[] = [
  { value: 'number', label: 'Número', kind: 'text' },
  { value: 'total', label: 'Total', kind: 'number' },
  { value: 'issueDate', label: 'Fecha', kind: 'date' },
  { value: 'expiresOn', label: 'Válida hasta', kind: 'date' },
]

/** Cotizaciones de la cuenta: búsqueda por número o título, filtros, orden y páginas, todo resuelto en la base. */
export default function Quotes() {
  const { users, userById } = useCrm()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])
  const [status, setStatus] = useState<'' | QuoteStatus>('')
  const [ownerId, setOwnerId] = useState('')
  const [sort, setSort] = useState<SortState<SortKey>>({ key: 'issueDate', direction: 'desc' })
  const [page, setPage] = useState(1)
  const { pageSize, changePageSize } = usePageSize('quote', () => setPage(1))

  const query: QuoteQuery = {
    search: debouncedSearch || undefined, status: status || undefined, ownerId: ownerId || undefined,
    sort: sort.key, desc: sort.direction === 'desc',
  }
  const signature = JSON.stringify(query)
  const [lastSignature, setLastSignature] = useState(signature)
  if (signature !== lastSignature) { setLastSignature(signature); setPage(1) }

  const list = useQuoteList(query, (page - 1) * pageSize, pageSize)
  const loading = list.loading && list.signature !== signature
  const filtered = Boolean(debouncedSearch || status || ownerId)
  const header = (key: SortKey, label: string, className = '') => <SortableHeader label={label} column={key} sort={sort} onSort={setSort} className={className} />
  const plain = (label: string, className = '') => <th scope="col" className={`py-3 px-4 font-medium whitespace-nowrap ${className}`}>{label}</th>

  return <div className="p-4 sm:p-6 max-w-[1500px] mx-auto">
    <PageHeader title="Cotizaciones" subtitle="Propuestas para los clientes, su envío y su respuesta."
      actions={<Button variant="primary" onClick={() => navigate('/quotes/new')}>Crear cotización</Button>} />

    <div className="flex flex-wrap items-center gap-2 mb-4">
      <Input value={search} type="search" onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por número o título" aria-label="Buscar cotizaciones" className="w-full sm:w-64" />
      <SortMenu options={SORT_OPTIONS} sort={sort} onSort={setSort} />
      <Select aria-label="Estado" value={status} onChange={(value) => setStatus(value as '' | QuoteStatus)}
        options={[{ value: '', label: 'Todos los estados' }, ...(Object.keys(QUOTE_STATUS_LABELS) as QuoteStatus[]).map((value) => ({ value, label: QUOTE_STATUS_LABELS[value] }))]} />
      <Select aria-label="Asesor" value={ownerId} onChange={setOwnerId}
        options={[{ value: '', label: 'Todos los asesores' }, ...users.map((user) => ({ value: user.id, label: user.name }))]} />
      {filtered && <button type="button" onClick={() => { setSearch(''); setStatus(''); setOwnerId('') }} className="text-sm text-link-500 hover:text-link-600">Limpiar filtros</button>}
    </div>

    {list.error && <p role="alert" className="mb-4 rounded-md bg-danger-500/10 px-4 py-3 text-sm text-danger-500">{list.error}</p>}
    <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[1100px]">
      <thead><tr className="border-b border-border text-left text-navy-500">
        {header('number', 'Número')}
        {plain('Título')}
        {plain('Estado')}
        {header('total', 'Total', 'text-right')}
        {plain('Empresa')}
        {plain('Contacto')}
        {plain('Negocio')}
        {header('issueDate', 'Fecha')}
        {header('expiresOn', 'Válida hasta')}
        {plain('Asesor')}
      </tr></thead>
      <tbody className={loading ? 'opacity-50 transition-opacity' : undefined}>{list.quotes.map((quote) => <tr key={quote.id} className="border-b border-border-light last:border-0 hover:bg-canvas">
        <td className="py-3 px-4 whitespace-nowrap"><Link to={`/quotes/${quote.id}`} className="font-semibold text-link-500 hover:text-link-600 hover:underline">{quote.number}</Link></td>
        <td className="py-3 px-4 text-navy-700 max-w-72 truncate" title={quote.title}>{quote.title}</td>
        <td className="py-3 px-4"><QuoteStatusBadge quote={quote} /></td>
        <td className="py-3 px-4 text-right whitespace-nowrap text-navy-700">{cop.format(quote.total)}</td>
        <td className="py-3 px-4 whitespace-nowrap"><RecordLink type="company" id={quote.companyId} /></td>
        <td className="py-3 px-4 whitespace-nowrap"><RecordLink type="contact" id={quote.contactId} /></td>
        <td className="py-3 px-4 whitespace-nowrap"><RecordLink type="deal" id={quote.dealId} /></td>
        <td className="py-3 px-4 whitespace-nowrap text-navy-700">{formatDay(quote.issueDate)}</td>
        <td className="py-3 px-4 whitespace-nowrap text-navy-700">{formatDay(quote.expiresOn)}</td>
        <td className="py-3 px-4 whitespace-nowrap text-navy-700">{userById(quote.ownerId)?.name ?? '—'}</td>
      </tr>)}</tbody>
    </table>
      {!loading && list.total === 0 && !list.error && <p className="p-8 text-center text-sm text-navy-500">
        {filtered ? 'No hay cotizaciones que coincidan con los filtros.' : 'Aún no hay cotizaciones. Crea la primera desde aquí o desde un negocio.'}
      </p>}
      {loading && list.quotes.length === 0 && <p className="p-8 text-center text-sm text-navy-500">Cargando cotizaciones…</p>}
    </Card>
    <Pagination total={list.total} shown={list.quotes.length} page={Math.min(page, Math.max(1, Math.ceil(list.total / pageSize)))}
      pageSize={pageSize} plural="cotizaciones" onPage={setPage} onPageSize={changePageSize} />
  </div>
}

import { usePageSize } from '../../hooks/usePageSize'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { Pagination } from '../../components/list/RecordListPage'
import { InvoiceStatusBadge, RecordLink } from '../../components/invoices/InvoiceParts'
import { currentMonth } from '../../lib/dateRange'
import { balanceDue, formatDay } from '../../lib/invoiceDisplay'
import { Button, Card, Input, PageHeader, SortMenu, SortableHeader, type SortOption, type SortState } from '../../components/ui'
import { cop } from '../../lib/format'
import { useInvoiceList, usePointsOfSale, useSalesByOwner } from '../../hooks/useInvoices'
import type { InvoiceQuery } from '../../lib/invoiceRepository'
import { INVOICE_STATUS_LABELS, type InvoiceStatus } from '../../types'

type SortKey = NonNullable<InvoiceQuery['sort']>
const SORT_OPTIONS: SortOption<SortKey>[] = [
  { value: 'number', label: 'Número', kind: 'text' },
  { value: 'total', label: 'Cantidad facturada', kind: 'number' },
  { value: 'issueDate', label: 'Fecha de la factura', kind: 'date' },
  { value: 'dueDate', label: 'Fecha de vencimiento', kind: 'date' },
]
type View = 'all' | 'overdue' | 'upcoming' | 'paid'
type Range = { from: string; to: string }

const VIEWS: { value: View; label: string }[] = [
  { value: 'all', label: 'Todos los registros' },
  { value: 'overdue', label: 'Atrasado' },
  { value: 'upcoming', label: 'Próximamente' },
  { value: 'paid', label: 'Pagado' },
]

const rangeLabel = ({ from, to }: Range) => (from || to ? `${formatDay(from || undefined)} – ${formatDay(to || undefined)}` : '')

/** Filtro en forma de chip («Estado de la factura ▾») con su panel desplegable. */
function FilterChip({ label, value, onClear, children }: { label: string; value?: string; onClear: () => void; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  // Escape cierra el panel y devuelve el foco al chip.
  return <div className="relative" onKeyDown={(event) => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); (event.currentTarget.firstElementChild as HTMLElement | null)?.focus() } }}>
    <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="dialog" aria-expanded={open}
      className={`inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm font-semibold hover:bg-canvas ${value ? 'text-link-600' : 'text-navy-700'}`}>
      {value ? `${label}: ${value}` : label}<span aria-hidden="true" className="text-xs">▾</span>
    </button>
    {open && <>
      <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
      <div role="dialog" aria-label={label} className="absolute left-0 top-10 z-20 min-w-60 rounded-lg border border-border-light bg-card p-3 shadow-lg">
        {children(() => setOpen(false))}
        {value && <button type="button" onClick={() => { onClear(); setOpen(false) }} className="mt-3 text-sm text-link-500 hover:text-link-600">Quitar filtro</button>}
      </div>
    </>}
  </div>
}

function RangeFields({ range, onChange }: { range: Range; onChange: (range: Range) => void }) {
  return <div className="space-y-2">
    <label className="block text-xs font-medium text-navy-500">Desde
      <Input type="date" value={range.from} max={range.to || undefined} onChange={(e) => onChange({ ...range, from: e.target.value })} className="mt-1" />
    </label>
    <label className="block text-xs font-medium text-navy-500">Hasta
      <Input type="date" value={range.to} min={range.from || undefined} onChange={(e) => onChange({ ...range, to: e.target.value })} className="mt-1" />
    </label>
    <button type="button" onClick={() => onChange(currentMonth())} className="text-sm text-link-500 hover:text-link-600">Este mes</button>
  </div>
}

/** Opciones de selección única dentro de un chip de filtro. */
function OptionList({ options, value, onPick }: { options: { value: string; label: string }[]; value: string; onPick: (value: string) => void }) {
  return <ul className="max-h-64 overflow-y-auto -mx-1">{options.map((option) => <li key={option.value}>
    <button type="button" onClick={() => onPick(option.value)}
      className={`w-full rounded px-2 py-1.5 text-left text-sm hover:bg-canvas ${option.value === value ? 'font-medium text-link-600' : 'text-navy-700'}`}>{option.label}</button>
  </li>)}</ul>
}

/**
 * Facturas como en HubSpot: vistas (todas, atrasadas, próximas y pagadas),
 * filtros en chips, búsqueda por número o cédula e informe de ventas por asesor.
 * Todo se resuelve en la base; solo se consulta la página visible.
 */
export default function Invoices() {
  const { users, userById } = useCrm()
  const navigate = useNavigate()
  const pointsOfSale = usePointsOfSale()
  const [view, setView] = useState<View>('all')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])
  const [status, setStatus] = useState<'' | InvoiceStatus>('')
  const [ownerId, setOwnerId] = useState('')
  const [pointOfSale, setPointOfSale] = useState('')
  const [issued, setIssued] = useState<Range>({ from: '', to: '' })
  const [due, setDue] = useState<Range>({ from: '', to: '' })
  const [showReport, setShowReport] = useState(false)
  const [sort, setSort] = useState<SortState<SortKey>>({ key: 'issueDate', direction: 'desc' })
  const [page, setPage] = useState(1)
  const { pageSize, changePageSize } = usePageSize('invoice', () => setPage(1))

  const query: InvoiceQuery = {
    search: debouncedSearch || undefined,
    status: view === 'paid' ? 'paid' : view === 'all' ? status || undefined : undefined,
    due: view === 'overdue' || view === 'upcoming' ? view : undefined,
    ownerId: ownerId || undefined, pointOfSale: pointOfSale || undefined,
    from: issued.from || undefined, to: issued.to || undefined, dueFrom: due.from || undefined, dueTo: due.to || undefined,
    sort: sort.key, desc: sort.direction === 'desc',
  }
  const signature = JSON.stringify(query)
  const [lastSignature, setLastSignature] = useState(signature)
  if (signature !== lastSignature) { setLastSignature(signature); setPage(1) }

  const list = useInvoiceList(query, (page - 1) * pageSize, pageSize)
  const loading = list.loading && list.signature !== signature
  const report = useSalesByOwner(issued.from, issued.to)
  const reportTotals = report.rows.reduce((acc, row) => ({ count: acc.count + row.invoiceCount, total: acc.total + row.total, paid: acc.paid + row.paidTotal }), { count: 0, total: 0, paid: 0 })
  const activeFilters = [status && view === 'all', ownerId, pointOfSale, issued.from || issued.to, due.from || due.to].filter(Boolean).length
  const filtered = Boolean(debouncedSearch) || activeFilters > 0 || view !== 'all'

  function clearFilters() {
    setSearch('')
    setStatus('')
    setOwnerId('')
    setPointOfSale('')
    setIssued({ from: '', to: '' })
    setDue({ from: '', to: '' })
  }

  const header = (key: SortKey, label: string, className = '') => <SortableHeader label={label} column={key} sort={sort} onSort={setSort} className={className} />
  const plain = (label: string, className = '') => <th scope="col" className={`py-3 px-4 font-medium whitespace-nowrap ${className}`}>{label}</th>

  return <div className="p-4 sm:p-6 max-w-[1500px] mx-auto">
    <PageHeader title="Facturas" subtitle="Facturación a clientes, pagos y vencimientos." actions={<>
      <Button onClick={() => setShowReport((v) => !v)} aria-expanded={showReport}>Ventas por asesor</Button>
      <Button variant="primary" onClick={() => navigate('/invoices/new')}>Crear factura</Button>
    </>} />

    <div role="tablist" aria-label="Vistas de facturas" className="flex overflow-x-auto border-b border-border mb-4">
      {VIEWS.map((item) => <button key={item.value} type="button" role="tab" aria-selected={view === item.value} onClick={() => setView(item.value)}
        className={`shrink-0 whitespace-nowrap px-4 py-2 text-sm -mb-px border-b-2 ${view === item.value ? 'border-accent-500 text-navy-700 font-medium' : 'border-transparent text-navy-500 hover:text-navy-700'}`}>{item.label}</button>)}
    </div>

    <div className="flex flex-wrap items-center gap-x-1 gap-y-2 mb-4">
      <Input value={search} type="search" onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por número o cédula" aria-label="Buscar facturas" className="w-full sm:w-64 sm:mr-2" />
      <SortMenu options={SORT_OPTIONS} sort={sort} onSort={setSort} />
      {view === 'all' && <FilterChip label="Estado de la factura" value={status ? INVOICE_STATUS_LABELS[status] : undefined} onClear={() => setStatus('')}>
        {(close) => <OptionList value={status} onPick={(value) => { setStatus(value as InvoiceStatus); close() }}
          options={(Object.keys(INVOICE_STATUS_LABELS) as InvoiceStatus[]).map((value) => ({ value, label: INVOICE_STATUS_LABELS[value] }))} />}
      </FilterChip>}
      <FilterChip label="Fecha de la factura" value={rangeLabel(issued) || undefined} onClear={() => setIssued({ from: '', to: '' })}>
        {() => <RangeFields range={issued} onChange={setIssued} />}
      </FilterChip>
      <FilterChip label="Fecha de vencimiento" value={rangeLabel(due) || undefined} onClear={() => setDue({ from: '', to: '' })}>
        {() => <RangeFields range={due} onChange={setDue} />}
      </FilterChip>
      <FilterChip label="Asesor" value={ownerId ? userById(ownerId)?.name ?? 'Usuario' : undefined} onClear={() => setOwnerId('')}>
        {(close) => <OptionList value={ownerId} onPick={(value) => { setOwnerId(value); close() }}
          options={users.map((user) => ({ value: user.id, label: user.name }))} />}
      </FilterChip>
      {pointsOfSale.length > 0 && <FilterChip label="Punto de venta" value={pointOfSale || undefined} onClear={() => setPointOfSale('')}>
        {(close) => <OptionList value={pointOfSale} onPick={(value) => { setPointOfSale(value); close() }}
          options={pointsOfSale.map((value) => ({ value, label: value }))} />}
      </FilterChip>}
      {(activeFilters > 0 || search) && <button type="button" onClick={clearFilters} className="ml-2 text-sm text-link-500 hover:text-link-600">Limpiar filtros</button>}
    </div>

    {showReport && <Card className="p-4 mb-4">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 mb-3">
        <h2 className="font-semibold text-navy-700">Ventas por asesor</h2>
        <span className="text-sm text-navy-500">{rangeLabel(issued) || 'Todas las fechas'} · abiertas y pagadas (sin borradores ni anuladas) · usa «Fecha de la factura» para el periodo</span>
        <span className="ml-auto text-sm text-navy-700">{reportTotals.count} facturas · <strong>{cop.format(reportTotals.total)}</strong> · pagado {cop.format(reportTotals.paid)}</span>
      </div>
      {report.error && <p role="alert" className="text-sm text-danger-500">{report.error}</p>}
      {!report.error && report.rows.length === 0 && <p className="text-sm text-navy-500">Sin ventas facturadas en el periodo.</p>}
      {report.rows.length > 0 && <div className="overflow-x-auto"><table className="w-full text-sm min-w-[640px]">
        <thead><tr className="text-left text-navy-500 border-b border-border-light">
          <th className="py-2 pr-4 font-medium">Asesor</th>
          <th className="py-2 px-4 font-medium text-right">Facturas</th>
          <th className="py-2 px-4 font-medium text-right">Subtotal (antes de IVA)</th>
          <th className="py-2 px-4 font-medium text-right">IVA</th>
          <th className="py-2 px-4 font-medium text-right">Total</th>
          <th className="py-2 pl-4 font-medium text-right">Pagado</th>
        </tr></thead>
        <tbody>{report.rows.map((row) => <tr key={row.ownerId} className="border-b border-border-light last:border-0">
          <td className="py-2 pr-4"><button type="button" onClick={() => setOwnerId(row.ownerId)} className="text-link-500 hover:underline">{userById(row.ownerId)?.name ?? 'Usuario'}</button></td>
          <td className="py-2 px-4 text-right text-navy-700">{row.invoiceCount}</td>
          <td className="py-2 px-4 text-right text-navy-700">{cop.format(row.subtotal)}</td>
          <td className="py-2 px-4 text-right text-navy-700">{cop.format(row.taxTotal)}</td>
          <td className="py-2 px-4 text-right text-navy-700 font-medium">{cop.format(row.total)}</td>
          <td className="py-2 pl-4 text-right text-navy-700">{cop.format(row.paidTotal)}</td>
        </tr>)}</tbody>
      </table></div>}
    </Card>}

    {list.error && <p role="alert" className="mb-4 rounded-md bg-danger-500/10 px-4 py-3 text-sm text-danger-500">{list.error}</p>}
    <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[1300px]">
      <thead><tr className="border-b border-border text-left text-navy-500">
        {header('number', 'Número')}
        {plain('Estado de la factura')}
        {header('total', 'Cantidad facturada', 'text-right')}
        {plain('Saldo a pagar', 'text-right')}
        {plain('Empresa')}
        {plain('Contacto')}
        {header('issueDate', 'Fecha de la factura')}
        {header('dueDate', 'Fecha de vencimiento')}
        {plain('Vendedor')}
        {plain('Punto de venta')}
        {plain('Asesor')}
      </tr></thead>
      <tbody className={loading ? 'opacity-50 transition-opacity' : undefined}>{list.invoices.map((invoice) => <tr key={invoice.id} className="border-b border-border-light last:border-0 hover:bg-canvas">
        <td className="py-3 px-4 whitespace-nowrap"><Link to={`/invoices/${invoice.id}`} className="font-semibold text-link-500 hover:text-link-600 hover:underline">{invoice.number}</Link></td>
        <td className="py-3 px-4"><InvoiceStatusBadge invoice={invoice} /></td>
        <td className={`py-3 px-4 text-right whitespace-nowrap ${invoice.status === 'cancelled' ? 'text-navy-300 line-through' : 'text-navy-700'}`}>{cop.format(invoice.total)}</td>
        <td className="py-3 px-4 text-right whitespace-nowrap text-navy-700">{cop.format(balanceDue(invoice))}</td>
        <td className="py-3 px-4 whitespace-nowrap"><RecordLink type="company" id={invoice.companyId} /></td>
        <td className="py-3 px-4 whitespace-nowrap"><RecordLink type="contact" id={invoice.contactId} /></td>
        <td className="py-3 px-4 whitespace-nowrap text-navy-700">{formatDay(invoice.issueDate)}</td>
        <td className="py-3 px-4 whitespace-nowrap text-navy-700">{formatDay(invoice.dueDate)}</td>
        <td className="py-3 px-4 whitespace-nowrap text-navy-700">{invoice.sellerName || '—'}</td>
        <td className="py-3 px-4 whitespace-nowrap text-navy-700">{invoice.pointOfSale || '—'}</td>
        <td className="py-3 px-4 whitespace-nowrap text-navy-700">{userById(invoice.ownerId)?.name ?? '—'}</td>
      </tr>)}</tbody>
    </table>
      {!loading && list.total === 0 && !list.error && <p className="p-8 text-center text-sm text-navy-500">
        {filtered ? 'No hay facturas que coincidan con los filtros.' : 'Aún no hay facturas registradas.'}
      </p>}
      {loading && list.invoices.length === 0 && <p className="p-8 text-center text-sm text-navy-500">Cargando facturas…</p>}
    </Card>
    <Pagination total={list.total} shown={list.invoices.length} page={Math.min(page, Math.max(1, Math.ceil(list.total / pageSize)))}
      pageSize={pageSize} plural="facturas" onPage={setPage} onPageSize={changePageSize} />
  </div>
}

import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { Pagination } from '../../components/list/RecordListPage'
import { InvoiceClient, InvoiceStatusBadge, RecordLink } from '../../components/invoices/InvoiceParts'
import { formatDay } from '../../lib/invoiceDisplay'
import { Button, Card, Input, Select, SortableHeader, cop, type SortState } from '../../components/ui'
import { useInvoiceList, useSalesByOwner } from '../../hooks/useInvoices'
import type { InvoiceQuery } from '../../lib/invoiceRepository'
import { INVOICE_STATUS_LABELS, type InvoiceStatus } from '../../types'

const PAGE_SIZE = 50
type SortKey = NonNullable<InvoiceQuery['sort']>

/** Primer y último día del mes en curso (AAAA-MM-DD). */
function currentMonth() {
  const now = new Date()
  const first = new Date(now.getFullYear(), now.getMonth(), 1)
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0)
  return { from: first.toLocaleDateString('en-CA'), to: last.toLocaleDateString('en-CA') }
}

/**
 * Facturas registradas, paginadas en la base, con búsqueda por número, filtros
 * (estado, asesor y fechas de emisión) e informe de ventas por asesor.
 */
export default function Invoices() {
  const { users, userById } = useCrm()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])
  const [status, setStatus] = useState<'' | InvoiceStatus>('')
  const [ownerId, setOwnerId] = useState('')
  const [{ from, to }, setRange] = useState(currentMonth)
  const [sort, setSort] = useState<SortState<SortKey>>({ key: 'issueDate', direction: 'desc' })
  const [page, setPage] = useState(1)

  const query: InvoiceQuery = {
    search: debouncedSearch || undefined, status: status || undefined, ownerId: ownerId || undefined,
    from: from || undefined, to: to || undefined, sort: sort.key, desc: sort.direction === 'desc',
  }
  const signature = JSON.stringify(query)
  const [lastSignature, setLastSignature] = useState(signature)
  if (signature !== lastSignature) { setLastSignature(signature); setPage(1) }

  const list = useInvoiceList(query, (page - 1) * PAGE_SIZE, PAGE_SIZE)
  const loading = list.loading && list.signature !== signature
  const report = useSalesByOwner(from, to)
  const reportTotals = report.rows.reduce((acc, row) => ({ count: acc.count + row.invoiceCount, total: acc.total + row.total, paid: acc.paid + row.paidTotal }), { count: 0, total: 0, paid: 0 })
  const filtered = Boolean(debouncedSearch || status || ownerId)

  const header = (key: SortKey, label: string, className = '') => <SortableHeader label={label} column={key} sort={sort} onSort={setSort} className={className} />

  return <div className="p-6 max-w-[1500px] mx-auto">
    <div className="flex items-center gap-3 mb-5"><div>
      <h1 className="text-xl font-semibold text-navy-700">Facturas</h1>
      <p className="text-sm text-navy-500 mt-0.5">Facturas registradas para el seguimiento de ventas y comisiones por asesor.</p>
    </div>
      <Button variant="primary" className="ml-auto" onClick={() => navigate('/invoices/new')}>Registrar factura</Button>
    </div>

    <div className="flex flex-wrap items-end gap-3 mb-4">
      <Input value={search} type="search" onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por número" aria-label="Buscar facturas" className="w-64" />
      <label className="text-xs font-medium text-navy-500">Estado
        <Select value={status} onChange={(value) => setStatus(value as '' | InvoiceStatus)} className="mt-1 block min-w-36"
          options={[{ value: '', label: 'Todos' }, ...(Object.keys(INVOICE_STATUS_LABELS) as InvoiceStatus[]).map((value) => ({ value, label: INVOICE_STATUS_LABELS[value] }))]} />
      </label>
      <label className="text-xs font-medium text-navy-500">Asesor
        <Select value={ownerId} onChange={setOwnerId} className="mt-1 block min-w-48"
          options={[{ value: '', label: 'Todos' }, ...users.map((user) => ({ value: user.id, label: user.name }))]} />
      </label>
      <label className="text-xs font-medium text-navy-500">Emitida desde
        <Input type="date" value={from} max={to || undefined} onChange={(e) => setRange((prev) => ({ ...prev, from: e.target.value }))} className="mt-1 block w-40" />
      </label>
      <label className="text-xs font-medium text-navy-500">hasta
        <Input type="date" value={to} min={from || undefined} onChange={(e) => setRange((prev) => ({ ...prev, to: e.target.value }))} className="mt-1 block w-40" />
      </label>
      <button type="button" onClick={() => setRange(currentMonth())} className="text-sm text-link-500 hover:text-link-600 pb-2">Este mes</button>
      <button type="button" onClick={() => setRange({ from: '', to: '' })} className="text-sm text-link-500 hover:text-link-600 pb-2">Todas las fechas</button>
    </div>

    <Card className="p-4 mb-4">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 mb-3">
        <h2 className="font-semibold text-navy-700">Ventas por asesor</h2>
        <span className="text-sm text-navy-500">{from || to ? `${formatDay(from || undefined)} – ${formatDay(to || undefined)}` : 'Todas las fechas'} · emitidas y pagadas (sin borradores ni anuladas)</span>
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
    </Card>

    {list.error && <p role="alert" className="mb-4 rounded-md bg-danger-500/10 px-4 py-3 text-sm text-danger-500">{list.error}</p>}
    <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[1000px]">
      <thead><tr className="border-b border-border-light text-left text-navy-500">
        {header('number', 'Número')}
        <th scope="col" className="py-3 px-4 font-medium">Cliente</th>
        <th scope="col" className="py-3 px-4 font-medium">Negocio</th>
        <th scope="col" className="py-3 px-4 font-medium">Asesor</th>
        {header('issueDate', 'Emisión')}
        <th scope="col" className="py-3 px-4 font-medium">Vencimiento</th>
        <th scope="col" className="py-3 px-4 font-medium">Estado</th>
        {header('total', 'Total', 'text-right')}
      </tr></thead>
      <tbody className={loading ? 'opacity-50 transition-opacity' : undefined}>{list.invoices.map((invoice) => <tr key={invoice.id} className="border-b border-border-light last:border-0 hover:bg-canvas">
        <td className="py-3 px-4"><Link to={`/invoices/${invoice.id}`} className="font-medium text-link-500 hover:text-link-600 hover:underline">{invoice.number}</Link></td>
        <td className="py-3 px-4"><InvoiceClient invoice={invoice} /></td>
        <td className="py-3 px-4"><RecordLink type="deal" id={invoice.dealId} /></td>
        <td className="py-3 px-4 whitespace-nowrap text-navy-700">{userById(invoice.ownerId)?.name ?? '—'}</td>
        <td className="py-3 px-4 whitespace-nowrap text-navy-700">{formatDay(invoice.issueDate)}</td>
        <td className="py-3 px-4 whitespace-nowrap text-navy-500">{formatDay(invoice.dueDate)}</td>
        <td className="py-3 px-4"><InvoiceStatusBadge invoice={invoice} /></td>
        <td className={`py-3 px-4 text-right whitespace-nowrap font-medium ${invoice.status === 'cancelled' ? 'text-navy-300 line-through' : 'text-navy-700'}`}>{cop.format(invoice.total)}</td>
      </tr>)}</tbody>
    </table>
      {!loading && list.total === 0 && !list.error && <p className="p-8 text-center text-sm text-navy-500">
        {filtered || from || to ? 'No hay facturas que coincidan con los filtros.' : 'Aún no hay facturas registradas.'}
      </p>}
      {loading && list.invoices.length === 0 && <p className="p-8 text-center text-sm text-navy-500">Cargando facturas…</p>}
    </Card>
    <Pagination total={list.total} shown={list.invoices.length} page={Math.min(page, Math.max(1, Math.ceil(list.total / PAGE_SIZE)))}
      pageSize={PAGE_SIZE} plural="facturas" onPage={setPage} />
  </div>
}

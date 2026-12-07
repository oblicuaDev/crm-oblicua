import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { ExportButton } from '../../components/reports/ExportButton'
import { KpiTile } from '../../components/reports/KpiTile'
import { ReportWidget } from '../../components/reports/ReportWidget'
import { Input, Select } from '../../components/ui'
import { useCanExport } from '../../hooks/useSalesReports'
import {
  summarizeByLocation, summarizeByPaymentMethod, summarizeCash, useCashMovements,
  type CashMovement, type CashReportFilter,
} from '../../lib/cashReport'
import { downloadCashReport } from '../../lib/cashReportExport'
import { currentMonth } from '../../lib/dateRange'
import { cop } from '../../lib/format'
import { formatDay } from '../../lib/invoiceDisplay'
import { useLocations } from '../../lib/locations'

const plural = (count: number, one: string, many: string) => `${count.toLocaleString('es-CO')} ${count === 1 ? one : many}`

const cell = 'py-2 px-3'
const amount = `${cell} text-right whitespace-nowrap tabular-nums`
const heading = `${cell} font-medium`

/** Tabla simple del informe: encabezados, filas y una fila de totales. */
function Table({ head, children, foot, minWidth = 'min-w-[560px]' }: {
  head: { label: string; numeric?: boolean }[]
  children: ReactNode
  foot?: ReactNode
  minWidth?: string
}) {
  return <div className="overflow-x-auto print:overflow-visible"><table className={`w-full text-sm ${minWidth} print:min-w-0`}>
    <thead><tr className="text-left text-navy-500 border-b border-border-light">
      {head.map((column) => <th key={column.label} scope="col" className={`${heading} ${column.numeric ? 'text-right' : ''}`}>{column.label}</th>)}
    </tr></thead>
    <tbody>{children}</tbody>
    {foot && <tfoot><tr className="border-t-2 border-border font-semibold text-navy-700 bg-canvas">{foot}</tr></tfoot>}
  </table></div>
}

/**
 * Caja por sede (como el informe de Gema): lo facturado, lo que entró por pagos
 * de clientes y lo que salió de caja en el periodo, por sede, con su detalle y
 * lo que debería haber en caja. Facturas por emisión, ingresos por fecha de
 * pago (una factura pagada entra completa: no hay abonos), egresos por su fecha.
 */
export default function CashReport() {
  const toast = useToast()
  const canExport = useCanExport()
  const { invoiceVersion } = useCrm()
  const { locations } = useLocations()
  const [filters, setFilters] = useState<CashReportFilter>(() => ({ ...currentMonth(), locationId: '' }))
  const movements = useCashMovements(filters, String(invoiceVersion))
  const month = currentMonth()

  const data = movements.data
  const totals = summarizeCash(data)
  const byLocation = summarizeByLocation(data)
  const byMethod = summarizeByPaymentMethod(data)
  const sales = data.filter((row) => row.kind === 'sale')
  const income = data.filter((row) => row.kind === 'income')
  const outflows = data.filter((row) => row.kind === 'outflow')
  const validRange = Boolean(filters.from && filters.to && filters.from <= filters.to)
  const locationLabel = filters.locationId ? locations.find((location) => location.id === filters.locationId)?.name ?? 'Sede' : 'Todas las sedes'
  const state = { loading: movements.loading, error: movements.error }
  const exportDisabled = movements.loading || Boolean(movements.error)

  function exportReport() {
    try {
      downloadCashReport(data, { from: filters.from, to: filters.to, locationLabel })
      toast.success('Informe descargado')
    } catch {
      toast.error('No se pudo exportar el informe')
    }
  }

  const sumOf = (rows: CashMovement[]) => rows.reduce((total, row) => total + row.total, 0)

  return <div className="p-4 sm:p-6 max-w-[1500px] mx-auto print:p-0">
    <div className="flex flex-wrap items-end gap-x-6 gap-y-4 mb-5">
      <div className="mr-auto">
        <p className="text-sm print:hidden"><Link to="/reports" className="text-link-500 hover:text-link-600">← Informes</Link></p>
        <h1 className="text-xl font-semibold text-navy-700">Caja por sede</h1>
        <p className="text-sm text-navy-500 mt-0.5">
          {validRange ? `${formatDay(filters.from)} – ${formatDay(filters.to)}` : 'Elige un periodo'} · {locationLabel}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <label className="text-xs font-medium text-navy-500">Desde
          <Input type="date" required value={filters.from} max={filters.to || undefined}
            onChange={(e) => setFilters({ ...filters, from: e.target.value })} className="mt-1 block w-40" />
        </label>
        <label className="text-xs font-medium text-navy-500">Hasta
          <Input type="date" required value={filters.to} min={filters.from || undefined}
            onChange={(e) => setFilters({ ...filters, to: e.target.value })} className="mt-1 block w-40" />
        </label>
        {(filters.from !== month.from || filters.to !== month.to) && <button type="button" onClick={() => setFilters({ ...filters, ...month })}
          className="text-sm text-link-500 hover:text-link-600 pb-2">Este mes</button>}
        <label className="text-xs font-medium text-navy-500">Sede
          <Select value={filters.locationId} onChange={(locationId) => setFilters({ ...filters, locationId })} className="mt-1 block min-w-48"
            options={[{ value: '', label: 'Todas' }, ...locations.map((location) => ({ value: location.id, label: location.name }))]} />
        </label>
      </div>
      {validRange && <div className="flex items-center gap-2 print:hidden">
        <button type="button" onClick={() => window.print()} disabled={exportDisabled}
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-sm font-medium text-navy-700 hover:bg-canvas transition-colors disabled:opacity-50">
          Imprimir
        </button>
        {canExport && <ExportButton label="Exportar" busy={false} disabled={exportDisabled} onExport={exportReport}
          title={exportDisabled ? 'Espera a que terminen de cargar los datos' : 'Excel con resumen, sedes, facturas, ingresos, egresos y medios de pago'} />}
      </div>}
    </div>

    {!validRange
      ? <p className="rounded-lg border border-border-light bg-card p-8 text-center text-sm text-navy-500">Elige una fecha inicial y una final para ver el informe.</p>
      : <div className="grid gap-4 lg:grid-cols-2 print:block print:space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 lg:col-span-2 print:grid-cols-4">
          <KpiTile label="Total neto ventas" value={cop.format(totals.sales.total)} {...state}
            detail={`${plural(totals.sales.count, 'factura emitida', 'facturas emitidas')} (con IVA)`} />
          <KpiTile label="Total ingresos" value={cop.format(totals.income)} {...state}
            detail={`${plural(totals.incomeCount, 'pago recibido', 'pagos recibidos')}`} />
          <KpiTile label="Total egresos" value={cop.format(totals.outflows)} {...state}
            detail={`${plural(totals.outflowCount, 'salida de caja', 'salidas de caja')}`} />
          <KpiTile label="Total en caja" value={cop.format(totals.cash)} {...state} detail="Ingresos menos egresos del periodo" />
        </div>

        {!filters.locationId && <ReportWidget title="Resumen por sede" subtitle="Haz clic en una sede para ver solo sus movimientos"
          {...state} empty={!byLocation.length} emptyText="No hay movimientos en el periodo." className="lg:col-span-2"
          table={<Table head={[{ label: 'Sede' }, { label: 'Ventas', numeric: true }, { label: 'Ingresos', numeric: true },
            { label: 'Egresos', numeric: true }, { label: 'Total en caja', numeric: true }]}
          foot={<><th scope="row" className={`${cell} text-left`}>Totales</th><td className={amount}>{cop.format(totals.sales.total)}</td>
            <td className={amount}>{cop.format(totals.income)}</td><td className={amount}>{cop.format(totals.outflows)}</td>
            <td className={amount}>{cop.format(totals.cash)}</td></>}>
            {byLocation.map((row) => <tr key={row.key} className="border-b border-border-light hover:bg-canvas text-navy-700">
              <th scope="row" className={`${cell} text-left font-normal`}>
                {row.locationId
                  ? <button type="button" onClick={() => setFilters({ ...filters, locationId: row.locationId! })} className="text-link-500 hover:underline text-left">{row.name}</button>
                  : row.name}
              </th>
              <td className={amount}>{cop.format(row.sales)}</td>
              <td className={amount}>{cop.format(row.income)}</td>
              <td className={amount}>{cop.format(row.outflows)}</td>
              <td className={`${amount} font-medium`}>{cop.format(row.cash)}</td>
            </tr>)}
          </Table>} />}

        <ReportWidget title="Documentos de facturación" subtitle={`${plural(sales.length, 'factura emitida', 'facturas emitidas')} por fecha de emisión (sin borradores ni anuladas)`}
          {...state} empty={!sales.length} emptyText="No hay facturas emitidas en el periodo." className="lg:col-span-2"
          table={<Table minWidth="min-w-[860px]" head={[{ label: 'Documento' }, { label: 'Fecha' }, { label: 'Cliente' }, { label: 'Sede' },
            { label: 'Subtotal', numeric: true }, { label: 'Descuento', numeric: true }, { label: 'IVA', numeric: true }, { label: 'Total', numeric: true }]}
          foot={<><th scope="row" colSpan={4} className={`${cell} text-left`}>Totales</th>
            <td className={amount}>{cop.format(totals.sales.subtotal)}</td><td className={amount}>{cop.format(totals.sales.discountTotal)}</td>
            <td className={amount}>{cop.format(totals.sales.taxTotal)}</td><td className={amount}>{cop.format(totals.sales.total)}</td></>}>
            {sales.map((row) => <tr key={row.id} className="border-b border-border-light hover:bg-canvas text-navy-700">
              <th scope="row" className={`${cell} text-left font-normal`}><Link to={`/invoices/${row.id}`} className="text-link-500 hover:underline">{row.reference}</Link></th>
              <td className={`${cell} whitespace-nowrap`}>{formatDay(row.date)}</td>
              <td className={cell}>{row.clientName ?? '—'}</td>
              <td className={cell}>{row.locationName}</td>
              <td className={amount}>{cop.format(row.subtotal)}</td>
              <td className={amount}>{cop.format(row.discountTotal)}</td>
              <td className={amount}>{cop.format(row.taxTotal)}</td>
              <td className={`${amount} font-medium`}>{cop.format(row.total)}</td>
            </tr>)}
          </Table>} />

        <ReportWidget title="Salidas de caja (egresos)" subtitle={plural(outflows.length, 'egreso', 'egresos')}
          {...state} empty={!outflows.length} emptyText="No hay egresos en el periodo." className="lg:col-span-2"
          actions={<Link to="/egresos" className="text-sm text-link-500 hover:text-link-600 print:hidden">Ver egresos</Link>}
          table={<Table head={[{ label: 'Fecha' }, { label: 'Concepto' }, { label: 'Sede' }, { label: 'Método' }, { label: 'Valor', numeric: true }]}
          foot={<><th scope="row" colSpan={4} className={`${cell} text-left`}>Total egresos</th><td className={amount}>{cop.format(sumOf(outflows))}</td></>}>
            {outflows.map((row) => <tr key={row.id} className="border-b border-border-light hover:bg-canvas text-navy-700">
              <td className={`${cell} whitespace-nowrap`}>{formatDay(row.date)}</td>
              <td className={cell}>{row.reference}</td>
              <td className={cell}>{row.locationName}</td>
              <td className={cell}>{row.paymentMethodName ?? '—'}</td>
              <td className={amount}>{cop.format(row.total)}</td>
            </tr>)}
          </Table>} />

        <ReportWidget title="Pagos recibidos (ingresos)" subtitle={`${plural(income.length, 'factura pagada', 'facturas pagadas')} por fecha de pago`}
          {...state} empty={!income.length} emptyText="No se recibieron pagos en el periodo." className="lg:col-span-2"
          table={<Table head={[{ label: 'Fecha' }, { label: 'Factura' }, { label: 'Cliente' }, { label: 'Método' }, { label: 'Valor', numeric: true }]}
          foot={<><th scope="row" colSpan={4} className={`${cell} text-left`}>Total ingresos</th><td className={amount}>{cop.format(sumOf(income))}</td></>}>
            {income.map((row) => <tr key={row.id} className="border-b border-border-light hover:bg-canvas text-navy-700">
              <td className={`${cell} whitespace-nowrap`}>{formatDay(row.date)}</td>
              <td className={cell}><Link to={`/invoices/${row.id}`} className="text-link-500 hover:underline">{row.reference}</Link></td>
              <td className={cell}>{row.clientName ?? '—'}</td>
              <td className={cell}>{row.paymentMethodName ?? '—'}</td>
              <td className={amount}>{cop.format(row.total)}</td>
            </tr>)}
          </Table>} />

        <ReportWidget title="Entradas y salidas por medio de pago" subtitle="Ingresos y egresos según el método con que se pagaron"
          {...state} empty={!byMethod.length} emptyText="No hay ingresos ni egresos en el periodo."
          table={<Table minWidth="min-w-[420px]" head={[{ label: 'Método' }, { label: 'Entradas', numeric: true }, { label: 'Salidas', numeric: true }, { label: 'Neto', numeric: true }]}
          foot={<><th scope="row" className={`${cell} text-left`}>Totales</th><td className={amount}>{cop.format(totals.income)}</td>
            <td className={amount}>{cop.format(totals.outflows)}</td><td className={amount}>{cop.format(totals.cash)}</td></>}>
            {byMethod.map((row) => <tr key={row.name} className="border-b border-border-light hover:bg-canvas text-navy-700">
              <th scope="row" className={`${cell} text-left font-normal`}>{row.name}</th>
              <td className={amount}>{cop.format(row.income)}</td>
              <td className={amount}>{cop.format(row.outflows)}</td>
              <td className={`${amount} font-medium`}>{cop.format(row.net)}</td>
            </tr>)}
          </Table>} />

        <ReportWidget title="Totales finales" subtitle={locationLabel} {...state} empty={false} emptyText=""
          table={<table className="w-full text-sm"><tbody>
            {([
              ['Total neto ventas', totals.sales.total],
              ['Total ingresos', totals.income],
              ['Total egresos', totals.outflows],
              ['Total ingresos menos facturado', totals.incomeMinusSales],
            ] as const).map(([label, value]) => <tr key={label} className="border-b border-border-light text-navy-700">
              <th scope="row" className={`${cell} text-left font-normal`}>{label}</th>
              <td className={amount}>{cop.format(value)}</td>
            </tr>)}
            <tr className="border-t-2 border-border font-semibold text-navy-700 bg-canvas">
              <th scope="row" className={`${cell} text-left`}>Total en caja (ingresos menos egresos)</th>
              <td className={amount}>{cop.format(totals.cash)}</td>
            </tr>
          </tbody></table>} />

        <p className="lg:col-span-2 text-xs text-navy-500">
          Las facturas cuentan por su fecha de emisión y los ingresos por su fecha de pago: una factura emitida en un periodo
          y pagada en otro aparece como venta en el primero y como ingreso en el segundo. Un pago registra la factura completa
          (no hay abonos). El total en caja solo considera los movimientos del periodo, sin saldo inicial.
        </p>
      </div>}
  </div>
}

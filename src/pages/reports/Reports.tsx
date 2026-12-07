import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { cop } from '../../lib/format'
import { DealPerformanceWidget } from '../../components/reports/DealPerformanceWidget'
import { ExportButton } from '../../components/reports/ExportButton'
import { KpiTile } from '../../components/reports/KpiTile'
import { ProductSalesWidget } from '../../components/reports/ProductSalesWidget'
import { ReportFilters } from '../../components/reports/ReportFilters'
import { SalesByOwnerWidget } from '../../components/reports/SalesByOwnerWidget'
import { percent } from '../../components/reports/chartTheme'
import { useCanExport, useDealReport, useInvoiceReport, useProductSales, type ReportFilterValue } from '../../hooks/useSalesReports'
import { currentMonth } from '../../lib/dateRange'
import { formatDay } from '../../lib/invoiceDisplay'
import { downloadReport, reportExportRows, requestReportExport, SYNC_EXPORT_MAX_ROWS, type ReportExportKind } from '../../lib/reportExport'

const plural = (count: number, one: string, many: string) => `${count.toLocaleString('es-CO')} ${count === 1 ? one : many}`

/**
 * Panel de informes: una barra de filtros (periodo y asesor) que controla
 * métricas clave, rendimiento de negocios, ventas por asesor y por producto.
 * Negocios por fecha de creación; facturas por fecha de emisión.
 */
export default function Reports() {
  const { users, userById, pipelines, stages, fieldsFor } = useCrm()
  const toast = useToast()
  const canExport = useCanExport()
  const [exporting, setExporting] = useState<ReportExportKind | null>(null)
  const [filters, setFilters] = useState<ReportFilterValue>(() => ({ ...currentMonth(), ownerId: '' }))
  const deals = useDealReport(filters)
  const invoices = useInvoiceReport(filters)
  const products = useProductSales(filters)

  const won = deals.data.filter((deal) => deal.stageOutcome === 'won')
  const wonAmount = won.reduce((sum, deal) => sum + deal.amount, 0)
  const invoiced = invoices.data.reduce((sum, invoice) => sum + invoice.total, 0)
  const paid = invoices.data.reduce((sum, invoice) => sum + invoice.paidTotal, 0)
  const paidCount = invoices.data.filter((invoice) => invoice.status === 'paid').length

  // El equipo activo y los asesores que ya no están en él pero aparecen en el periodo.
  const former = new Map<string, string>()
  for (const row of [...invoices.data, ...deals.data]) {
    if (!userById(row.ownerId) && !former.has(row.ownerId)) former.set(row.ownerId, `${row.ownerName ?? 'Usuario'} (inactivo)`)
  }
  const owners = [...users.map((user) => ({ id: user.id, name: user.name })), ...[...former].map(([id, name]) => ({ id, name }))]
  const validRange = Boolean(filters.from && filters.to && filters.from <= filters.to)
  const ownerLabel = filters.ownerId ? owners.find((owner) => owner.id === filters.ownerId)?.name ?? 'Asesor' : 'Todos'

  /**
   * Exporta con los filtros actuales. Hasta SYNC_EXPORT_MAX_ROWS filas arma el
   * .xlsx aquí con lo que el panel ya cargó; más que eso, lo pide en segundo
   * plano (export-reports) y llega por correo.
   */
  async function exportReport(kind: ReportExportKind) {
    const rows = reportExportRows(kind, { deals: deals.data.length, invoices: invoices.data.length, products: products.data.length })
    setExporting(kind)
    try {
      if (rows <= SYNC_EXPORT_MAX_ROWS) {
        const pipelineIndex = new Map(pipelines.map((pipeline, index) => [pipeline.id, index]))
        downloadReport({
          kind, from: filters.from, to: filters.to, ownerLabel,
          deals: deals.data, invoices: invoices.data, products: products.data,
          stageOrder: Object.fromEntries(stages.map((stage) => [stage.id, (pipelineIndex.get(stage.pipelineId) ?? 999) * 1000 + stage.position])),
          fieldLabels: Object.fromEntries(fieldsFor('deal').map((field) => [field.key, field.label])),
        })
        toast.success('Informe descargado')
      } else {
        const email = await requestReportExport(kind, filters)
        toast.success('Tu exportación se está procesando. Recibirás un correo cuando esté lista.', {
          description: `${rows.toLocaleString('es-CO')} filas · se enviará a ${email}`, duration: 8000,
        })
      }
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo exportar el informe')
    } finally {
      setExporting(null)
    }
  }
  const loadingAny = deals.loading || invoices.loading || products.loading
  const failedAny = Boolean(deals.error || invoices.error || products.error)
  const exportButton = (kind: ReportExportKind, label: string, includes: string) => canExport && <ExportButton label={label}
    busy={exporting === kind} disabled={exporting !== null || loadingAny || failedAny}
    title={loadingAny ? 'Espera a que terminen de cargar los datos' : failedAny ? 'Algún dato no cargó; recarga la página' : `Excel con ${includes}, con los filtros actuales`}
    onExport={() => void exportReport(kind)} />

  return <div className="p-4 sm:p-6 max-w-[1500px] mx-auto">
    <div className="flex flex-wrap items-end gap-x-6 gap-y-4 mb-5">
      <div className="mr-auto">
        <h1 className="text-xl font-semibold text-navy-700">Informes</h1>
        <p className="text-sm text-navy-500 mt-0.5">
          {validRange ? `${formatDay(filters.from)} – ${formatDay(filters.to)}` : 'Elige un periodo'}
          {filters.ownerId && ` · ${ownerLabel}`}
        </p>
      </div>
      <Link to="/reports/caja" className="text-sm text-link-500 hover:text-link-600 pb-2">Caja por sede →</Link>
      <ReportFilters value={filters} onChange={setFilters} owners={owners} />
      {validRange && exportButton('general', 'Exportar informe', 'resumen, etapas, productos, asesores, facturas y negocios')}
    </div>

    {!validRange
      ? <p className="rounded-lg border border-border-light bg-card p-8 text-center text-sm text-navy-500">Elige una fecha inicial y una final para ver los informes.</p>
      : <div className="grid gap-4 lg:grid-cols-2">
        <div className="grid gap-4 sm:grid-cols-3 lg:col-span-2">
          <KpiTile label="Ventas totales" value={cop.format(wonAmount)} loading={deals.loading} error={deals.error}
            detail={`${plural(won.length, 'negocio ganado', 'negocios ganados')} de los creados en el periodo`} />
          <KpiTile label="Total facturado" value={cop.format(invoiced)} loading={invoices.loading} error={invoices.error}
            detail={`${plural(invoices.data.length, 'factura emitida', 'facturas emitidas')} (con IVA)`} />
          <KpiTile label="Total pagado" value={cop.format(paid)} loading={invoices.loading} error={invoices.error}
            detail={invoiced ? `${percent.format(paid / invoiced)} de lo facturado · ${plural(paidCount, 'factura pagada', 'facturas pagadas')}` : 'Sin facturas en el periodo'} />
        </div>
        <DealPerformanceWidget deals={deals.data} loading={deals.loading} error={deals.error} />
        <ProductSalesWidget products={products.data} loading={products.loading} error={products.error} />
        <SalesByOwnerWidget invoices={invoices.data} loading={invoices.loading} error={invoices.error}
          onSelectOwner={filters.ownerId ? undefined : (ownerId) => setFilters((prev) => ({ ...prev, ownerId }))}
          actions={exportButton('owners', 'Exportar', 'el resumen por asesor y el detalle de facturas')}
          className="lg:col-span-2" />
      </div>}
  </div>
}

import type { ReactNode } from 'react'
import { useCrm } from '../../context/CrmContext'
import { ReportWidget } from './ReportWidget'
import { SalesByOwnerTable } from './SalesByOwnerTable'
import { summarizeInvoicesByOwner, type InvoiceReportRow, type OwnerInvoiceSummary } from '../../lib/salesReportRepository'

/** Ventas por asesor: facturas emitidas y pagadas del periodo agrupadas por su asesor, de mayor a menor total. */
export function SalesByOwnerWidget({ invoices, loading, error, onSelectOwner, actions, className }: {
  invoices: InvoiceReportRow[]
  loading: boolean
  error: string
  /** Sin él (ya hay un asesor elegido) los nombres no son enlaces. */
  onSelectOwner?: (ownerId: string) => void
  /** Acciones del encabezado (botón «Exportar»). */
  actions?: ReactNode
  className?: string
}) {
  const { userById } = useCrm()
  const rows = summarizeInvoicesByOwner(invoices).sort((a, b) => b.total - a.total)
  const nameOf = (row: OwnerInvoiceSummary) => userById(row.ownerId)?.name ?? row.ownerName ?? 'Usuario'
  return <ReportWidget title="Ventas por asesor" subtitle="Facturas emitidas y pagadas por fecha de emisión"
    className={className} actions={actions} loading={loading} error={error} empty={rows.length === 0} emptyText="Sin facturas emitidas ni pagadas en el periodo."
    table={<SalesByOwnerTable compact rows={rows} nameOf={nameOf} onSelectOwner={onSelectOwner} />} />
}

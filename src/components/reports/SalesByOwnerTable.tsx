import { cop } from '../../lib/format'
import type { OwnerInvoiceSummary } from '../../lib/salesReportRepository'

/**
 * Ventas por asesor: facturas, subtotal (antes de impuestos), total (con
 * impuestos y descuentos) y pagado, con una fila de totales al final.
 */
export function SalesByOwnerTable({ rows, nameOf, onSelectOwner, compact = false }: {
  rows: OwnerInvoiceSummary[]
  /** Filas y encabezados más bajos (panel del tablero). */
  compact?: boolean
  /** Nombre del asesor (el del informe si ya no está en el equipo). */
  nameOf: (row: OwnerInvoiceSummary) => string
  onSelectOwner?: (ownerId: string) => void
}) {
  const totals = rows.reduce((acc, row) => ({
    invoices: acc.invoices + row.invoices, subtotal: acc.subtotal + row.subtotal,
    total: acc.total + row.total, paidTotal: acc.paidTotal + row.paidTotal,
  }), { invoices: 0, subtotal: 0, total: 0, paidTotal: 0 })
  const cell = compact ? 'py-2 px-3' : 'py-2.5 px-4'
  const amount = `${cell} text-right whitespace-nowrap tabular-nums`
  const heading = `${cell} font-medium ${compact ? 'text-xs' : ''}`

  return <div className="overflow-x-auto"><table className={`w-full text-sm ${compact ? 'min-w-[560px]' : 'min-w-[640px]'}`}>
    <thead><tr className="text-left text-navy-500 border-b border-border-light">
      <th scope="col" className={heading}>Asesor</th>
      <th scope="col" className={`${heading} text-right`}>Cantidad de facturas</th>
      <th scope="col" className={`${heading} text-right`}>Subtotal (antes de impuestos)</th>
      <th scope="col" className={`${heading} text-right`}>Total</th>
      <th scope="col" className={`${heading} text-right`}>Pagado</th>
    </tr></thead>
    <tbody>{rows.map((row) => <tr key={row.ownerId} className="border-b border-border-light hover:bg-canvas">
      <th scope="row" className={`${cell} text-left font-normal`}>
        {onSelectOwner
          ? <button type="button" onClick={() => onSelectOwner(row.ownerId)} className="text-link-500 hover:underline text-left">{nameOf(row)}</button>
          : <span className="text-navy-700">{nameOf(row)}</span>}
      </th>
      <td className={`${amount} text-navy-700`}>{row.invoices}</td>
      <td className={`${amount} text-navy-700`}>{cop.format(row.subtotal)}</td>
      <td className={`${amount} text-navy-700 font-medium`}>{cop.format(row.total)}</td>
      <td className={`${amount} text-navy-700`}>{cop.format(row.paidTotal)}</td>
    </tr>)}</tbody>
    <tfoot><tr className="border-t-2 border-border font-semibold text-navy-700 bg-canvas">
      <th scope="row" className={`${cell} text-left`}>Totales</th>
      <td className={amount}>{totals.invoices}</td>
      <td className={amount}>{cop.format(totals.subtotal)}</td>
      <td className={amount}>{cop.format(totals.total)}</td>
      <td className={amount}>{cop.format(totals.paidTotal)}</td>
    </tr></tfoot>
  </table></div>
}

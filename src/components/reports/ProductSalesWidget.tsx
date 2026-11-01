import { cop } from '../../lib/format'
import { HorizontalBarChart } from './HorizontalBarChart'
import { ReportWidget } from './ReportWidget'
import { cssColor, useTheme } from '../../lib/theme'
import type { ProductSales } from '../../lib/salesReportRepository'

// Más de 8 barras se vuelven ilegibles: el resto se agrupa en «Otros» (la tabla los muestra todos).
const TOP = 8

/** Ventas por producto o servicio: subtotal (antes de IVA) de las líneas de las facturas del periodo. */
export function ProductSalesWidget({ products, loading, error }: { products: ProductSales[]; loading: boolean; error: string }) {
  // El color de la serie es el acento de enlaces del tema: en modo oscuro se aclara para contrastar.
  useTheme()
  const seriesColor = cssColor('link-500')
  const top = products.slice(0, TOP)
  const rest = products.slice(TOP)
  const bars = [
    ...top.map((product) => ({
      key: product.productId ?? `linea:${product.name}`, label: product.name, value: product.subtotal, color: seriesColor,
      details: [`${product.invoices} ${product.invoices === 1 ? 'factura' : 'facturas'} · cantidad ${product.quantity.toLocaleString('es-CO')}`,
        `Con IVA ${cop.format(product.total)}`],
    })),
    ...(rest.length ? [{
      key: 'otros', label: `Otros (${rest.length})`, value: rest.reduce((sum, product) => sum + product.subtotal, 0), color: seriesColor,
      details: [`Con IVA ${cop.format(rest.reduce((sum, product) => sum + product.total, 0))}`],
    }] : []),
  ]
  const totals = products.reduce((acc, product) => ({ subtotal: acc.subtotal + product.subtotal, total: acc.total + product.total }), { subtotal: 0, total: 0 })

  const table = <div className="overflow-x-auto max-h-96"><table className="w-full text-sm">
    <thead className="sticky top-0 bg-card"><tr className="text-left text-navy-500 border-b border-border-light">
      <th scope="col" className="py-2 pr-3 font-medium">Producto o servicio</th>
      <th scope="col" className="py-2 px-3 font-medium text-right">Cantidad</th>
      <th scope="col" className="py-2 px-3 font-medium text-right">Subtotal</th>
      <th scope="col" className="py-2 pl-3 font-medium text-right">Total</th>
    </tr></thead>
    <tbody>{products.map((product) => <tr key={product.productId ?? `linea:${product.name}`} className="border-b border-border-light">
      <th scope="row" className="py-2 pr-3 text-left font-normal text-navy-700">
        {product.name}{!product.productId && <span className="text-navy-300"> · sin catálogo</span>}
      </th>
      <td className="py-2 px-3 text-right tabular-nums text-navy-700">{product.quantity.toLocaleString('es-CO')}</td>
      <td className="py-2 px-3 text-right tabular-nums text-navy-700">{cop.format(product.subtotal)}</td>
      <td className="py-2 pl-3 text-right tabular-nums text-navy-700">{cop.format(product.total)}</td>
    </tr>)}</tbody>
    <tfoot><tr className="font-semibold text-navy-700 border-t border-border">
      <th scope="row" colSpan={2} className="py-2 pr-3 text-left">Totales</th>
      <td className="py-2 px-3 text-right tabular-nums">{cop.format(totals.subtotal)}</td>
      <td className="py-2 pl-3 text-right tabular-nums">{cop.format(totals.total)}</td>
    </tr></tfoot>
  </table></div>

  return <ReportWidget title="Ventas por producto o servicio" subtitle="Subtotal antes de IVA de las líneas de facturas emitidas y pagadas"
    loading={loading} error={error} empty={products.length === 0} emptyText="Sin líneas facturadas en el periodo."
    chart={<HorizontalBarChart data={bars} ariaLabel="Ventas por producto o servicio" formatValue={(value) => `Subtotal ${cop.format(value)}`} />}
    table={table} />
}

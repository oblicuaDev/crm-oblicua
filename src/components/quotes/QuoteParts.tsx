import { Badge, Card } from '../ui'
import { cop } from '../../lib/format'
import { isPastDue } from '../../lib/quoteRepository'
import { statusTone } from '../../pages/quotes/quoteStatus'
import { QUOTE_STATUS_LABELS, type Quote } from '../../types'

/** Estado de la cotización; una enviada con la validez vencida lo indica aparte. */
export function QuoteStatusBadge({ quote }: { quote: Pick<Quote, 'status' | 'expiresOn'> }) {
  return <span className="inline-flex items-center gap-2 whitespace-nowrap">
    <Badge tone={statusTone[quote.status]}>{QUOTE_STATUS_LABELS[quote.status]}</Badge>
    {isPastDue(quote) && <span className="text-xs font-medium text-danger-600">Validez vencida</span>}
  </span>
}

/** Subtotal, descuentos, IVA y total (los calcula la base a partir de las líneas). */
export function QuoteSummaryCard({ totals }: { totals: Pick<Quote, 'subtotal' | 'discountTotal' | 'taxTotal' | 'total'> }) {
  const row = (label: string, value: string, strong = false) => <div className={`flex items-baseline gap-3 px-5 py-3.5 ${strong ? 'font-semibold' : ''}`}>
    <span className="text-navy-700">{label}</span>
    <span aria-hidden="true" className={`flex-1 border-b ${strong ? 'border-navy-300' : 'border-dotted border-navy-300'}`} />
    <span className="text-navy-700">{value}</span>
  </div>
  return <Card className="text-sm divide-y divide-border-light">
    <h3 className="px-5 py-4 text-lg font-semibold text-navy-700">Resumen</h3>
    {row('Subtotal', cop.format(totals.subtotal + totals.discountTotal))}
    {totals.discountTotal > 0 && row('Descuentos', `− ${cop.format(totals.discountTotal)}`)}
    {totals.taxTotal > 0 && row('IVA', cop.format(totals.taxTotal))}
    {row('Total', cop.format(totals.total), true)}
  </Card>
}

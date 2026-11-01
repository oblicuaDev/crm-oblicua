import { useNavigate } from 'react-router-dom'
import { useInvoiceList } from '../../hooks/useInvoices'
import { INVOICE_STATUS_LABELS } from '../../types'
import { AssociationCard } from '../record/RecordParts'
import { cop } from '../../lib/format'
import { formatDay } from '../../lib/invoiceDisplay'

/** Facturas de un registro (las 20 más recientes), en la columna de asociaciones de su ficha. */
export default function RecordInvoices({ objectType, objectId }: { objectType: 'contact' | 'company' | 'deal'; objectId: string }) {
  const navigate = useNavigate()
  const list = useInvoiceList({ record: { type: objectType, id: objectId }, sort: 'issueDate', desc: true }, 0, 20)
  return <AssociationCard title="Facturas" loading={list.loading}
    onAdd={() => navigate(`/invoices/new?${objectType}=${objectId}`)}
    items={list.invoices.map((invoice) => ({
      id: invoice.id,
      title: `${invoice.number} · ${cop.format(invoice.total)}`,
      subtitle: `${INVOICE_STATUS_LABELS[invoice.status]} · ${formatDay(invoice.issueDate)}`,
      to: `/invoices/${invoice.id}`,
    }))} />
}

import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useInvoiceList } from '../../hooks/useInvoices'
import { useQuoteList } from '../../hooks/useQuotes'
import { useRecordLinks, useRecordsById } from '../../hooks/useRecordData'
import type { AssociableType } from '../../lib/associationRepository'
import { formatDay } from '../../lib/invoiceDisplay'
import { INVOICE_STATUS_LABELS, QUOTE_STATUS_LABELS, type CustomField } from '../../types'
import { Button, Card, Skeleton } from '../ui'
import { cop } from '../../lib/format'
import { ActivityTimeline } from './RecordParts'

export type InfoItem = { label: string; value: ReactNode }

const TABS = [
  { value: 'activity', label: 'Actividad' },
  { value: 'info', label: 'Información' },
  { value: 'revenue', label: 'Ingresos' },
  { value: 'advanced', label: 'Avanzado' },
] as const

type RecordTab = typeof TABS[number]['value']

function customValue(field: CustomField, stored: string | undefined) {
  if (field.type === 'checkbox') return stored === 'true' ? 'Sí' : 'No'
  if (!stored) return '—'
  return field.type === 'date' ? formatDay(stored) : stored
}

/** «Información clave» a dos columnas, solo de lectura: se edita en la columna izquierda. */
function RecordInfo({ objectType, objectId, items }: { objectType: AssociableType; objectId: string; items: InfoItem[] }) {
  const { fieldsFor, valuesFor } = useCrm()
  const values = valuesFor(objectType, objectId)
  const rows = [...items, ...fieldsFor(objectType).filter((field) => !field.groupId && field.type !== 'file')
    .map((field) => ({ label: field.label, value: customValue(field, values[field.key]) }))]
  return <section aria-label="Información clave">
    <h2 className="text-lg font-semibold text-navy-700 mb-4">Información clave</h2>
    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
      {rows.map((row) => <div key={row.label} className="min-w-0">
        <dt className="text-xs text-navy-500">{row.label}</dt>
        <dd className="text-sm text-navy-700 break-words whitespace-pre-wrap">{row.value}</dd>
      </div>)}
    </dl>
  </section>
}

function RevenueStat({ label, amount, count, loading }: { label: string; amount: number; count: number; loading: boolean }) {
  return <Card className="p-4">
    <p className="text-xs text-navy-500">{label}</p>
    {loading ? <Skeleton className="h-7 w-2/3 mt-1" /> : <>
      <p className="text-xl font-semibold text-navy-700 mt-0.5">{cop.format(amount)}</p>
      <p className="text-xs text-navy-500">{count} {count === 1 ? 'negocio' : 'negocios'}</p>
    </>}
  </Card>
}

function RevenueRow({ to, title, detail, amount }: { to: string; title: string; detail: string; amount: number }) {
  return <li><Link to={to} className="flex items-center gap-3 rounded-md border border-border-light p-2.5 hover:bg-canvas">
    <span className="min-w-0">
      <span className="block text-sm font-medium text-link-500 truncate">{title}</span>
      <span className="block text-xs text-navy-500">{detail}</span>
    </span>
    <span className="ml-auto shrink-0 text-sm text-navy-700">{cop.format(amount)}</span>
  </Link></li>
}

const INVOICE_PAGE = 20

/** Montos de los negocios del registro (o del propio negocio) y sus documentos. */
function RecordRevenue({ objectType, objectId }: { objectType: AssociableType; objectId: string }) {
  const { stageById } = useCrm()
  const { idsOf, loading: linksLoading } = useRecordLinks(objectType, objectId)
  const deals = useRecordsById('deal', objectType === 'deal' ? [objectId] : idsOf('deal'))
  const won = deals.records.filter((deal) => stageById(deal.stageId)?.outcome === 'won')
  const sum = (items: { amount: number }[]) => items.reduce((total, item) => total + item.amount, 0)
  const dealsLoading = linksLoading || deals.loading

  const [invoiceLimit, setInvoiceLimit] = useState(INVOICE_PAGE)
  const invoices = useInvoiceList({ record: { type: objectType, id: objectId }, sort: 'issueDate', desc: true }, 0, invoiceLimit)
  const [quoteLimit, setQuoteLimit] = useState(INVOICE_PAGE)
  const quotes = useQuoteList({ record: { type: objectType, id: objectId }, sort: 'issueDate', desc: true }, 0, quoteLimit)
  const noDocuments = invoices.invoices.length === 0 && quotes.quotes.length === 0

  return <section aria-label="Ingresos" className="space-y-5">
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <RevenueStat label="Negocios creados" amount={sum(deals.records)} count={deals.records.length} loading={dealsLoading} />
      <RevenueStat label="Negocios cerrados" amount={sum(won)} count={won.length} loading={dealsLoading} />
    </div>
    {invoices.error && <p role="alert" className="text-sm text-danger-500">{invoices.error}</p>}
    {invoices.invoices.length > 0 && <div>
      <h2 className="text-base font-semibold text-navy-700 mb-2">Facturas <span className="font-normal text-navy-500">({invoices.total})</span></h2>
      <ul className="space-y-2">{invoices.invoices.map((invoice) => <RevenueRow key={invoice.id} to={`/invoices/${invoice.id}`} title={invoice.number}
        detail={`${INVOICE_STATUS_LABELS[invoice.status]} · ${formatDay(invoice.issueDate)}`} amount={invoice.total} />)}</ul>
      {invoices.total > invoices.invoices.length && <div className="mt-3 text-center">
        <Button disabled={invoices.loading} onClick={() => setInvoiceLimit((limit) => limit + INVOICE_PAGE)}>{invoices.loading ? 'Cargando…' : 'Ver más facturas'}</Button>
      </div>}
    </div>}
    {quotes.error && <p role="alert" className="text-sm text-danger-500">{quotes.error}</p>}
    {quotes.quotes.length > 0 && <div>
      <h2 className="text-base font-semibold text-navy-700 mb-2">Cotizaciones <span className="font-normal text-navy-500">({quotes.total})</span></h2>
      <ul className="space-y-2">{quotes.quotes.map((quote) => <RevenueRow key={quote.id} to={`/quotes/${quote.id}`} title={quote.title}
        detail={`${quote.number} · ${QUOTE_STATUS_LABELS[quote.status]} · ${formatDay(quote.issueDate)}`} amount={quote.total} />)}</ul>
      {quotes.total > quotes.quotes.length && <div className="mt-3 text-center">
        <Button disabled={quotes.loading} onClick={() => setQuoteLimit((limit) => limit + INVOICE_PAGE)}>{quotes.loading ? 'Cargando…' : 'Ver más cotizaciones'}</Button>
      </div>}
    </div>}
    {noDocuments && !invoices.loading && !quotes.loading && !invoices.error && !quotes.error && <p className="py-8 text-center text-sm text-navy-500">Este registro no tiene facturas ni cotizaciones.</p>}
  </section>
}

/** Pestañas de la columna central de la ficha; siempre abre en «Actividad». */
export default function RecordTabs({ objectType, objectId, info, description, showActivity }: {
  objectType: AssociableType
  objectId: string
  /** Campos base de «Información clave». */
  info: InfoItem[]
  /** Texto bajo el título de la cronología. */
  description: string
  /** Al registrar una nota, llamada o tarea se pasa a «Actividad» para ver el resultado. */
  showActivity: boolean
}) {
  const [tab, setTab] = useState<RecordTab>('activity')
  const [lastShowActivity, setLastShowActivity] = useState(showActivity)
  if (showActivity !== lastShowActivity) {
    setLastShowActivity(showActivity)
    if (showActivity) setTab('activity')
  }

  return <>
    <div role="tablist" aria-label="Secciones del registro" className="flex overflow-x-auto border-b border-border mb-4">
      {TABS.map(({ value, label }) => <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)}
        className={`shrink-0 whitespace-nowrap px-4 py-2 text-sm -mb-px border-b-2 ${tab === value ? 'border-accent-500 text-navy-700 font-medium' : 'border-transparent text-navy-500 hover:text-navy-700'}`}>{label}</button>)}
    </div>
    <div role="tabpanel" aria-label={TABS.find((item) => item.value === tab)?.label}>
      {tab === 'info' && <RecordInfo objectType={objectType} objectId={objectId} items={info} />}
      {tab === 'activity' && <ActivityTimeline objectType={objectType} objectId={objectId} description={description} />}
      {tab === 'revenue' && <RecordRevenue objectType={objectType} objectId={objectId} />}
      {tab === 'advanced' && <p className="py-16 text-center text-sm text-navy-500">Próximamente</p>}
    </div>
  </>
}

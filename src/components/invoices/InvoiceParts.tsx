import { useState } from 'react'
import { Link } from 'react-router-dom'
import { recordHit, useRecord, useRecordSearch } from '../../hooks/useRecordData'
import { isOverdue } from '../../lib/invoiceDisplay'
import { INVOICE_STATUS_LABELS, type Invoice, type InvoiceStatus } from '../../types'
import { Input } from '../ui'

const STATUS_DOTS: Record<InvoiceStatus, string> = {
  draft: 'bg-navy-300', issued: 'bg-tan-300', paid: 'bg-success-500', cancelled: 'bg-danger-500',
}

/** Estado con un punto de color, como en HubSpot; una abierta vencida lo indica aparte. */
export function InvoiceStatusBadge({ invoice }: { invoice: Pick<Invoice, 'status' | 'dueDate'> }) {
  return <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm text-navy-700">
    <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOTS[invoice.status]}`} />
    {INVOICE_STATUS_LABELS[invoice.status]}
    {isOverdue(invoice) && <span className="text-xs font-medium text-danger-600">· Atrasado</span>}
  </span>
}

type RecordType = 'contact' | 'company' | 'deal'

/** Nombre de un registro enlazado a su ficha (o «—»). */
export function RecordLink({ type, id }: { type: RecordType; id?: string }) {
  const { record } = useRecord(type, id)
  if (!id) return <span className="text-navy-500">—</span>
  if (!record) return <span className="text-navy-500">…</span>
  const hit = recordHit(type, record)
  return <Link to={hit.to} className="text-link-500 hover:text-link-600 hover:underline">{hit.title}</Link>
}

/** Cliente de la factura: la empresa y, si hay, el contacto. */
export function InvoiceClient({ invoice }: { invoice: Pick<Invoice, 'contactId' | 'companyId'> }) {
  return <span className="whitespace-nowrap">
    {invoice.companyId && <RecordLink type="company" id={invoice.companyId} />}
    {invoice.companyId && invoice.contactId && <span className="text-navy-500"> · </span>}
    {invoice.contactId && <RecordLink type="contact" id={invoice.contactId} />}
  </span>
}

const PLACEHOLDERS: Record<RecordType, string> = { contact: 'Buscar contacto…', company: 'Buscar empresa…', deal: 'Buscar negocio…' }

/** Selector de un registro con búsqueda en la base (escala a cuentas con muchos registros). */
export function RecordSearchSelect({ type, value, onChange, disabled = false, label }: {
  type: RecordType
  value: string
  onChange: (id: string) => void
  disabled?: boolean
  label: string
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const { record } = useRecord(type, value || undefined)
  const search = useRecordSearch(type, query, 8, open && !value)

  if (value) {
    const hit = record ? recordHit(type, record) : undefined
    return <div className="flex items-center gap-2 rounded-md border border-border-light px-3 py-2 text-sm">
      <span className="min-w-0 flex-1 truncate">
        {hit ? <><span className="text-navy-700">{hit.title}</span>{type !== 'deal' && <span className="text-xs text-navy-500"> · {hit.subtitle}</span>}</> : <span className="text-navy-500">Cargando…</span>}
      </span>
      {!disabled && <button type="button" onClick={() => onChange('')} aria-label={`Quitar ${label.toLowerCase()}`} className="text-navy-500 hover:text-danger-500 leading-none">×</button>}
    </div>
  }
  return <div className="relative">
    <Input value={query} disabled={disabled} placeholder={PLACEHOLDERS[type]} aria-label={label}
      onChange={(e) => { setQuery(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)}
      onBlur={() => setTimeout(() => setOpen(false), 150)} />
    {open && <ul className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto rounded-md border border-border-light bg-white shadow-lg py-1">
      {search.records.map((item) => {
        const hit = recordHit(type, item)
        return <li key={item.id}><button type="button" onMouseDown={(e) => e.preventDefault()}
          onClick={() => { onChange(item.id); setQuery(''); setOpen(false) }} className="w-full text-left px-3 py-1.5 hover:bg-canvas">
          <span className="block text-sm text-navy-700">{hit.title}</span>
          {type !== 'deal' && <span className="block text-xs text-navy-500">{hit.subtitle}</span>}
        </button></li>
      })}
      {search.loading && search.records.length === 0 && <li className="px-3 py-1.5 text-xs text-navy-500">Buscando…</li>}
      {!search.loading && search.records.length === 0 && <li className="px-3 py-1.5 text-xs text-navy-500">Sin resultados.</li>}
    </ul>}
  </div>
}

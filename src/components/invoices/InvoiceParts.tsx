import { useState } from 'react'
import { Link } from 'react-router-dom'
import { recordHit, useRecord, useRecordSearch } from '../../hooks/useRecordData'
import { isOverdue } from '../../lib/invoiceDisplay'
import { cop } from '../../lib/format'
import { INVOICE_STATUS_LABELS, type Invoice, type InvoiceStatus, type Product } from '../../types'
import { Input } from '../ui'
import { TrashIcon } from '../icons'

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
    {open && <ul className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto rounded-md border border-border-light bg-card shadow-lg py-1">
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

const normalize = (value: string) => value.toLocaleLowerCase('es-CO').normalize('NFD').replace(/[̀-ͯ]/g, '')

/**
 * Buscador de la biblioteca de productos: filtra por código, nombre o descripción mientras se
 * escribe (cada palabra debe aparecer, sin importar tildes), en vez de una lista larga.
 */
export function ProductPicker({ products, onPick, disabled = false, placeholder, className = '' }: {
  products: Product[]
  onPick: (productId: string) => void
  disabled?: boolean
  placeholder: string
  className?: string
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const terms = normalize(query).split(/\s+/).filter(Boolean)
  const matches = products.filter((product) => {
    const text = normalize(`${product.code ?? ''} ${product.name} ${product.description ?? ''}`)
    return terms.every((term) => text.includes(term))
  })

  function pick(product: Product) {
    onPick(product.id)
    setQuery('')
    setOpen(false)
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, matches.length - 1)) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
    else if (event.key === 'Enter' && open && matches[active]) { event.preventDefault(); pick(matches[active]) }
    else if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false) }
  }

  return <div className={`relative ${className}`}>
    <Input value={query} disabled={disabled} placeholder={placeholder} aria-label={placeholder} role="combobox"
      aria-expanded={open} aria-autocomplete="list" type="search"
      onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true) }} onFocus={() => setOpen(true)}
      onClick={() => setOpen(true)} onKeyDown={onKeyDown} onBlur={() => setTimeout(() => setOpen(false), 150)} />
    {open && <ul role="listbox" className="absolute z-30 mt-1 w-full min-w-72 max-h-72 overflow-y-auto rounded-md border border-border-light bg-card shadow-lg py-1 text-left">
      {matches.slice(0, 50).map((product, index) => <li key={product.id} role="option" aria-selected={index === active}>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => pick(product)}
          className={`w-full text-left px-3 py-1.5 ${index === active ? 'bg-canvas' : ''}`}>
          <span className="block text-sm text-navy-700">{product.code && <span className="text-navy-500">{product.code} · </span>}{product.name}</span>
          <span className="block text-xs text-navy-500">{cop.format(product.unitPrice)}{product.unit ? ` · por ${product.unit}` : ''}</span>
        </button>
      </li>)}
      {matches.length > 50 && <li className="px-3 py-1.5 text-xs text-navy-500">{matches.length - 50} más: escriba para afinar la búsqueda.</li>}
      {matches.length === 0 && <li className="px-3 py-1.5 text-xs text-navy-500">Ningún producto coincide con «{query}».</li>}
    </ul>}
  </div>
}

/** Botón para quitar una línea del pedido: papelera visible, con área de clic cómoda. */
export function RemoveLineButton({ onClick }: { onClick: () => void }) {
  return <button type="button" onClick={onClick} aria-label="Quitar elemento" title="Quitar elemento"
    className="inline-flex h-9 w-9 items-center justify-center rounded-md text-navy-500 hover:bg-danger-500/10 hover:text-danger-600">
    <TrashIcon className="h-5 w-5" />
  </button>
}

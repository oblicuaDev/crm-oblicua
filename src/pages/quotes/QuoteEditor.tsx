import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { loadRecordLinks } from '../../lib/associationRepository'
import { invoiceTotals, itemAmounts } from '../../lib/invoiceRepository'
import { quoteErrorMessage, saveQuote } from '../../lib/quoteRepository'
import { useCanEditQuote, useQuote } from '../../hooks/useQuotes'
import { RecordSearchSelect } from '../../components/invoices/InvoiceParts'
import { QuoteSummaryCard } from '../../components/quotes/QuoteParts'
import UserPicker from '../../components/UserPicker'
import { Button, Card, Input, MoneyInput, Select, Textarea } from '../../components/ui'
import { cop } from '../../lib/format'
import type { InvoiceItem, Quote } from '../../types'
import { BuildingIcon, UserIcon } from '../../components/icons'

type Line = InvoiceItem & { key: string }

const lineKey = () => `l${Date.now()}${Math.random().toString(36).slice(2, 6)}`
const newLine = (): Line => ({ key: lineKey(), name: '', quantity: 1, unitPrice: 0, discountPct: 0, taxRate: 0 })
const today = () => new Date().toLocaleDateString('en-CA')
/** Validez por defecto de una cotización nueva. */
const DEFAULT_VALID_DAYS = 30

function addDays(day: string, days: number) {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date + days).toLocaleDateString('en-CA')
}

/** Crear o editar una cotización en borrador. `/quotes/new?deal=…&contact=…&company=…` la deja relacionada. */
export default function QuoteEditor() {
  const { id } = useParams()
  const { quote, loading, missing } = useQuote(id)
  if (id && loading) return <p className="p-6 text-sm text-navy-500">Cargando cotización…</p>
  if (id && (missing || !quote)) return <p className="p-6 text-sm text-navy-500">La cotización no existe o fue eliminada. <Link to="/quotes" className="text-link-500">Volver a cotizaciones</Link></p>
  // Fuera de borrador solo cambian sus detalles, desde la ficha.
  if (quote && quote.status !== 'draft') return <Navigate to={`/quotes/${quote.id}`} replace />
  return <QuoteForm key={quote?.id ?? 'new'} existing={quote} />
}

function FieldLabel({ children, required = false }: { children: ReactNode; required?: boolean }) {
  return <span className="block text-sm font-semibold text-navy-700 mb-1.5">{children}{required && ' *'}</span>
}

function ClientBox({ icon: Icon, children }: { icon: typeof UserIcon; children: ReactNode }) {
  return <div className="flex items-center gap-4 rounded-xl border border-border px-5 py-5">
    <Icon className="w-7 h-7 shrink-0 text-navy-500" />
    <div className="min-w-0 flex-1">{children}</div>
  </div>
}

function QuoteForm({ existing }: { existing?: Quote }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { users, currentUser, products, productById, bumpQuotes, configLoading } = useCrm()
  const canEdit = useCanEditQuote()(existing)

  const [title, setTitle] = useState(existing?.title ?? '')
  const [issueDate, setIssueDate] = useState(existing?.issueDate ?? today())
  const [expiresOn, setExpiresOn] = useState(existing ? existing.expiresOn ?? '' : addDays(today(), DEFAULT_VALID_DAYS))
  const [ownerId, setOwnerId] = useState(existing?.ownerId ?? currentUser.id)
  const [contactId, setContactId] = useState(existing?.contactId ?? params.get('contact') ?? '')
  const [companyId, setCompanyId] = useState(existing?.companyId ?? params.get('company') ?? '')
  const [dealId, setDealId] = useState(existing?.dealId ?? params.get('deal') ?? '')
  const [terms, setTerms] = useState(existing?.terms ?? '')
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [lines, setLines] = useState<Line[]>(existing?.items.length ? existing.items.map((item) => ({ ...item, key: lineKey() })) : [])
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)

  // Al elegir un negocio se completan el contacto y la empresa vacíos con los asociados a él.
  async function prefillFromDeal(deal: string) {
    if (!deal) return
    const links = await loadRecordLinks('deal', deal).catch(() => [])
    const firstContact = links.find((link) => link.type === 'contact')?.id
    const firstCompany = links.find((link) => link.type === 'company')?.id
    if (firstContact) setContactId((current) => current || firstContact)
    if (firstCompany) setCompanyId((current) => current || firstCompany)
  }
  useEffect(() => {
    if (!existing && params.get('deal')) void prefillFromDeal(params.get('deal')!)
    // Solo al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Cualquier cambio en el formulario marca «Cambios sin guardar».
  function edit<T>(setter: (value: T) => void) {
    return (value: T) => { setter(value); setDirty(true) }
  }

  const filled = lines.filter((line) => line.name.trim())
  const totals = invoiceTotals(filled)
  const activeProducts = products.filter((product) => product.active)
  const owners = users.filter((user) => user.active || user.id === ownerId)

  const problems = [
    !title.trim() && 'un título',
    !issueDate && 'la fecha',
    !contactId && !companyId && 'un contacto o una empresa',
    !filled.length && 'al menos un elemento',
    expiresOn && issueDate && expiresOn < issueDate && 'una validez igual o posterior a la fecha',
    filled.some((line) => !(line.quantity > 0)) && 'cantidades mayores que cero',
    filled.some((line) => line.discountPct < 0 || line.discountPct > 100 || line.taxRate < 0 || line.taxRate > 100) && 'descuentos e IVA entre 0 y 100 %',
  ].filter(Boolean) as string[]

  function patchLine(key: string, patch: Partial<Line>) {
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)))
    setDirty(true)
  }

  // Copia nombre, unidad, precio e IVA del catálogo; la línea vacía se reutiliza.
  function addFromProduct(productId: string) {
    const product = productById(productId)
    if (!product) return
    const line: Line = { key: lineKey(), productId: product.id, name: product.name, description: product.description, unit: product.unit,
      quantity: 1, unitPrice: product.unitPrice, discountPct: 0, taxRate: product.taxRate }
    setLines((prev) => [...prev.filter((item) => item.name.trim() || item.productId), line])
    setDirty(true)
  }
  function addCustomLine() {
    setLines((prev) => [...prev, newLine()])
    setDirty(true)
  }

  async function save() {
    if (problems.length || busy) return
    setBusy(true)
    try {
      const savedId = await saveQuote(existing?.id ?? null, {
        title, issueDate, expiresOn, ownerId, contactId, companyId, dealId, terms, notes,
        items: filled.map(({ key: _key, ...item }) => item),
      })
      bumpQuotes()
      toast.success(existing ? 'Cotización guardada' : 'Cotización creada', { description: title.trim() })
      navigate(`/quotes/${savedId}`)
    } catch (cause) {
      toast.error('No se pudo guardar la cotización', { description: quoteErrorMessage(cause) })
      setBusy(false)
    }
  }

  const back = existing ? `/quotes/${existing.id}` : dealId ? `/deals/${dealId}` : '/quotes'
  const blocked = busy || !canEdit || problems.length > 0
  const productOptions = activeProducts.map((product) => ({ value: product.id, label: `${product.code ? `${product.code} · ` : ''}${product.name} — ${cop.format(product.unitPrice)}` }))

  return <div className="min-h-full bg-card">
    <div className="sticky top-0 z-30 flex items-center gap-2 sm:gap-3 bg-sidebar px-4 sm:px-6 py-3 text-sidebar-text">
      <Button onClick={() => navigate(back)} disabled={busy} className="!bg-transparent !text-sidebar-text !border-sidebar-text/40 hover:!bg-sidebar-hover">Salir</Button>
      <span className="hidden sm:inline text-sm font-medium text-sidebar-text/80">{dirty ? 'Cambios sin guardar' : existing ? 'Borrador' : ''}</span>
      <h1 className="absolute left-1/2 -translate-x-1/2 text-base font-semibold hidden md:block">{existing ? `Editar ${existing.number}` : 'Crear cotización'}</h1>
      <Button onClick={() => { void save() }} disabled={blocked} title={problems.length ? `Falta: ${problems.join(', ')}.` : undefined}
        variant="primary" className="ml-auto">{busy ? 'Guardando…' : 'Guardar'}</Button>
    </div>

    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      {!canEdit && <p className="mb-6 rounded-md bg-tan-100 border border-tan-300 px-4 py-3 text-sm text-tan-700">Solo el asesor, quien la registró o un administrador puede editar esta cotización.</p>}

      <label className="block mb-8 max-w-2xl"><FieldLabel required>Título</FieldLabel>
        <Input value={title} maxLength={200} onChange={(e) => edit(setTitle)(e.target.value)} placeholder="Ej. Visa de turismo para la familia Gómez" /></label>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)] gap-x-16 gap-y-8">
        <section aria-labelledby="quote-to">
          <h2 id="quote-to" className="text-xl font-semibold text-navy-700 mb-4">Cotizar a</h2>
          <FieldLabel>Contacto</FieldLabel>
          <ClientBox icon={UserIcon}><RecordSearchSelect type="contact" label="Contacto" value={contactId} onChange={edit(setContactId)} disabled={!canEdit} /></ClientBox>
          <div className="mt-5"><FieldLabel>Empresa</FieldLabel>
            <ClientBox icon={BuildingIcon}><RecordSearchSelect type="company" label="Empresa" value={companyId} onChange={edit(setCompanyId)} disabled={!canEdit} /></ClientBox>
          </div>
          <div className="mt-5"><FieldLabel>Negocio</FieldLabel>
            <RecordSearchSelect type="deal" label="Negocio" value={dealId} disabled={!canEdit}
              onChange={(deal) => { setDealId(deal); setDirty(true); void prefillFromDeal(deal) }} />
          </div>
          <p className="text-xs text-navy-500 mt-3">La cotización necesita un contacto o una empresa. Se envía por correo al contacto.</p>
        </section>

        <section aria-label="Datos de la cotización" className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label><FieldLabel required>Fecha</FieldLabel>
              <Input type="date" value={issueDate} onChange={(e) => edit(setIssueDate)(e.target.value)} /></label>
            <label><FieldLabel>Válida hasta</FieldLabel>
              <Input type="date" value={expiresOn} min={issueDate} onChange={(e) => edit(setExpiresOn)(e.target.value)} /></label>
          </div>
          <div><FieldLabel required>Asesor</FieldLabel>
            <UserPicker users={owners} value={ownerId} onChange={edit(setOwnerId)} className="w-full" /></div>
          {existing && <p className="text-sm text-navy-500">Número: <strong className="text-navy-700">{existing.number}</strong></p>}
          {!existing && <p className="text-sm text-navy-500">El número (COT-0001, COT-0002…) lo asigna el CRM al guardar.</p>}
        </section>
      </div>

      <section aria-labelledby="line-items" className="mt-12">
        <h2 id="line-items" className="text-xl font-semibold text-navy-700 mb-4">Productos y servicios</h2>
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <span className="text-sm text-navy-700">Divisa: <span className="rounded-md border border-border px-3 py-1.5 font-medium">Peso colombiano (COP) $</span></span>
          {lines.length > 0 && <div className="ml-auto flex flex-wrap items-center gap-2">
            <Select value="" onChange={addFromProduct} disabled={configLoading || !activeProducts.length || !canEdit} aria-label="Añadir desde la biblioteca de productos" className="!rounded-full !py-2 max-w-72"
              options={[{ value: '', label: activeProducts.length ? 'Añadir de la biblioteca de productos' : 'Sin productos activos' }, ...productOptions]} />
            <Button onClick={addCustomLine} disabled={!canEdit}>Añadir elemento personalizado</Button>
          </div>}
        </div>

        {lines.length === 0 ? <Card className="px-6 py-12 text-center">
          <p className="text-lg font-semibold text-navy-700">Agrega productos o servicios a la cotización</p>
          <p className="text-sm text-navy-500 mt-1 mb-5">Elige del catálogo o escribe un elemento personalizado.</p>
          <div className="flex flex-col items-center gap-2">
            <Select value="" onChange={addFromProduct} disabled={configLoading || !activeProducts.length || !canEdit} aria-label="Seleccionar de la biblioteca de productos" className="!rounded-full !py-2 w-full max-w-80 text-center font-medium"
              options={[{ value: '', label: activeProducts.length ? 'Seleccionar de la biblioteca de productos' : 'No hay productos activos en el catálogo' }, ...productOptions]} />
            <Button onClick={addCustomLine} disabled={!canEdit} className="w-full max-w-80">Crear elemento personalizado</Button>
          </div>
        </Card> : <Card className="overflow-x-auto">
          <table className="w-full text-sm min-w-[900px]">
            <thead><tr className="border-b border-border-light text-left text-navy-500">
              <th className="py-2.5 px-3 font-medium">Nombre</th>
              <th className="py-2.5 px-3 font-medium w-24">Cantidad</th>
              <th className="py-2.5 px-3 font-medium w-40">Precio unitario</th>
              <th className="py-2.5 px-3 font-medium w-20">Desc. %</th>
              <th className="py-2.5 px-3 font-medium w-20">IVA %</th>
              <th className="py-2.5 px-3 font-medium w-36 text-right">Importe</th>
              <th className="py-2.5 px-3 w-10"><span className="sr-only">Quitar</span></th>
            </tr></thead>
            <tbody>{lines.map((line) => {
              const product = line.productId ? productById(line.productId) : undefined
              return <tr key={line.key} className="border-b border-border-light last:border-0 align-top">
                <td className="py-2 px-3">
                  <Input value={line.name} maxLength={200} onChange={(e) => patchLine(line.key, { name: e.target.value })} placeholder="Nombre del elemento" aria-label="Nombre" />
                  <Input value={line.description ?? ''} maxLength={1000} onChange={(e) => patchLine(line.key, { description: e.target.value })} placeholder="Descripción (opcional)" aria-label="Descripción" className="mt-1.5 text-xs" />
                  {line.productId && <p className="text-xs text-navy-500 mt-1">De la biblioteca{product ? `: ${product.name}` : ''}{line.unit ? ` · por ${line.unit}` : ''}{product && !product.active ? ' (inactivo)' : ''}</p>}
                </td>
                <td className="py-2 px-3"><Input type="number" min={0} step="any" value={line.quantity} aria-label="Cantidad" onChange={(e) => patchLine(line.key, { quantity: Number(e.target.value) })} /></td>
                <td className="py-2 px-3"><MoneyInput value={line.unitPrice} aria-label="Precio unitario" onChange={(value) => patchLine(line.key, { unitPrice: value ?? 0 })} /></td>
                <td className="py-2 px-3"><Input type="number" min={0} max={100} step="any" value={line.discountPct} aria-label="Descuento" onChange={(e) => patchLine(line.key, { discountPct: Number(e.target.value) })} /></td>
                <td className="py-2 px-3"><Input type="number" min={0} max={100} step="any" value={line.taxRate} aria-label="IVA" onChange={(e) => patchLine(line.key, { taxRate: Number(e.target.value) })} /></td>
                <td className="py-2 px-3 text-right text-navy-700 font-medium whitespace-nowrap">{cop.format(itemAmounts(line).total)}</td>
                <td className="py-2 px-3 text-right">
                  <button type="button" onClick={() => { setLines((prev) => prev.filter((item) => item.key !== line.key)); setDirty(true) }} className="text-navy-500 hover:text-danger-500" aria-label="Quitar elemento" title="Quitar elemento">×</button>
                </td>
              </tr>
            })}</tbody>
          </table>
        </Card>}

        <div className="mt-4"><QuoteSummaryCard totals={totals} /></div>
      </section>

      <div className="mt-10 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section aria-labelledby="terms">
          <h2 id="terms" className="text-xl font-semibold text-navy-700 mb-1">Términos y condiciones</h2>
          <p className="text-xs text-navy-500 mb-2">Van en el documento que recibe el cliente.</p>
          <Textarea rows={5} maxLength={4000} value={terms} onChange={(e) => edit(setTerms)(e.target.value)} placeholder="Forma de pago, qué incluye y qué no, tiempos…" />
        </section>
        <section aria-labelledby="notes">
          <h2 id="notes" className="text-xl font-semibold text-navy-700 mb-1">Notas internas</h2>
          <p className="text-xs text-navy-500 mb-2">Solo las ve el equipo; no van en el documento.</p>
          <Textarea rows={5} maxLength={4000} value={notes} onChange={(e) => edit(setNotes)(e.target.value)} />
        </section>
      </div>

      {problems.length > 0 && <p className="mt-8 text-sm text-navy-500">Para guardar falta: {problems.join(', ')}.</p>}
    </div>
  </div>
}

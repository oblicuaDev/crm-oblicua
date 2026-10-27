import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { loadRecordLinks } from '../../lib/associationRepository'
import { invoiceErrorMessage, invoiceTotals, itemAmounts, saveInvoice, setInvoiceStatus } from '../../lib/invoiceRepository'
import { useCanEditInvoice, useInvoice } from '../../hooks/useInvoices'
import { RecordSearchSelect } from '../../components/invoices/InvoiceParts'
import UserPicker from '../../components/UserPicker'
import { Button, Card, Input, Label, MoneyInput, Select, Textarea, cop } from '../../components/ui'
import type { Invoice, InvoiceItem } from '../../types'

type Line = InvoiceItem & { key: string }

const lineKey = () => `l${Date.now()}${Math.random().toString(36).slice(2, 6)}`
const newLine = (): Line => ({ key: lineKey(), name: '', quantity: 1, unitPrice: 0, discountPct: 0, taxRate: 0 })
const today = () => new Date().toLocaleDateString('en-CA')

/** Registrar o editar una factura en borrador. `/invoices/new?deal=…&contact=…&company=…` la deja relacionada. */
export default function InvoiceEditor() {
  const { id } = useParams()
  const { invoice, loading, missing } = useInvoice(id)
  if (id && loading) return <p className="p-6 text-sm text-navy-500">Cargando factura…</p>
  if (id && (missing || !invoice)) return <p className="p-6 text-sm text-navy-500">La factura no existe o fue eliminada. <Link to="/invoices" className="text-link-500">Volver a facturas</Link></p>
  // Lo emitido solo cambia sus detalles desde la ficha.
  if (invoice && invoice.status !== 'draft') return <Navigate to={`/invoices/${invoice.id}`} replace />
  return <InvoiceForm key={invoice?.id ?? 'new'} existing={invoice} />
}

function InvoiceForm({ existing }: { existing?: Invoice }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { users, currentUser, products, productById, bumpInvoices, configLoading } = useCrm()
  const canEdit = useCanEditInvoice()(existing)

  const [number, setNumber] = useState(existing?.number ?? '')
  const [issueDate, setIssueDate] = useState(existing?.issueDate ?? today())
  const [dueDate, setDueDate] = useState(existing?.dueDate ?? '')
  const [ownerId, setOwnerId] = useState(existing?.ownerId ?? currentUser.id)
  const [contactId, setContactId] = useState(existing?.contactId ?? params.get('contact') ?? '')
  const [companyId, setCompanyId] = useState(existing?.companyId ?? params.get('company') ?? '')
  const [dealId, setDealId] = useState(existing?.dealId ?? params.get('deal') ?? '')
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [lines, setLines] = useState<Line[]>(existing?.items.length ? existing.items.map((item) => ({ ...item, key: lineKey() })) : [newLine()])
  const [busy, setBusy] = useState(false)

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
    // Solo al abrir con un negocio preseleccionado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filled = lines.filter((line) => line.name.trim())
  const totals = invoiceTotals(filled)
  const activeProducts = products.filter((product) => product.active)
  const owners = users.filter((user) => user.active || user.id === ownerId)

  const problems = [
    !number.trim() && 'el número de la factura',
    !issueDate && 'la fecha de emisión',
    !contactId && !companyId && 'un contacto o una empresa',
    !filled.length && 'al menos una línea',
    dueDate && issueDate && dueDate < issueDate && 'un vencimiento igual o posterior a la emisión',
    filled.some((line) => !(line.quantity > 0)) && 'cantidades mayores que cero',
    filled.some((line) => line.discountPct < 0 || line.discountPct > 100 || line.taxRate < 0 || line.taxRate > 100) && 'descuentos e IVA entre 0 y 100 %',
  ].filter(Boolean) as string[]

  function patchLine(key: string, patch: Partial<Line>) {
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)))
  }

  // Copia nombre, unidad, precio e IVA del catálogo; la línea vacía se reutiliza.
  function addFromProduct(productId: string) {
    const product = productById(productId)
    if (!product) return
    const line: Line = { key: lineKey(), productId: product.id, name: product.name, description: product.description, unit: product.unit,
      quantity: 1, unitPrice: product.unitPrice, discountPct: 0, taxRate: product.taxRate }
    setLines((prev) => [...prev.filter((item) => item.name.trim() || item.productId), line])
  }

  async function save(issue: boolean) {
    if (problems.length || busy) return
    setBusy(true)
    try {
      const savedId = await saveInvoice(existing?.id ?? null, {
        number, issueDate, dueDate, ownerId, contactId, companyId, dealId, notes,
        items: filled.map(({ key: _key, ...item }) => item),
      })
      bumpInvoices()
      if (issue) {
        try {
          await setInvoiceStatus(savedId, 'issued')
          bumpInvoices()
        } catch (cause) {
          toast.warning('Borrador guardado, pero no se pudo emitir', { description: invoiceErrorMessage(cause) })
          navigate(`/invoices/${savedId}`)
          return
        }
      }
      toast.success(issue ? 'Factura emitida' : 'Borrador guardado', { description: number.trim() })
      navigate(`/invoices/${savedId}`)
    } catch (cause) {
      toast.error('No se pudo guardar la factura', { description: invoiceErrorMessage(cause) })
      setBusy(false)
    }
  }

  const back = existing ? `/invoices/${existing.id}` : dealId ? `/deals/${dealId}` : '/invoices'

  return <div className="p-6 max-w-6xl">
    <Link to={back} className="text-sm text-link-500 hover:text-link-600 mb-3 inline-block">← {existing ? existing.number : 'Volver'}</Link>
    <h1 className="text-xl font-semibold text-navy-700 mb-1">{existing ? `Editar ${existing.number}` : 'Registrar factura'}</h1>
    <p className="text-sm text-navy-500 mb-5">Registra la factura emitida en el sistema de facturación para el seguimiento de ventas y comisiones. El CRM no genera ni valida la factura electrónica.</p>
    {!canEdit && <p className="mb-4 rounded-md bg-tan-100 border border-tan-300 px-4 py-3 text-sm text-tan-700">Solo el asesor, quien la registró o un administrador puede editar esta factura.</p>}

    <Card className="p-5 mb-4">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div><Label>Número de factura *</Label><Input value={number} maxLength={40} onChange={(e) => setNumber(e.target.value)} placeholder="Ej. FE-1024" /></div>
        <div><Label>Fecha de emisión *</Label><Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /></div>
        <div><Label>Vencimiento</Label><Input type="date" value={dueDate} min={issueDate} onChange={(e) => setDueDate(e.target.value)} /></div>
        <div><Label>Asesor *</Label><UserPicker users={owners} value={ownerId} onChange={setOwnerId} className="w-full" /></div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
        <div><Label>Empresa</Label><RecordSearchSelect type="company" label="Empresa" value={companyId} onChange={setCompanyId} /></div>
        <div><Label>Contacto</Label><RecordSearchSelect type="contact" label="Contacto" value={contactId} onChange={setContactId} /></div>
        <div><Label>Negocio</Label><RecordSearchSelect type="deal" label="Negocio" value={dealId} onChange={(deal) => { setDealId(deal); void prefillFromDeal(deal) }} /></div>
      </div>
      <p className="text-xs text-navy-500 mt-2">El cliente es la empresa, el contacto o ambos (al menos uno). El negocio relaciona la factura con su venta.</p>
    </Card>

    <Card className="p-4 mb-4">
      <Label>Agregar desde el catálogo</Label>
      <Select value="" onChange={addFromProduct} className="w-full" disabled={configLoading || !activeProducts.length}
        options={[{ value: '', label: activeProducts.length ? 'Selecciona un producto o servicio…' : 'No hay productos activos en el catálogo' },
          ...activeProducts.map((product) => ({ value: product.id, label: `${product.code ? `${product.code} · ` : ''}${product.name} — ${cop.format(product.unitPrice)} / ${product.unit}${product.taxRate ? ` + IVA ${product.taxRate} %` : ''}` }))]} />
    </Card>

    <Card className="overflow-x-auto mb-4">
      <table className="w-full text-sm min-w-[900px]">
        <thead><tr className="border-b border-border-light text-left text-navy-500">
          <th className="py-2.5 px-3 font-medium">Concepto</th>
          <th className="py-2.5 px-3 font-medium w-24">Cantidad</th>
          <th className="py-2.5 px-3 font-medium w-40">Precio unitario</th>
          <th className="py-2.5 px-3 font-medium w-20">Desc. %</th>
          <th className="py-2.5 px-3 font-medium w-20">IVA %</th>
          <th className="py-2.5 px-3 font-medium w-36 text-right">Total</th>
          <th className="py-2.5 px-3 w-10"><span className="sr-only">Quitar</span></th>
        </tr></thead>
        <tbody>{lines.map((line) => {
          const product = line.productId ? productById(line.productId) : undefined
          return <tr key={line.key} className="border-b border-border-light last:border-0 align-top">
            <td className="py-2 px-3">
              <Input value={line.name} maxLength={200} onChange={(e) => patchLine(line.key, { name: e.target.value })} placeholder="Nombre del concepto" aria-label="Concepto" />
              <Input value={line.description ?? ''} maxLength={1000} onChange={(e) => patchLine(line.key, { description: e.target.value })} placeholder="Descripción (opcional)" aria-label="Descripción" className="mt-1.5 text-xs" />
              {line.productId && <p className="text-xs text-navy-500 mt-1">Del catálogo{product ? `: ${product.name}` : ''}{line.unit ? ` · por ${line.unit}` : ''}{product && !product.active ? ' (inactivo)' : ''}</p>}
            </td>
            <td className="py-2 px-3"><Input type="number" min={0} step="any" value={line.quantity} aria-label="Cantidad" onChange={(e) => patchLine(line.key, { quantity: Number(e.target.value) })} /></td>
            <td className="py-2 px-3"><MoneyInput value={line.unitPrice} aria-label="Precio unitario" onChange={(value) => patchLine(line.key, { unitPrice: value ?? 0 })} /></td>
            <td className="py-2 px-3"><Input type="number" min={0} max={100} step="any" value={line.discountPct} aria-label="Descuento" onChange={(e) => patchLine(line.key, { discountPct: Number(e.target.value) })} /></td>
            <td className="py-2 px-3"><Input type="number" min={0} max={100} step="any" value={line.taxRate} aria-label="IVA" onChange={(e) => patchLine(line.key, { taxRate: Number(e.target.value) })} /></td>
            <td className="py-2 px-3 text-right text-navy-700 font-medium whitespace-nowrap">{cop.format(itemAmounts(line).total)}</td>
            <td className="py-2 px-3 text-right">
              <button type="button" onClick={() => setLines((prev) => prev.filter((item) => item.key !== line.key))} className="text-navy-500 hover:text-danger-500" aria-label="Quitar línea" title="Quitar línea">×</button>
            </td>
          </tr>
        })}</tbody>
      </table>
      <div className="p-3 border-t border-border-light"><Button onClick={() => setLines((prev) => [...prev, newLine()])}>+ Agregar línea</Button></div>
    </Card>

    <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
      <Card className="p-4"><Label>Notas internas</Label><Textarea rows={4} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Condiciones de pago, observaciones…" /></Card>
      <InvoiceTotalsCard totals={totals} />
    </div>

    <div className="flex flex-wrap items-center gap-2 mt-5">
      {problems.length > 0 && <p className="text-sm text-navy-500">Falta: {problems.join(', ')}.</p>}
      <div className="ml-auto flex items-center gap-2">
        <Button onClick={() => navigate(back)} disabled={busy}>Cancelar</Button>
        <Button onClick={() => { void save(false) }} disabled={busy || !canEdit || problems.length > 0}>{busy ? 'Guardando…' : 'Guardar borrador'}</Button>
        <Button variant="primary" onClick={() => { void save(true) }} disabled={busy || !canEdit || problems.length > 0}>Guardar y emitir</Button>
      </div>
    </div>
  </div>
}

export function InvoiceTotalsCard({ totals }: { totals: Pick<Invoice, 'subtotal' | 'discountTotal' | 'taxTotal' | 'total'> }) {
  const row = (label: string, value: string, strong = false) => <div className="flex items-center justify-between">
    <span className="text-navy-500">{label}</span><span className={strong ? 'text-navy-700 font-medium' : 'text-navy-700'}>{value}</span>
  </div>
  return <Card className="p-4 space-y-2 text-sm">
    {row('Descuentos', `− ${cop.format(totals.discountTotal)}`)}
    {row('Subtotal', cop.format(totals.subtotal), true)}
    {row('IVA', cop.format(totals.taxTotal))}
    <div className="flex items-center justify-between border-t border-border-light pt-2">
      <span className="font-semibold text-navy-700">Total</span>
      <span className="font-semibold text-navy-700 text-lg">{cop.format(totals.total)}</span>
    </div>
  </Card>
}

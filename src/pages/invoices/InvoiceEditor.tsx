import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { loadRecordLinks } from '../../lib/associationRepository'
import { invoiceErrorMessage, invoiceTotals, isInvoiceNumberTaken, itemAmounts, saveInvoice, setInvoiceStatus } from '../../lib/invoiceRepository'
import { useInvoiceNumberReservation } from '../../hooks/useInvoiceNumberReservation'
import { useCanEditInvoice, useInvoice, usePointsOfSale } from '../../hooks/useInvoices'
import { ProductPicker, RecordSearchSelect, RemoveLineButton } from '../../components/invoices/InvoiceParts'
import { balanceDue } from '../../lib/invoiceDisplay'
import { contactDocument, paymentTermLabel, presetFor, useInvoicePresets, type InvoicePreset } from '../../lib/invoiceSettings'
import { useRecord } from '../../hooks/useRecordData'
import { useLocations } from '../../lib/locations'
import { paymentMethodOptions, usePaymentMethods } from '../../lib/paymentMethods'
import UserPicker from '../../components/UserPicker'
import { Button, Card, Input, MoneyInput, Select, Textarea } from '../../components/ui'
import { cop } from '../../lib/format'
import type { Invoice, InvoiceItem } from '../../types'
import { BuildingIcon, UserIcon } from '../../components/icons'

type Line = InvoiceItem & { key: string }

const lineKey = () => `l${Date.now()}${Math.random().toString(36).slice(2, 6)}`
const newLine = (): Line => ({ key: lineKey(), name: '', quantity: 1, unitPrice: 0, discountPct: 0, taxRate: 0 })
const today = () => new Date().toLocaleDateString('en-CA')

type TermOption = { value: string; label: string }

/** Términos de pago de la configuración, como en HubSpot: fijan el vencimiento a partir de la fecha de la factura. */
function paymentTermOptions(days: number[]): TermOption[] {
  return [0, ...days].map((day) => ({ value: String(day), label: paymentTermLabel(day) })).concat({ value: 'custom', label: 'Personalizado' })
}

function addDays(day: string, days: number) {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date + days).toLocaleDateString('en-CA')
}

/** Término que corresponde a un vencimiento ya guardado. */
function termsFor(options: TermOption[], issueDate: string, dueDate: string) {
  const match = options.find((term) => term.value !== 'custom' && addDays(issueDate, Number(term.value)) === dueDate)
  return match?.value ?? 'custom'
}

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

function FieldLabel({ children, required = false }: { children: ReactNode; required?: boolean }) {
  return <span className="block text-sm font-semibold text-navy-700 mb-1.5">{children}{required && ' *'}</span>
}

/** Recuadro de «Facturar a» (contacto o empresa), como en HubSpot. */
function BillToBox({ icon: Icon, children }: { icon: typeof UserIcon; children: ReactNode }) {
  return <div className="flex items-center gap-4 rounded-xl border border-border px-5 py-5">
    <Icon className="w-7 h-7 shrink-0 text-navy-500" />
    <div className="min-w-0 flex-1">{children}</div>
  </div>
}

function InvoiceForm({ existing }: { existing?: Invoice }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { users, currentUser, products, productById, bumpInvoices, configLoading, valuesFor } = useCrm()
  const canEdit = useCanEditInvoice()(existing)
  const pointsOfSale = usePointsOfSale()
  const { presets, loading: presetsLoading } = useInvoicePresets()
  const [presetId, setPresetId] = useState(existing?.presetId ?? '')
  const { locations, memberLocations, loading: locationsLoading } = useLocations()
  const { methods } = usePaymentMethods()
  const [locationId, setLocationId] = useState(existing?.locationId ?? '')
  const [paymentMethodId, setPaymentMethodId] = useState(existing?.paymentMethodId ?? '')
  const preset = presetFor(presets, presetId)
  const termOptions = paymentTermOptions(preset.paymentTerms)

  const [number, setNumber] = useState(existing?.number ?? '')
  const numberRef = useRef(number)
  numberRef.current = number
  const [issueDate, setIssueDate] = useState(existing?.issueDate ?? today())
  const [terms, setTerms] = useState(existing ? (existing.dueDate ? termsFor(termOptions, existing.issueDate, existing.dueDate) : 'custom') : '0')
  const [dueDate, setDueDate] = useState(existing ? existing.dueDate ?? '' : today())
  const [ownerId, setOwnerId] = useState(existing?.ownerId ?? currentUser.id)
  const [contactId, setContactId] = useState(existing?.contactId ?? params.get('contact') ?? '')
  const [companyId, setCompanyId] = useState(existing?.companyId ?? params.get('company') ?? '')
  const [dealId, setDealId] = useState(existing?.dealId ?? params.get('deal') ?? '')
  const [clientDocument, setClientDocument] = useState(existing?.clientDocument ?? '')
  const [clientContactInfo, setClientContactInfo] = useState(existing?.clientContactInfo ?? '')
  const [sellerName, setSellerName] = useState(existing?.sellerName ?? '')
  const [pointOfSale, setPointOfSale] = useState(existing?.pointOfSale ?? '')
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [lines, setLines] = useState<Line[]>(existing?.items.length ? existing.items.map((item) => ({ ...item, key: lineKey() })) : [])
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)

  // Cédula del cliente: se toma del contacto de facturación. Si se cambia el
  // contacto, se reemplaza la que se había tomado del anterior (nunca una escrita a mano).
  const { record: billingContact } = useRecord('contact', contactId || undefined)
  const contactDoc = billingContact ? contactDocument(valuesFor('contact', billingContact.id)) : ''
  const autoDocument = useRef(existing?.clientDocument ?? '')
  useEffect(() => {
    if (!canEdit || (contactId && !billingContact)) return
    setClientDocument((current) => (!current.trim() || current === autoDocument.current ? contactDoc : current))
    autoDocument.current = contactDoc
  }, [canEdit, contactId, billingContact, contactDoc])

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
    if (existing) return
    if (params.get('deal')) void prefillFromDeal(params.get('deal')!)
    // Solo al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Número apartado para esta persona mientras crea la factura (como una silla de
  // cine): nadie más puede usarlo. Se pone en el campo si está vacío o si aún tenía
  // el apartado anterior; un número escrito a mano no se pisa.
  const reservation = useInvoiceNumberReservation(!existing && canEdit, (next, previous) => {
    const current = numberRef.current.trim()
    if (current && current !== previous) return
    setNumber(next)
    if (previous) toast.warning('Cambió el número de la factura', { description: `La reserva de ${previous} venció mientras la pantalla estuvo inactiva. Ahora tienes ${next}.` })
  })

  // Una factura nueva se abre con la sede de quien factura y su ajuste (o el predeterminado):
  // su término y sus comentarios, sin pisar lo ya escrito.
  const defaultsApplied = useRef(Boolean(existing))
  useEffect(() => {
    if (presetsLoading || locationsLoading || defaultsApplied.current) return
    defaultsApplied.current = true
    const place = locations.find((item) => item.isActive && item.id === memberLocations.get(currentUser.id))
    if (place) { setLocationId(place.id); setPointOfSale(place.name) }
    const initial = presetFor(presets, place?.presetId ?? undefined)
    setPresetId(initial.id ?? '')
    const days = initial.defaultPaymentTerm
    setTerms((current) => (current === '0' ? String(days) : current))
    setDueDate((current) => (current === issueDate && issueDate ? addDays(issueDate, days) : current))
    setNotes((current) => current || initial.defaultComments)
  }, [presetsLoading, locationsLoading, presets, locations, memberLocations, currentUser.id, issueDate])

  // La sede fija el punto de venta y, si tiene uno, el ajuste preestablecido.
  function changeLocation(id: string) {
    const place = locations.find((item) => item.id === id)
    setLocationId(id)
    setPointOfSale(place?.name ?? '')
    if (place?.presetId && place.presetId !== preset.id) changePreset(place.presetId)
    setDirty(true)
  }

  // Otro ajuste trae su término de pago y sus comentarios (si no se habían cambiado).
  function changePreset(id: string) {
    const next: InvoicePreset = presetFor(presets, id)
    setPresetId(id)
    setTerms(String(next.defaultPaymentTerm))
    if (issueDate) setDueDate(addDays(issueDate, next.defaultPaymentTerm))
    setNotes((current) => (!current.trim() || current === preset.defaultComments ? next.defaultComments : current))
    setDirty(true)
  }

  // Cualquier cambio en el formulario marca «Cambios sin guardar».
  function edit<T>(setter: (value: T) => void) {
    return (value: T) => { setter(value); setDirty(true) }
  }

  function changeIssueDate(day: string) {
    setIssueDate(day)
    if (day && terms !== 'custom') setDueDate(addDays(day, Number(terms)))
    setDirty(true)
  }
  function changeTerms(value: string) {
    setTerms(value)
    if (value !== 'custom' && issueDate) setDueDate(addDays(issueDate, Number(value)))
    setDirty(true)
  }
  function changeDueDate(day: string) {
    setDueDate(day)
    setTerms(issueDate && day ? termsFor(termOptions, issueDate, day) : 'custom')
    setDirty(true)
  }

  const filled = lines.filter((line) => line.name.trim())
  const totals = invoiceTotals(filled)
  const activeProducts = products.filter((product) => product.active)
  const owners = users.filter((user) => user.active || user.id === ownerId)

  const problems = [
    !number.trim() && 'el número de la factura',
    !issueDate && 'la fecha de la factura',
    !contactId && !companyId && 'un contacto o una empresa',
    !filled.length && 'al menos un elemento de pedido',
    dueDate && issueDate && dueDate < issueDate && 'un vencimiento igual o posterior a la fecha de la factura',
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

  async function save(issue: boolean) {
    if (problems.length || busy) return
    setBusy(true)
    try {
      const input = {
        number, issueDate, dueDate, ownerId, contactId, companyId, dealId, notes,
        clientDocument, clientContactInfo, sellerName, pointOfSale, presetId: preset.id ?? undefined, locationId, paymentMethodId,
        items: filled.map(({ key: _key, ...item }) => item),
      }
      let savedId = ''
      let finalNumber = number.trim()
      // Con el número apartado intacto no debería haber choque; si lo hay (p. ej. la
      // reserva venció), se aparta el siguiente libre y se reintenta (hasta 5 veces).
      const autoNumber = !existing && reservation.reserved !== null && finalNumber === reservation.reserved.trim()
      for (let attempt = 0; ; attempt++) {
        try {
          savedId = await saveInvoice(existing?.id ?? null, { ...input, number: finalNumber })
          break
        } catch (cause) {
          if (!autoNumber || attempt >= 4 || !isInvoiceNumberTaken(cause)) throw cause
          const next = await reservation.takeNew()
          if (!next || next === finalNumber) throw cause
          finalNumber = next
          setNumber(next)
        }
      }
      if (!existing) reservation.finish(finalNumber)
      bumpInvoices()
      if (issue) {
        try {
          await setInvoiceStatus(savedId, 'issued')
          bumpInvoices()
        } catch (cause) {
          toast.warning('Borrador guardado, pero no se pudo crear la factura', { description: invoiceErrorMessage(cause) })
          navigate(`/invoices/${savedId}`)
          return
        }
      }
      toast.success(issue ? 'Factura creada' : 'Borrador guardado', {
        description: finalNumber === number.trim() ? finalNumber : `${finalNumber} (el número ${number.trim()} ya lo había usado otra factura)`,
      })
      navigate(`/invoices/${savedId}`)
    } catch (cause) {
      toast.error('No se pudo guardar la factura', { description: invoiceErrorMessage(cause) })
      setBusy(false)
    }
  }

  const back = existing ? `/invoices/${existing.id}` : dealId ? `/deals/${dealId}` : '/invoices'
  const blocked = busy || !canEdit || problems.length > 0

  return <div className="min-h-full bg-card">
    <div className="sticky top-0 z-30 flex items-center gap-2 sm:gap-3 bg-sidebar px-4 sm:px-6 py-3 text-sidebar-text">
      <Button onClick={() => navigate(back)} disabled={busy} className="!bg-transparent !text-sidebar-text !border-sidebar-text/40 hover:!bg-sidebar-hover">Salir</Button>
      <Button onClick={() => { void save(false) }} disabled={blocked} title={problems.length ? `Falta: ${problems.join(', ')}.` : undefined}
        className="!bg-transparent !text-sidebar-text !border-sidebar-text/40 hover:!bg-sidebar-hover">{busy ? 'Guardando…' : 'Guardar'}</Button>
      <span className="hidden sm:inline text-sm font-medium text-sidebar-text/80">{dirty ? 'Cambios sin guardar' : existing ? 'Borrador' : ''}</span>
      <h1 className="absolute left-1/2 -translate-x-1/2 text-base font-semibold hidden md:block">{existing ? `Editar ${existing.number}` : 'Crear factura'}</h1>
      <Button onClick={() => { void save(true) }} disabled={blocked} title={problems.length ? `Falta: ${problems.join(', ')}.` : undefined}
        variant="primary" className="ml-auto">Crear</Button>
    </div>

    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      {!canEdit && <p className="mb-6 rounded-md bg-tan-100 border border-tan-300 px-4 py-3 text-sm text-tan-700">{existing?.status === 'draft'
        ? 'Solo quien registró este borrador, su asesor o quien gestiona facturas puede editarlo.'
        : 'Solo quien tiene el permiso «Gestionar facturas» puede editar una factura ya creada.'}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)] gap-x-16 gap-y-8">
        <section aria-labelledby="bill-to">
          <h2 id="bill-to" className="text-xl font-semibold text-navy-700 mb-4">Facturar a</h2>
          <FieldLabel>Contacto de facturación</FieldLabel>
          <BillToBox icon={UserIcon}><RecordSearchSelect type="contact" label="Contacto" value={contactId} onChange={edit(setContactId)} disabled={!canEdit} /></BillToBox>
          <div className="mt-5"><FieldLabel>Empresa</FieldLabel>
            <BillToBox icon={BuildingIcon}><RecordSearchSelect type="company" label="Empresa" value={companyId} onChange={edit(setCompanyId)} disabled={!canEdit} /></BillToBox>
          </div>
          <div className="mt-5"><FieldLabel>Negocio</FieldLabel>
            <RecordSearchSelect type="deal" label="Negocio" value={dealId} disabled={!canEdit}
              onChange={(deal) => { setDealId(deal); setDirty(true); void prefillFromDeal(deal) }} />
          </div>
          <p className="text-xs text-navy-500 mt-3">La factura necesita un contacto o una empresa. El negocio la relaciona con su venta.</p>
        </section>

        <section aria-label="Datos de la factura" className="space-y-4">
          {presets.length > 1 && <label className="block sm:w-1/2"><FieldLabel>Ajuste preestablecido</FieldLabel>
            <Select value={preset.id ?? ''} onChange={changePreset} className="w-full !py-2"
              options={presets.map((item) => ({ value: item.id ?? '', label: item.isDefault ? `${item.name} (predeterminado)` : item.name }))} /></label>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label><FieldLabel required>Fecha de la factura</FieldLabel>
              <Input type="date" value={issueDate} onChange={(e) => changeIssueDate(e.target.value)} /></label>
            <label><FieldLabel required>Términos de pago</FieldLabel>
              <Select value={terms} onChange={changeTerms} options={termOptions} className="w-full !py-2" /></label>
            <label><FieldLabel>Fecha de vencimiento</FieldLabel>
              <Input type="date" value={dueDate} min={issueDate} onChange={(e) => changeDueDate(e.target.value)} /></label>
          </div>
          <label className="block sm:w-1/2"><FieldLabel required>Número de factura</FieldLabel>
            <Input value={number} maxLength={40} onChange={(e) => edit(setNumber)(e.target.value)} placeholder="Ej. CDCVFP-6553" />
            {!existing && reservation.reserved && (number.trim() === reservation.reserved
              ? <span className="block mt-1 text-xs text-success-600">Reservado para ti: nadie más puede usarlo mientras creas la factura.</span>
              : <span className="block mt-1 text-xs text-navy-500">Número escrito a mano: si ya existe o lo tiene reservado otra persona, no se podrá guardar.{' '}
                <button type="button" className="text-link-600 underline" onClick={() => edit(setNumber)(reservation.reserved!)}>Usar {reservation.reserved}</button></span>)}</label>
          <label className="block"><FieldLabel>Cédula Cliente</FieldLabel>
            <Input value={clientDocument} maxLength={40} onChange={(e) => edit(setClientDocument)(e.target.value)} />
            {contactDoc && clientDocument.trim() === contactDoc && <span className="block mt-1 text-xs text-navy-500">Tomada del contacto de facturación.</span>}
            {contactDoc && clientDocument.trim() && clientDocument.trim() !== contactDoc && <span className="block mt-1 text-xs text-tan-700">
              No coincide con el documento del contacto ({contactDoc}).{' '}
              <button type="button" className="text-link-600 underline" onClick={() => edit(setClientDocument)(contactDoc)}>Usar {contactDoc}</button></span>}
            {billingContact && !contactDoc && !clientDocument.trim() && <span className="block mt-1 text-xs text-navy-500">El contacto no tiene documento de identidad registrado.</span>}</label>
          <label className="block"><FieldLabel>Correo y teléfono del cliente</FieldLabel>
            <Input value={clientContactInfo} maxLength={300} onChange={(e) => edit(setClientContactInfo)(e.target.value)} /></label>
          <label className="block"><FieldLabel>Vendedor</FieldLabel>
            <Input value={sellerName} maxLength={120} onChange={(e) => edit(setSellerName)(e.target.value)} /></label>
          {locations.length > 0 ? <label className="block"><FieldLabel>Sede (punto de venta)</FieldLabel>
            <Select value={locationId} onChange={changeLocation} className="w-full !py-2"
              options={[{ value: '', label: locationId || !pointOfSale ? 'Sin sede' : `${pointOfSale} (sin sede)` },
                ...locations.filter((item) => item.isActive || item.id === locationId).map((item) => ({ value: item.id, label: item.isActive ? item.name : `${item.name} (inactiva)` }))]} />
          </label> : <label className="block"><FieldLabel>Punto de Venta</FieldLabel>
            <Input value={pointOfSale} maxLength={120} list="invoice-points-of-sale" onChange={(e) => edit(setPointOfSale)(e.target.value)} placeholder={pointsOfSale.length ? 'Elige o escribe uno' : undefined} />
            <datalist id="invoice-points-of-sale">{pointsOfSale.map((point) => <option key={point} value={point} />)}</datalist></label>}
          <div><FieldLabel required>Asesor</FieldLabel>
            <UserPicker users={owners} value={ownerId} onChange={edit(setOwnerId)} className="w-full" /></div>
          {methods.length > 0 && <label className="block"><FieldLabel>Método de pago</FieldLabel>
            <Select value={paymentMethodId} onChange={edit(setPaymentMethodId)} className="w-full !py-2"
              options={[{ value: '', label: 'Sin definir' }, ...paymentMethodOptions(methods, paymentMethodId)]} /></label>}
        </section>
      </div>

      <section aria-labelledby="line-items" className="mt-12">
        <h2 id="line-items" className="text-xl font-semibold text-navy-700 mb-4">Elementos de pedido</h2>
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <span className="text-sm text-navy-700">Divisa: <span className="rounded-md border border-border px-3 py-1.5 font-medium">Peso colombiano (COP) $</span></span>
          {lines.length > 0 && <div className="ml-auto flex flex-wrap items-center gap-2">
            <ProductPicker products={activeProducts} onPick={addFromProduct} disabled={configLoading || !activeProducts.length || !canEdit} className="w-72"
              placeholder={activeProducts.length ? 'Buscar en la biblioteca de productos…' : 'Sin productos activos'} />
            <Button onClick={addCustomLine} disabled={!canEdit}>Añadir elemento personalizado</Button>
          </div>}
        </div>

        {lines.length === 0 ? <Card className="px-6 py-12 text-center">
          <p className="text-lg font-semibold text-navy-700">Agrega elementos de pedido a tu factura</p>
          <p className="text-sm text-navy-500 mt-1 mb-5">Agrega elementos de pedido por los productos que vendas a tu cliente.</p>
          <div className="flex flex-col items-center gap-2">
            <ProductPicker products={activeProducts} onPick={addFromProduct} disabled={configLoading || !activeProducts.length || !canEdit} className="w-full max-w-80"
              placeholder={activeProducts.length ? 'Buscar en la biblioteca de productos…' : 'No hay productos activos en el catálogo'} />
            <Button onClick={addCustomLine} disabled={!canEdit} className="w-full max-w-80">Crear elemento de pedido personalizado</Button>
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
              <th className="py-2.5 px-3 w-14"><span className="sr-only">Quitar</span></th>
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
                  <RemoveLineButton onClick={() => { setLines((prev) => prev.filter((item) => item.key !== line.key)); setDirty(true) }} />
                </td>
              </tr>
            })}</tbody>
          </table>
        </Card>}

        <div className="mt-4"><InvoiceSummaryCard totals={{ ...totals, status: existing?.status ?? 'draft' }} /></div>
      </section>

      <section aria-labelledby="comments" className="mt-10 max-w-xl">
        <h2 id="comments" className="text-xl font-semibold text-navy-700 mb-3">Comentarios</h2>
        <Textarea rows={5} maxLength={4000} value={notes} onChange={(e) => edit(setNotes)(e.target.value)} placeholder="Medios de pago, condiciones u observaciones para el cliente…" />
      </section>

      {problems.length > 0 && <p className="mt-8 text-sm text-navy-500">Para guardar falta: {problems.join(', ')}.</p>}
    </div>
  </div>
}

/** Resumen de la factura como en HubSpot: subtotal, descuentos, IVA, total y saldo a pagar. */
export function InvoiceSummaryCard({ totals }: { totals: Pick<Invoice, 'subtotal' | 'discountTotal' | 'taxTotal' | 'total' | 'status'> }) {
  const row = (label: string, value: string) => <div className="flex items-baseline gap-3 px-5 py-3.5">
    <span className="text-navy-700 font-semibold">{label}</span>
    <span aria-hidden="true" className="flex-1 border-b border-dotted border-navy-300" />
    <span className="text-navy-700">{value}</span>
  </div>
  return <Card className="text-sm divide-y divide-border-light">
    <h3 className="px-5 py-4 text-lg font-semibold text-navy-700">Resumen</h3>
    {row('Subtotal', cop.format(totals.subtotal + totals.discountTotal))}
    {totals.discountTotal > 0 && row('Descuentos', `− ${cop.format(totals.discountTotal)}`)}
    {totals.taxTotal > 0 && row('IVA', cop.format(totals.taxTotal))}
    {row('Total', cop.format(totals.total))}
    <div className="flex items-baseline gap-3 px-5 py-3.5 font-semibold">
      <span className="text-navy-700">Saldo a pagar</span>
      <span aria-hidden="true" className="flex-1 border-b border-navy-300" />
      <span className="text-navy-700">{cop.format(balanceDue(totals))}</span>
    </div>
  </Card>
}

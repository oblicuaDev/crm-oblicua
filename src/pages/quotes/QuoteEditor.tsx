import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { loadRecordLinks } from '../../lib/associationRepository'
import { Badge, Button, Card, Input, Label, Select, Textarea } from '../../components/ui'
import { cop } from '../../lib/format'
import { useRecordSearch } from '../../hooks/useRecordData'
import {
  lineTotal,
  quoteTotals,
  type QuoteLineItem,
  type QuoteStatus,
} from '../../types'

const steps = ['Información', 'Productos', 'Condiciones'] as const

function newLine(): QuoteLineItem {
  return {
    id: `li${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    quantity: 1,
    unitPrice: 0,
    discountPct: 0,
  }
}

function QuoteEditor() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const {
    quotes,
    users,
    products,
    currentUser,
    addQuote,
    updateQuote,
  } = useCrm()
  // Prototipo: opciones de los primeros 200 por nombre (los registros ya no se cargan todos).
  const contacts = useRecordSearch('contact', '', 200).records
  const companies = useRecordSearch('company', '', 200).records
  const deals = useRecordSearch('deal', '', 200).records

  const existing = id ? quotes.find((q) => q.id === id) : undefined
  const presetDealId = params.get('deal') ?? ''
  const presetDeal = deals.find((d) => d.id === (existing?.dealId ?? presetDealId))

  const [step, setStep] = useState(0)
  const [title, setTitle] = useState(
    existing?.title ?? (presetDeal ? `Propuesta — ${presetDeal.name}` : ''),
  )
  const [dealId, setDealId] = useState(existing?.dealId ?? presetDealId)
  const [contactId, setContactId] = useState(
    existing?.contactId ?? '',
  )
  const [companyId, setCompanyId] = useState(existing?.companyId ?? '')
  const [ownerId, setOwnerId] = useState(existing?.ownerId ?? currentUser.id)
  const [status, setStatus] = useState<QuoteStatus>(existing?.status ?? 'Borrador')
  const [expiresAt, setExpiresAt] = useState(existing?.expiresAt ?? '2026-09-30')
  const [taxPct, setTaxPct] = useState(String(existing?.taxPct ?? 19))
  const [terms, setTerms] = useState(existing?.terms ?? '')
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [lineItems, setLineItems] = useState<QuoteLineItem[]>(
    existing?.lineItems ?? [newLine()],
  )

  // Toma el primer contacto y la primera empresa asociados al negocio (consulta solo ese negocio).
  async function prefillFromDeal(id: string, overwrite: boolean) {
    const links = await loadRecordLinks('deal', id).catch(() => [])
    const firstContact = links.find((l) => l.type === 'contact')?.id ?? ''
    const firstCompany = links.find((l) => l.type === 'company')?.id ?? ''
    setContactId((current) => (overwrite || !current ? firstContact : current))
    setCompanyId((current) => (overwrite || !current ? firstCompany : current))
  }
  useEffect(() => {
    if (!existing && presetDealId) void prefillFromDeal(presetDealId, false)
    // Solo al abrir el editor con un negocio preseleccionado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const totals = useMemo(
    () => quoteTotals({ lineItems, taxPct: Number(taxPct) || 0 }),
    [lineItems, taxPct],
  )

  const selectedDeal = deals.find((d) => d.id === dealId)

  function patchLine(lineId: string, patch: Partial<QuoteLineItem>) {
    setLineItems((prev) => prev.map((l) => (l.id === lineId ? { ...l, ...patch } : l)))
  }

  function addFromProduct(productId: string) {
    const p = products.find((x) => x.id === productId)
    if (!p) return
    setLineItems((prev) => [
      ...prev,
      {
        id: `li${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
        productId: p.id,
        name: p.name,
        description: p.description,
        quantity: 1,
        unitPrice: p.unitPrice,
        discountPct: 0,
      },
    ])
  }

  function save() {
    const payload = {
      title: title.trim() || 'Cotización sin título',
      dealId,
      contactId: contactId || undefined,
      companyId: companyId || undefined,
      ownerId,
      status,
      expiresAt,
      taxPct: Number(taxPct) || 0,
      terms: terms.trim() || undefined,
      notes: notes.trim() || undefined,
      lineItems: lineItems.filter((l) => l.name.trim()),
    }
    if (existing) {
      updateQuote(existing.id, payload)
      navigate(`/quotes/${existing.id}`)
    } else {
      const newId = addQuote(payload)
      navigate(`/quotes/${newId}`)
    }
  }

  const canContinue = step === 0 ? Boolean(dealId && title.trim()) : true

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto">
      <Link
        to={selectedDeal ? `/deals/${selectedDeal.id}` : '/quotes'}
        className="text-sm text-link-500 hover:text-link-600 mb-3 inline-block"
      >
        ← {selectedDeal ? selectedDeal.name : 'Cotizaciones'}
      </Link>

      <h1 className="text-xl font-semibold text-navy-700 mb-4">
        {existing ? `Editar ${existing.number}` : 'Crear cotización'}
      </h1>

      {/* Pasos */}
      <div className="flex flex-wrap items-center gap-2 mb-5">
        {steps.map((s, i) => (
          <button
            key={s}
            onClick={() => setStep(i)}
            className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-sm border transition-colors ${
              step === i
                ? 'bg-selected text-selected-text border-selected'
                : 'bg-card text-navy-500 border-border-light hover:text-navy-700'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full text-xs flex items-center justify-center ${
                step === i ? 'bg-card text-navy-700' : 'bg-canvas text-navy-500'
              }`}
            >
              {i + 1}
            </span>
            {s}
          </button>
        ))}
      </div>

      {step === 0 && (
        <Card className="p-5 space-y-4">
          <div>
            <Label>Título de la cotización</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Negocio asociado</Label>
              <Select
                value={dealId}
                onChange={(v) => {
                  setDealId(v)
                  const d = deals.find((x) => x.id === v)
                  if (d) {
                    void prefillFromDeal(d.id, true)
                  }
                }}
                options={[
                  { value: '', label: 'Selecciona un negocio…' },
                  ...deals.map((d) => ({ value: d.id, label: d.name })),
                ]}
                className="w-full"
              />
            </div>
            <div>
              <Label>Propietario</Label>
              <Select
                value={ownerId}
                onChange={setOwnerId}
                options={users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name }))}
                className="w-full"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Empresa</Label>
              <Select
                value={companyId}
                onChange={setCompanyId}
                options={[
                  { value: '', label: 'Sin empresa' },
                  ...companies.map((c) => ({ value: c.id, label: c.name })),
                ]}
                className="w-full"
              />
            </div>
            <div>
              <Label>Contacto destinatario</Label>
              <Select
                value={contactId}
                onChange={setContactId}
                options={[
                  { value: '', label: 'Sin contacto' },
                  ...contacts.map((c) => ({
                    value: c.id,
                    label: `${c.firstName} ${c.lastName}`,
                  })),
                ]}
                className="w-full"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Fecha de vencimiento</Label>
              <Input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </div>
            <div>
              <Label>Estado</Label>
              <Select
                value={status}
                onChange={(v) => setStatus(v as QuoteStatus)}
                options={['Borrador', 'Enviada'].map((s) => ({ value: s, label: s }))}
                className="w-full"
              />
            </div>
          </div>
        </Card>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <Card className="p-4">
            <Label>Agregar desde el catálogo</Label>
            <Select
              value=""
              onChange={addFromProduct}
              options={[
                { value: '', label: 'Selecciona un producto o servicio…' },
                ...products
                  .filter((p) => p.active)
                  .map((p) => ({
                    value: p.id,
                    label: `${p.name} — ${cop.format(p.unitPrice)} / ${p.unit}`,
                  })),
              ]}
              className="w-full"
            />
          </Card>

          <Card className="overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead>
                <tr className="border-b border-border-light text-left text-navy-500">
                  <th className="py-2.5 px-3 font-medium">Concepto</th>
                  <th className="py-2.5 px-3 font-medium w-24">Cantidad</th>
                  <th className="py-2.5 px-3 font-medium w-36">Precio unitario</th>
                  <th className="py-2.5 px-3 font-medium w-24">Desc. %</th>
                  <th className="py-2.5 px-3 font-medium w-36 text-right">Total</th>
                  <th className="py-2.5 px-3 w-10"></th>
                </tr>
              </thead>
              <tbody>
                {lineItems.map((l) => (
                  <tr key={l.id} className="border-b border-border-light last:border-0 align-top">
                    <td className="py-2 px-3">
                      <Input
                        value={l.name}
                        onChange={(e) => patchLine(l.id, { name: e.target.value })}
                        placeholder="Nombre del concepto"
                      />
                      <Input
                        value={l.description ?? ''}
                        onChange={(e) => patchLine(l.id, { description: e.target.value })}
                        placeholder="Descripción (opcional)"
                        className="mt-1.5 text-xs"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <Input
                        type="number"
                        min={0}
                        value={l.quantity}
                        onChange={(e) => patchLine(l.id, { quantity: Number(e.target.value) })}
                      />
                    </td>
                    <td className="py-2 px-3">
                      <Input
                        type="number"
                        min={0}
                        value={l.unitPrice}
                        onChange={(e) => patchLine(l.id, { unitPrice: Number(e.target.value) })}
                      />
                    </td>
                    <td className="py-2 px-3">
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={l.discountPct}
                        onChange={(e) => patchLine(l.id, { discountPct: Number(e.target.value) })}
                      />
                    </td>
                    <td className="py-2 px-3 text-right text-navy-700 font-medium">
                      {cop.format(lineTotal(l))}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        onClick={() => setLineItems((prev) => prev.filter((x) => x.id !== l.id))}
                        className="text-navy-500 hover:text-danger-500"
                        title="Eliminar línea"
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="p-3 border-t border-border-light">
              <Button onClick={() => setLineItems((prev) => [...prev, newLine()])}>
                + Agregar línea
              </Button>
            </div>
          </Card>

          <TotalsCard totals={totals} taxPct={taxPct} onTaxChange={setTaxPct} />
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <Card className="p-5 space-y-4">
            <div>
              <Label>Términos y condiciones</Label>
              <Textarea
                rows={4}
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
                placeholder="Forma de pago, tiempos de entrega, vigencia…"
              />
            </div>
            <div>
              <Label>Notas internas</Label>
              <Textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="No se muestran al cliente en el demo."
              />
            </div>
          </Card>
          <TotalsCard totals={totals} taxPct={taxPct} onTaxChange={setTaxPct} />
        </div>
      )}

      <div className="flex items-center gap-2 mt-5">
        {step > 0 && <Button onClick={() => setStep((s) => s - 1)}>Atrás</Button>}
        <div className="ml-auto flex items-center gap-2">
          {selectedDeal && (
            <Badge tone="info">
              {selectedDeal.name} · {cop.format(totals.total)}
            </Badge>
          )}
          {step < steps.length - 1 ? (
            <Button variant="primary" disabled={!canContinue} onClick={() => setStep((s) => s + 1)}>
              Continuar
            </Button>
          ) : (
            <Button variant="primary" disabled={!dealId} onClick={save}>
              {existing ? 'Guardar cambios' : 'Crear cotización'}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

function TotalsCard({
  totals,
  taxPct,
  onTaxChange,
}: {
  totals: ReturnType<typeof quoteTotals>
  taxPct: string
  onTaxChange: (v: string) => void
}) {
  return (
    <Card className="p-4">
      <div className="ml-auto w-full sm:w-72 space-y-2 text-sm">
        <Row label="Subtotal bruto" value={cop.format(totals.listTotal)} />
        <Row label="Descuentos" value={`− ${cop.format(totals.discount)}`} />
        <Row label="Subtotal" value={cop.format(totals.subtotal)} strong />
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-navy-500">IVA</span>
            <Input
              type="number"
              value={taxPct}
              onChange={(e) => onTaxChange(e.target.value)}
              className="w-16 py-1"
            />
            <span className="text-navy-500">%</span>
          </div>
          <span className="text-navy-700">{cop.format(totals.tax)}</span>
        </div>
        <div className="flex items-center justify-between border-t border-border-light pt-2">
          <span className="font-semibold text-navy-700">Total</span>
          <span className="font-semibold text-navy-700 text-lg">{cop.format(totals.total)}</span>
        </div>
      </div>
    </Card>
  )
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-navy-500">{label}</span>
      <span className={strong ? 'text-navy-700 font-medium' : 'text-navy-700'}>{value}</span>
    </div>
  )
}

export default QuoteEditor

import { useState, type FormEvent } from 'react'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { useCanManageInvoices } from '../../hooks/useInvoices'
import {
  cashOutflowErrorMessage, saveCashOutflow, useCashOutflows, voidCashOutflow,
  type CashOutflow, type CashOutflowDraft, type CashOutflowFilter,
} from '../../lib/cashOutflows'
import { currentMonth } from '../../lib/dateRange'
import { cop } from '../../lib/format'
import { formatDay } from '../../lib/invoiceDisplay'
import { useLocations } from '../../lib/locations'
import { paymentMethodOptions, usePaymentMethods } from '../../lib/paymentMethods'
import { Badge, Button, Card, Input, Label, Modal, MoneyInput, PageHeader, Select, TableSkeleton, Textarea } from '../../components/ui'

const today = () => new Date().toLocaleDateString('en-CA')

/**
 * Salidas de caja (egresos) por sede: lo que se paga con el dinero de la caja.
 * Las registra y anula quien gestiona facturas; el resto de la cuenta las
 * consulta. Cuentan en el informe «Caja por sede».
 */
export default function CashOutflows() {
  const toast = useToast()
  const canManage = useCanManageInvoices()
  const { currentUser, userById } = useCrm()
  const { locations, memberLocations } = useLocations()
  const { methods } = usePaymentMethods()
  const [version, setVersion] = useState(0)
  const [filter, setFilter] = useState<CashOutflowFilter>(() => ({ ...currentMonth(), locationId: '', includeVoided: false }))
  const outflows = useCashOutflows(filter, version)
  const [editing, setEditing] = useState<CashOutflowDraft | null>(null)
  const [voiding, setVoiding] = useState<CashOutflow | null>(null)

  const locationName = (id: string) => locations.find((location) => location.id === id)?.name ?? '—'
  const methodName = (id: string | null) => (id ? methods.find((method) => method.id === id)?.name ?? '—' : '—')
  const active = outflows.data.filter((row) => !row.voidedAt)
  const total = active.reduce((sum, row) => sum + row.amount, 0)
  const validRange = Boolean(filter.from && filter.to && filter.from <= filter.to)

  function startNew() {
    const ownLocation = memberLocations.get(currentUser.id)
    const firstActive = locations.find((location) => location.isActive)?.id ?? ''
    setEditing({
      id: null, outflowDate: today(), concept: '', amount: null, paymentMethodId: null, notes: '',
      locationId: filter.locationId || (ownLocation && locations.some((l) => l.id === ownLocation && l.isActive) ? ownLocation : firstActive),
    })
  }

  return <div className="p-4 sm:p-6 max-w-[1200px] mx-auto">
    <PageHeader title="Egresos" subtitle="Salidas de caja de cada sede: compras, gastos y pagos hechos con el dinero de la caja."
      actions={canManage && <Button variant="primary" onClick={startNew} disabled={!locations.some((l) => l.isActive)}
        title={locations.some((l) => l.isActive) ? undefined : 'Crea una sede activa en Configuración › Sedes'}>Registrar egreso</Button>} />

    <div className="flex flex-wrap items-end gap-3 mb-4">
      <label className="text-xs font-medium text-navy-500">Desde
        <Input type="date" required value={filter.from} max={filter.to || undefined}
          onChange={(e) => setFilter({ ...filter, from: e.target.value })} className="mt-1 block w-40" />
      </label>
      <label className="text-xs font-medium text-navy-500">Hasta
        <Input type="date" required value={filter.to} min={filter.from || undefined}
          onChange={(e) => setFilter({ ...filter, to: e.target.value })} className="mt-1 block w-40" />
      </label>
      <label className="text-xs font-medium text-navy-500">Sede
        <Select value={filter.locationId} onChange={(locationId) => setFilter({ ...filter, locationId })} className="mt-1 block min-w-48"
          options={[{ value: '', label: 'Todas' }, ...locations.map((location) => ({ value: location.id, label: location.name }))]} />
      </label>
      <label className="flex items-center gap-2 text-sm text-navy-700 pb-2">
        <input type="checkbox" checked={filter.includeVoided} onChange={(e) => setFilter({ ...filter, includeVoided: e.target.checked })} />
        Mostrar anulados
      </label>
      {validRange && <p className="ml-auto text-sm text-navy-500 pb-2">
        {active.length.toLocaleString('es-CO')} {active.length === 1 ? 'egreso' : 'egresos'} · <span className="font-semibold text-navy-700">{cop.format(total)}</span>
      </p>}
    </div>

    <Card className="overflow-x-auto">
      {!validRange
        ? <p className="p-8 text-center text-sm text-navy-500">Elige una fecha inicial y una final.</p>
        : outflows.error
          ? <p role="alert" className="p-8 text-center text-sm text-danger-500">{outflows.error}</p>
          : outflows.loading && !outflows.data.length
            ? <table className="w-full" aria-busy="true"><tbody><TableSkeleton columns={6} /></tbody></table>
            : !outflows.data.length
              ? <p className="p-8 text-center text-sm text-navy-500">No hay egresos en el periodo.</p>
              : <table className={`w-full text-sm min-w-[760px] ${outflows.loading ? 'opacity-50' : ''}`}>
                <thead><tr className="text-left text-navy-500 border-b border-border-light">
                  <th scope="col" className="py-2.5 px-4 font-medium">Fecha</th>
                  <th scope="col" className="py-2.5 px-4 font-medium">Sede</th>
                  <th scope="col" className="py-2.5 px-4 font-medium">Concepto</th>
                  <th scope="col" className="py-2.5 px-4 font-medium">Método</th>
                  <th scope="col" className="py-2.5 px-4 font-medium text-right">Valor</th>
                  <th scope="col" className="py-2.5 px-4 font-medium">Registró</th>
                  {canManage && <th scope="col" className="py-2.5 px-4"><span className="sr-only">Acciones</span></th>}
                </tr></thead>
                <tbody>{outflows.data.map((row) => <tr key={row.id} className={`border-b border-border-light ${row.voidedAt ? 'text-navy-300' : 'text-navy-700 hover:bg-canvas'}`}>
                  <td className="py-2.5 px-4 whitespace-nowrap">{formatDay(row.outflowDate)}</td>
                  <td className="py-2.5 px-4">{locationName(row.locationId)}</td>
                  <td className="py-2.5 px-4">
                    <span className={row.voidedAt ? 'line-through' : undefined}>{row.concept}</span>
                    {row.voidedAt && <> <Badge tone="danger">Anulado</Badge><span className="block text-xs">Motivo: {row.voidReason}</span></>}
                    {row.notes && <span className="block text-xs text-navy-500">{row.notes}</span>}
                  </td>
                  <td className="py-2.5 px-4">{methodName(row.paymentMethodId)}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums whitespace-nowrap">{cop.format(row.amount)}</td>
                  <td className="py-2.5 px-4">{userById(row.createdBy)?.name ?? '—'}</td>
                  {canManage && <td className="py-2.5 px-4 text-right whitespace-nowrap">
                    {!row.voidedAt && <>
                      <Button size="sm" variant="ghost" onClick={() => setEditing({
                        id: row.id, locationId: row.locationId, outflowDate: row.outflowDate, concept: row.concept,
                        amount: row.amount, paymentMethodId: row.paymentMethodId, notes: row.notes,
                      })}>Editar</Button>
                      <Button size="sm" variant="ghost" className="!text-danger-500" onClick={() => setVoiding(row)}>Anular</Button>
                    </>}
                  </td>}
                </tr>)}</tbody>
              </table>}
    </Card>

    {editing && <OutflowForm draft={editing} locations={locations} methods={methods}
      onClose={() => setEditing(null)}
      onSaved={(draft) => {
        setEditing(null)
        setVersion((v) => v + 1)
        toast.success(draft.id ? 'Egreso actualizado' : 'Egreso registrado', { description: `${draft.concept.trim()} · ${cop.format(draft.amount ?? 0)}` })
      }}
      onError={(cause) => toast.error('No se pudo guardar el egreso', { description: cashOutflowErrorMessage(cause) })} />}

    {voiding && <VoidDialog outflow={voiding} onClose={() => setVoiding(null)}
      onVoided={() => {
        setVoiding(null)
        setVersion((v) => v + 1)
        toast.success('Egreso anulado', { description: voiding.concept })
      }}
      onError={(cause) => toast.error('No se pudo anular el egreso', { description: cashOutflowErrorMessage(cause) })} />}
  </div>
}

function OutflowForm({ draft, locations, methods, onClose, onSaved, onError }: {
  draft: CashOutflowDraft
  locations: ReturnType<typeof useLocations>['locations']
  methods: ReturnType<typeof usePaymentMethods>['methods']
  onClose: () => void
  onSaved: (draft: CashOutflowDraft) => void
  onError: (cause: unknown) => void
}) {
  const [form, setForm] = useState(draft)
  const [busy, setBusy] = useState(false)
  const valid = Boolean(form.locationId && form.outflowDate && form.outflowDate <= today() && form.concept.trim() && form.amount && form.amount > 0)
  const locationOptions = locations.filter((location) => location.isActive || location.id === draft.locationId)
    .map((location) => ({ value: location.id, label: location.isActive ? location.name : `${location.name} (inactiva)` }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    try {
      await saveCashOutflow(form)
      onSaved(form)
    } catch (cause) {
      onError(cause)
      setBusy(false)
    }
  }

  return <Modal open title={draft.id ? 'Editar egreso' : 'Registrar egreso'} onClose={busy ? () => undefined : onClose}>
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label>Fecha</Label>
          <Input type="date" required value={form.outflowDate} max={today()} onChange={(e) => setForm({ ...form, outflowDate: e.target.value })} />
        </div>
        <div>
          <Label>Sede</Label>
          <Select required value={form.locationId} onChange={(locationId) => setForm({ ...form, locationId })} className="w-full"
            options={[...(form.locationId ? [] : [{ value: '', label: 'Elige una sede' }]), ...locationOptions]} />
        </div>
      </div>
      <div>
        <Label>Concepto</Label>
        <Input required maxLength={200} value={form.concept} placeholder="Ej.: Papelería, pago a mensajero…"
          onChange={(e) => setForm({ ...form, concept: e.target.value })} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label>Valor</Label>
          <MoneyInput required value={form.amount} onChange={(amount) => setForm({ ...form, amount })} />
        </div>
        <div>
          <Label>Método de pago</Label>
          <Select value={form.paymentMethodId ?? ''} onChange={(id) => setForm({ ...form, paymentMethodId: id || null })} className="w-full"
            options={[{ value: '', label: 'Sin especificar' }, ...paymentMethodOptions(methods, draft.paymentMethodId ?? undefined)]} />
        </div>
      </div>
      <div>
        <Label>Notas (opcional)</Label>
        <Textarea rows={2} maxLength={2000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onClose} disabled={busy}>Cancelar</Button>
        <Button type="submit" variant="primary" disabled={!valid || busy}>{busy ? 'Guardando…' : 'Guardar'}</Button>
      </div>
    </form>
  </Modal>
}

function VoidDialog({ outflow, onClose, onVoided, onError }: {
  outflow: CashOutflow
  onClose: () => void
  onVoided: () => void
  onError: (cause: unknown) => void
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!reason.trim() || busy) return
    setBusy(true)
    try {
      await voidCashOutflow(outflow.id, reason)
      onVoided()
    } catch (cause) {
      onError(cause)
      setBusy(false)
    }
  }

  return <Modal open title="Anular egreso" onClose={busy ? () => undefined : onClose}>
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-navy-700">
        <strong>{outflow.concept}</strong> por {cop.format(outflow.amount)} del {formatDay(outflow.outflowDate)} dejará de contar en la caja.
        El registro se conserva como anulado.
      </p>
      <div>
        <Label>Motivo</Label>
        <Input required maxLength={500} value={reason} autoFocus onChange={(e) => setReason(e.target.value)} placeholder="Ej.: se registró dos veces" />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onClose} disabled={busy}>Cancelar</Button>
        <Button type="submit" disabled={!reason.trim() || busy} className="!bg-danger-500 hover:!bg-danger-600 !text-white !border-transparent">
          {busy ? 'Anulando…' : 'Anular egreso'}
        </Button>
      </div>
    </form>
  </Modal>
}

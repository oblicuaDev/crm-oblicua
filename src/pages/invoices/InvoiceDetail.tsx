import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import {
  archiveInvoice, downloadInvoicePdf, invoiceErrorMessage, itemAmounts, loadInvoiceSends, registerInvoicePayment, sendInvoiceEmail, setInvoiceStatus, updateInvoiceDetails,
  type InvoiceDetailsPatch, type InvoiceSend,
} from '../../lib/invoiceRepository'
import { useCanEditInvoice, useCanManageInvoices, useInvoice, usePointsOfSale } from '../../hooks/useInvoices'
import { formatDay } from '../../lib/invoiceDisplay'
import { DOCUMENT_FIELDS, MAX_DOCUMENT_FIELDS, documentFieldsFor, presetFor, useInvoicePresets } from '../../lib/invoiceSettings'
import { useLocations } from '../../lib/locations'
import { paymentMethodOptions, usePaymentMethods } from '../../lib/paymentMethods'
import { useRecord } from '../../hooks/useRecordData'
import { InvoiceStatusBadge, RecordLink, RecordSearchSelect } from '../../components/invoices/InvoiceParts'
import UserPicker from '../../components/UserPicker'
import { Button, Card, ConfirmDialog, Field, Input, Label, Modal, Select, Textarea } from '../../components/ui'
import { cop, formatDateTime } from '../../lib/format'
import { InvoiceSummaryCard } from './InvoiceEditor'
import type { DocumentField, Invoice, InvoiceStatus } from '../../types'

type TextDetail = 'clientDocument' | 'clientContactInfo' | 'sellerName' | 'pointOfSale'

const TEXT_DETAILS: { key: TextDetail; label: string; maxLength: number }[] = [
  { key: 'clientDocument', label: 'Cédula Cliente', maxLength: 40 },
  { key: 'clientContactInfo', label: 'Correo y teléfono del cliente', maxLength: 300 },
  { key: 'sellerName', label: 'Vendedor', maxLength: 120 },
  { key: 'pointOfSale', label: 'Punto de Venta', maxLength: 120 },
]

/** Texto que se guarda al salir del campo, si cambió. */
function DetailInput({ value, maxLength, label, disabled, list, onSave }: {
  value: string; maxLength: number; label: string; disabled: boolean; list?: string; onSave: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  const [lastValue, setLastValue] = useState(value)
  if (value !== lastValue) { setLastValue(value); setDraft(value) }
  return <Input value={draft} maxLength={maxLength} aria-label={label} disabled={disabled} list={list}
    onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft.trim() !== value) onSave(draft) }} />
}

/** Ficha de una factura: líneas, totales, cliente, negocio y cambios de estado. */
export default function InvoiceDetail() {
  const { id } = useParams()
  const { invoice, loading, missing } = useInvoice(id)
  if (loading && !invoice) return <p className="p-6 text-sm text-navy-500">Cargando factura…</p>
  if (missing || !invoice) return <p className="p-6 text-sm text-navy-500">La factura no existe o fue eliminada. <Link to="/invoices" className="text-link-500">Volver a facturas</Link></p>
  return <InvoiceView invoice={invoice} />
}

function InvoiceView({ invoice }: { invoice: Invoice }) {
  const { users, userById, productById, currentUser, bumpInvoices } = useCrm()
  const toast = useToast()
  const navigate = useNavigate()
  const canEdit = useCanEditInvoice()(invoice)
  const canManage = useCanManageInvoices()
  // Enviar por correo no cambia la factura: también quien la registró y su asesor.
  const canSend = canManage || invoice.ownerId === currentUser.id || invoice.createdBy === currentUser.id
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<'cancel' | 'delete' | null>(null)
  const [paying, setPaying] = useState(false)
  const [paidOn, setPaidOn] = useState(new Date().toLocaleDateString('en-CA'))
  const [paidMethodId, setPaidMethodId] = useState(invoice.paymentMethodId ?? '')
  const [sending, setSending] = useState(false)
  const [sends, setSends] = useState<InvoiceSend[]>([])
  const [sendsVersion, setSendsVersion] = useState(0)
  const [notes, setNotes] = useState(invoice.notes ?? '')

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true)
    try {
      await action()
      bumpInvoices()
      toast.success(success, { description: invoice.number })
      return true
    } catch (cause) {
      toast.error('No se pudo guardar', { description: invoiceErrorMessage(cause) })
      return false
    } finally { setBusy(false) }
  }
  const changeStatus = (status: InvoiceStatus, success: string, day?: string, method?: string) => run(() => setInvoiceStatus(invoice.id, status, day, method), success)
  const saveDetail = (patch: InvoiceDetailsPatch, success: string) => run(() => updateInvoiceDetails(invoice.id, patch), success)
  const owners = users.filter((user) => user.active || user.id === invoice.ownerId)
  const open = invoice.status === 'draft' || invoice.status === 'issued'
  const editable = canEdit && invoice.status !== 'cancelled'
  const pointsOfSale = usePointsOfSale()
  const { presets } = useInvoicePresets()
  const preset = presetFor(presets, invoice.presetId)
  const documentFields = documentFieldsFor(invoice, preset)
  const { locations } = useLocations()
  const { methods } = usePaymentMethods()
  const methodName = (id?: string) => methods.find((method) => method.id === id)?.name
  const { record: contact } = useRecord('contact', invoice.contactId)
  const recipient = contact?.email
  const sendable = canSend && (invoice.status === 'issued' || invoice.status === 'paid')
  useEffect(() => {
    let cancelled = false
    loadInvoiceSends(invoice.id).then((rows) => { if (!cancelled) setSends(rows) }).catch(() => undefined)
    return () => { cancelled = true }
  }, [invoice.id, sendsVersion])

  async function download() {
    setBusy(true)
    try {
      await downloadInvoicePdf(invoice.id, invoice.number)
    } catch (cause) {
      toast.error('No se pudo generar el PDF', { description: cause instanceof Error ? cause.message : undefined })
    } finally { setBusy(false) }
  }
  async function send() {
    setBusy(true)
    try {
      const result = await sendInvoiceEmail(invoice.id)
      toast.success('Factura enviada', { description: result.recipient })
      setSending(false)
    } catch (cause) {
      toast.error('No se pudo enviar la factura', { description: cause instanceof Error ? cause.message : undefined })
    } finally {
      setBusy(false)
      setSendsVersion((v) => v + 1)
    }
  }

  function toggleDocumentField(key: DocumentField) {
    const next = documentFields.includes(key) ? documentFields.filter((field) => field !== key) : [...documentFields, key]
    void saveDetail({ documentFields: next }, 'Campos de la factura actualizados')
  }

  return <div className="p-4 sm:p-6 max-w-6xl mx-auto">
    <Link to="/invoices" className="text-sm text-link-500 hover:text-link-600 mb-3 inline-block">← Facturas</Link>
    <div className="flex flex-wrap items-start gap-3 mb-5">
      <div>
        <div className="flex items-center gap-3"><h1 className="text-xl font-semibold text-navy-700">Factura {invoice.number}</h1><InvoiceStatusBadge invoice={invoice} /></div>
        <p className="text-sm text-navy-500 mt-0.5">Registrada el {formatDateTime(invoice.createdAt)} por {userById(invoice.createdBy)?.name ?? '—'}</p>
      </div>
      <div className="ml-auto flex flex-wrap gap-2">
        <Button onClick={() => navigate(`/invoices/${invoice.id}/document`)}>Ver documento</Button>
        <Button onClick={() => { void download() }} disabled={busy}>Descargar PDF</Button>
        {sendable && <Button onClick={() => setSending(true)} disabled={busy}>Enviar factura</Button>}
      {canEdit && <>
        {invoice.status === 'draft' && <>
          <Button onClick={() => setConfirm('delete')} disabled={busy}>Eliminar</Button>
          <Button onClick={() => navigate(`/invoices/${invoice.id}/edit`)} disabled={busy}>Editar</Button>
          <Button variant="primary" onClick={() => { void changeStatus('issued', 'Factura creada') }} disabled={busy}>Crear factura</Button>
        </>}
        {invoice.status === 'paid' && <Button onClick={() => { void changeStatus('issued', 'Pago revertido') }} disabled={busy}>Revertir pago</Button>}
        {open && <Button onClick={() => setConfirm('cancel')} disabled={busy}>Anular</Button>}
      </>}
      {/* Pasa una factura abierta a pagada: solo quien gestiona facturas. */}
      {invoice.status === 'issued' && canManage && <Button variant="primary" onClick={() => { setPaidMethodId(invoice.paymentMethodId ?? ''); setPaying(true) }} disabled={busy}>Registrar pago</Button>}
      </div>
    </div>
    {!canEdit && invoice.status !== 'cancelled' && <p className="mb-4 rounded-md bg-tan-100 border border-tan-300 px-4 py-3 text-sm text-tan-700">{invoice.status === 'draft'
      ? 'Solo quien registró este borrador, su asesor o quien gestiona facturas puede modificarlo.'
      : 'Solo quien tiene el permiso «Gestionar facturas» puede editar, anular o registrar el pago de esta factura.'}</p>}

    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
      <div className="space-y-4">
        <Card className="p-5 grid grid-cols-2 md:grid-cols-4 gap-4">
          <Field label="Contacto de facturación" value={invoice.contactId && <RecordLink type="contact" id={invoice.contactId} />} />
          <Field label="Empresa" value={invoice.companyId && <RecordLink type="company" id={invoice.companyId} />} />
          <Field label="Fecha de la factura" value={formatDay(invoice.issueDate)} />
          <Field label="Pagado el" value={invoice.paidOn && <>{formatDay(invoice.paidOn)}{methodName(invoice.paidMethodId) && <span className="text-navy-500"> · {methodName(invoice.paidMethodId)}</span>}{invoice.paidBy && <span className="block text-xs text-navy-500">Registró {userById(invoice.paidBy)?.name ?? '—'}</span>}</>} />
        </Card>

        <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[720px]">
          <thead><tr className="border-b border-border-light text-left text-navy-500">
            <th className="py-2.5 px-4 font-medium">Elemento de pedido</th>
            <th className="py-2.5 px-4 font-medium text-right">Cantidad</th>
            <th className="py-2.5 px-4 font-medium text-right">Precio unitario</th>
            <th className="py-2.5 px-4 font-medium text-right">Desc.</th>
            <th className="py-2.5 px-4 font-medium text-right">IVA</th>
            <th className="py-2.5 px-4 font-medium text-right">Total</th>
          </tr></thead>
          <tbody>{invoice.items.map((item, index) => <tr key={index} className="border-b border-border-light last:border-0 align-top">
            <td className="py-2.5 px-4">
              <p className="text-navy-700 font-medium">{item.name}</p>
              {item.description && <p className="text-xs text-navy-500">{item.description}</p>}
              {item.productId && <p className="text-xs text-navy-500">Catálogo{productById(item.productId)?.code ? ` · ${productById(item.productId)?.code}` : ''}</p>}
            </td>
            <td className="py-2.5 px-4 text-right text-navy-700 whitespace-nowrap">{item.quantity.toLocaleString('es-CO')}{item.unit ? ` ${item.unit}` : ''}</td>
            <td className="py-2.5 px-4 text-right text-navy-700 whitespace-nowrap">{cop.format(item.unitPrice)}</td>
            <td className="py-2.5 px-4 text-right text-navy-700 whitespace-nowrap">{item.discountPct ? `${item.discountPct} %` : '—'}</td>
            <td className="py-2.5 px-4 text-right text-navy-700 whitespace-nowrap">{item.taxRate} %</td>
            <td className="py-2.5 px-4 text-right text-navy-700 font-medium whitespace-nowrap">{cop.format(itemAmounts(item).total)}</td>
          </tr>)}</tbody>
        </table></Card>

        <InvoiceSummaryCard totals={invoice} />

        <Card className="p-4">
          <Label>Comentarios</Label>
          {editable
            ? <Textarea rows={4} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)}
                onBlur={() => { if (notes.trim() !== (invoice.notes ?? '')) void saveDetail({ notes }, 'Comentarios guardados') }} />
            : <p className="text-sm text-navy-700 whitespace-pre-wrap">{invoice.notes || '—'}</p>}
        </Card>
      </div>

      <div className="space-y-4">
        <Card className="p-4 space-y-4">
          {TEXT_DETAILS.filter((detail) => !(locations.length && detail.key === 'pointOfSale')).map((detail) => <div key={detail.key}><Label>{detail.label}</Label>
            {editable
              ? <DetailInput value={invoice[detail.key] ?? ''} maxLength={detail.maxLength} label={detail.label} disabled={busy}
                  list={detail.key === 'pointOfSale' ? 'invoice-detail-points-of-sale' : undefined}
                  onSave={(value) => { void saveDetail({ [detail.key]: value }, `${detail.label} actualizado`) }} />
              : <p className="text-sm text-navy-700 break-words">{invoice[detail.key] || '—'}</p>}
          </div>)}
          <datalist id="invoice-detail-points-of-sale">{pointsOfSale.map((point) => <option key={point} value={point} />)}</datalist>
          {locations.length > 0 && <div><Label>Sede (punto de venta)</Label>
            {editable
              ? <Select value={invoice.locationId ?? ''} disabled={busy} className="w-full" aria-label="Sede"
                  options={[{ value: '', label: invoice.locationId || !invoice.pointOfSale ? 'Sin sede' : `${invoice.pointOfSale} (sin sede)` },
                    ...locations.filter((item) => item.isActive || item.id === invoice.locationId).map((item) => ({ value: item.id, label: item.isActive ? item.name : `${item.name} (inactiva)` }))]}
                  onChange={(locationId) => { void saveDetail(locationId ? { locationId } : { locationId: null, pointOfSale: '' }, 'Sede actualizada') }} />
              : <p className="text-sm text-navy-700">{invoice.pointOfSale || '—'}</p>}
          </div>}
          {methods.length > 0 && <div><Label>Método de pago</Label>
            {editable
              ? <Select value={invoice.paymentMethodId ?? ''} disabled={busy} className="w-full" aria-label="Método de pago"
                  options={[{ value: '', label: 'Sin definir' }, ...paymentMethodOptions(methods, invoice.paymentMethodId)]}
                  onChange={(paymentMethodId) => { void saveDetail({ paymentMethodId: paymentMethodId || null }, 'Método de pago actualizado') }} />
              : <p className="text-sm text-navy-700">{methodName(invoice.paymentMethodId) ?? '—'}</p>}
          </div>}
        </Card>
        {sends.length > 0 && <Card className="p-4">
          <Label>Envíos por correo</Label>
          <ul className="space-y-1.5">{sends.map((item) => <li key={item.id} className="text-sm text-navy-700">
            <span className="break-all">{item.recipient}</span>
            <span className="block text-xs text-navy-500">
              {formatDateTime(item.createdAt)} · {userById(item.createdBy)?.name ?? '—'} · {item.status === 'sent' ? 'Enviada' : item.status === 'failed' ? 'Falló' : 'En cola'}
            </span>
          </li>)}</ul>
        </Card>}
        {presets.length > 1 && <Card className="p-4">
          <Label>Ajuste preestablecido</Label>
          {editable
            ? <Select value={preset.id ?? ''} disabled={busy} className="w-full" aria-label="Ajuste preestablecido"
                options={presets.map((item) => ({ value: item.id ?? '', label: item.isDefault ? `${item.name} (predeterminado)` : item.name }))}
                onChange={(presetId) => { if (presetId !== preset.id) void saveDetail({ presetId, documentFields: null }, 'Ajuste preestablecido actualizado') }} />
            : <p className="text-sm text-navy-700">{preset.name}</p>}
          <p className="text-xs text-navy-500 mt-1">Define cómo se ve el documento de la factura.</p>
        </Card>}
        {preset.allowFieldChanges && <Card className="p-4">
          <Label>Campos en el documento</Label>
          <p className="text-xs text-navy-500 mb-2">Van junto al número y las fechas (hasta {MAX_DOCUMENT_FIELDS}).</p>
          <div className="space-y-1.5">{DOCUMENT_FIELDS.map((field) => {
            const checked = documentFields.includes(field.key)
            return <label key={field.key} className="flex items-center gap-2 text-sm text-navy-700">
              <input type="checkbox" className="w-4 h-4 accent-primary" checked={checked}
                disabled={!editable || busy || (!checked && documentFields.length >= MAX_DOCUMENT_FIELDS)}
                onChange={() => toggleDocumentField(field.key)} />
              {field.label}
            </label>
          })}</div>
        </Card>}
        <Card className="p-4 space-y-4">
          <p className="text-xs text-navy-500">Estos datos se pueden corregir aun después de crear la factura.</p>
          <div><Label>Asesor</Label>
            {canEdit && invoice.status !== 'cancelled'
              ? <UserPicker users={owners} value={invoice.ownerId} disabled={busy} className="w-full"
                  onChange={(ownerId) => { if (ownerId !== invoice.ownerId) void run(() => updateInvoiceDetails(invoice.id, { ownerId }), 'Asesor actualizado') }} />
              : <p className="text-sm text-navy-700">{userById(invoice.ownerId)?.name ?? '—'}</p>}
          </div>
          <div><Label>Negocio</Label>
            {canEdit && invoice.status !== 'cancelled'
              ? <RecordSearchSelect type="deal" label="Negocio" value={invoice.dealId ?? ''} disabled={busy}
                  onChange={(dealId) => { void run(() => updateInvoiceDetails(invoice.id, { dealId }), dealId ? 'Negocio relacionado' : 'Negocio quitado') }} />
              : <RecordLink type="deal" id={invoice.dealId} />}
          </div>
          <div><Label>Vencimiento</Label>
            {canEdit && invoice.status !== 'cancelled'
              ? <Input type="date" value={invoice.dueDate ?? ''} min={invoice.issueDate} disabled={busy}
                  onChange={(e) => { void run(() => updateInvoiceDetails(invoice.id, { dueDate: e.target.value }), 'Vencimiento actualizado') }} />
              : <p className="text-sm text-navy-700">{formatDay(invoice.dueDate)}</p>}
          </div>
        </Card>
      </div>
    </div>

    <Modal open={paying} title="Registrar pago" onClose={() => setPaying(false)}>
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault()
        void run(() => registerInvoicePayment(invoice.id, paidOn, paidMethodId), 'Pago registrado').then((ok) => { if (ok) setPaying(false) })
      }}>
        <div><Label>Fecha de pago</Label><Input type="date" required value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></div>
        {methods.length > 0 && <div><Label>Método de pago</Label>
          <Select value={paidMethodId} onChange={setPaidMethodId} className="w-full"
            options={[{ value: '', label: 'Sin definir' }, ...paymentMethodOptions(methods, paidMethodId)]} /></div>}
        <p className="text-sm text-navy-500">Total pagado: <strong className="text-navy-700">{cop.format(invoice.total)}</strong></p>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={() => setPaying(false)} disabled={busy}>Cancelar</Button>
          <Button type="submit" variant="primary" disabled={busy || !paidOn}>{busy ? 'Guardando…' : 'Registrar pago'}</Button>
        </div>
      </form>
    </Modal>
    <Modal open={sending} title="Enviar factura" onClose={() => setSending(false)}>
      <div className="space-y-4">
        {recipient
          ? <p className="text-sm text-navy-700">Se enviará la factura <strong>{invoice.number}</strong> en PDF al contacto de facturación: <strong className="break-all">{recipient}</strong>.</p>
          : <p className="text-sm text-danger-500">El contacto de facturación no tiene correo. Agrégalo en su ficha para poder enviar la factura.</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={() => setSending(false)} disabled={busy}>Cancelar</Button>
          <Button variant="primary" onClick={() => { void send() }} disabled={busy || !recipient}>{busy ? 'Enviando…' : 'Enviar'}</Button>
        </div>
      </div>
    </Modal>
    <ConfirmDialog open={confirm === 'cancel'} busy={busy} title="Anular factura" confirmLabel="Anular"
      message={<>¿Anular la factura <strong>{invoice.number}</strong>? Deja de contar en los informes de ventas y no se puede revertir.</>}
      onCancel={() => setConfirm(null)} onConfirm={() => { void changeStatus('cancelled', 'Factura anulada').then(() => setConfirm(null)) }} />
    <ConfirmDialog open={confirm === 'delete'} busy={busy} title="Eliminar borrador"
      message={<>¿Eliminar el borrador <strong>{invoice.number}</strong>?</>}
      onCancel={() => setConfirm(null)}
      onConfirm={() => { void run(() => archiveInvoice(invoice.id, currentUser.id), 'Borrador eliminado').then((ok) => { if (ok) navigate('/invoices') }) }} />
  </div>
}

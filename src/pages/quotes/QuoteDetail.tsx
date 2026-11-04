import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { useAuth } from '../../context/useAuth'
import { itemAmounts } from '../../lib/invoiceRepository'
import { useInvoiceNumberReservation } from '../../hooks/useInvoiceNumberReservation'
import {
  archiveQuote, convertQuoteToInvoice, downloadQuotePdf, loadQuoteSends, quoteErrorMessage, sendQuoteEmail, setQuoteStatus, updateQuoteDetails,
  type QuoteSend,
} from '../../lib/quoteRepository'
import { useCanEditQuote, useQuote } from '../../hooks/useQuotes'
import { useRecord } from '../../hooks/useRecordData'
import { RecordLink, RecordSearchSelect } from '../../components/invoices/InvoiceParts'
import { QuoteStatusBadge, QuoteSummaryCard } from '../../components/quotes/QuoteParts'
import OrganizationLogo from '../../components/OrganizationLogo'
import UserPicker from '../../components/UserPicker'
import { Button, Card, ConfirmDialog, Field, Input, Label, Modal, Textarea } from '../../components/ui'
import { cop, formatDateTime } from '../../lib/format'
import { formatDay } from '../../lib/invoiceDisplay'
import { QUOTE_STATUS_LABELS, type Quote, type QuoteStatus } from '../../types'

/** Ficha de una cotización: documento, envío por correo, respuesta del cliente y factura. */
export default function QuoteDetail() {
  const { id } = useParams()
  const { quote, loading, missing } = useQuote(id)
  if (loading && !quote) return <p className="p-6 text-sm text-navy-500">Cargando cotización…</p>
  if (missing || !quote) return <p className="p-6 text-sm text-navy-500">La cotización no existe o fue eliminada. <Link to="/quotes" className="text-link-500">Volver a cotizaciones</Link></p>
  return <QuoteView quote={quote} />
}

type Confirm = 'delete' | 'accept' | 'reject' | 'expire' | 'draft' | 'markSent'

function QuoteView({ quote }: { quote: Quote }) {
  const { users, userById, productById, currentUser, bumpQuotes, bumpInvoices, stageById, stagesFor, moveDeal, addNote } = useCrm()
  const { organization } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const canEdit = useCanEditQuote()(quote)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [sending, setSending] = useState(false)
  const [converting, setConverting] = useState(false)
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [sends, setSends] = useState<QuoteSend[]>([])
  const [sendsVersion, setSendsVersion] = useState(0)
  const [notes, setNotes] = useState(quote.notes ?? '')
  const { record: contact } = useRecord('contact', quote.contactId)
  const { record: deal } = useRecord('deal', quote.dealId)
  const recipient = contact?.email
  const owner = userById(quote.ownerId)
  const owners = users.filter((user) => user.active || user.id === quote.ownerId)
  // Al aceptar, el negocio pasa a la etapa de cierre ganado de su pipeline (si aún está abierto).
  const wonStage = deal && stageById(deal.stageId)?.outcome === 'open' ? stagesFor(deal.pipelineId).find((stage) => stage.outcome === 'won') : undefined

  useEffect(() => {
    let cancelled = false
    loadQuoteSends(quote.id).then((rows) => { if (!cancelled) setSends(rows) }).catch(() => undefined)
    return () => { cancelled = true }
  }, [quote.id, sendsVersion])

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true)
    try {
      await action()
      bumpQuotes()
      toast.success(success, { description: quote.number })
      return true
    } catch (cause) {
      toast.error('No se pudo guardar', { description: quoteErrorMessage(cause) })
      return false
    } finally { setBusy(false) }
  }

  /** Nota en la cronología del negocio (o del contacto) cuando el cliente responde. */
  function noteOnTimeline(text: string) {
    const target = quote.dealId ? { objectType: 'deal' as const, id: quote.dealId } : quote.contactId ? { objectType: 'contact' as const, id: quote.contactId } : quote.companyId ? { objectType: 'company' as const, id: quote.companyId } : undefined
    if (target) void addNote(target, `<p>${text}</p>`).catch(() => undefined)
  }

  async function changeStatus(status: QuoteStatus, success: string) {
    const ok = await run(() => setQuoteStatus(quote.id, status), success)
    if (!ok) return
    const label = `Cotización ${quote.number} («${quote.title}», ${cop.format(quote.total)})`
    if (status === 'accepted') {
      noteOnTimeline(`${label} aceptada por el cliente.`)
      if (deal && wonStage) {
        try { await moveDeal(deal.id, wonStage.id); toast.success('Negocio movido', { description: wonStage.name }) }
        catch { toast.warning('No se pudo mover el negocio a su etapa ganada') }
      }
    }
    if (status === 'rejected') noteOnTimeline(`${label} rechazada por el cliente.`)
  }

  async function download() {
    setBusy(true)
    try { await downloadQuotePdf(quote.id, quote.number) }
    catch (cause) { toast.error('No se pudo generar el PDF', { description: cause instanceof Error ? cause.message : undefined }) }
    finally { setBusy(false) }
  }

  async function send() {
    setBusy(true)
    try {
      const result = await sendQuoteEmail(quote.id)
      toast.success('Cotización enviada', { description: result.recipient })
      setSending(false)
      bumpQuotes()
    } catch (cause) {
      toast.error('No se pudo enviar la cotización', { description: cause instanceof Error ? cause.message : undefined })
    } finally {
      setBusy(false)
      setSendsVersion((v) => v + 1)
    }
  }

  // Mientras el diálogo esté abierto, el número queda apartado para esta persona.
  const reservation = useInvoiceNumberReservation(converting, (next, previous) => {
    setInvoiceNumber((current) => (!current.trim() || current.trim() === previous ? next : current))
  })
  function openConvert() {
    setInvoiceNumber('')
    setConverting(true)
  }
  async function convert() {
    setBusy(true)
    try {
      const invoiceId = await convertQuoteToInvoice(quote.id, invoiceNumber)
      reservation.finish(invoiceNumber)
      bumpQuotes()
      bumpInvoices()
      toast.success('Factura creada en borrador', { description: 'Revísala y créala desde la factura.' })
      navigate(`/invoices/${invoiceId}/edit`)
    } catch (cause) {
      toast.error('No se pudo crear la factura', { description: quoteErrorMessage(cause) })
      setBusy(false)
    }
  }

  const sendable = canEdit && ['draft', 'sent', 'accepted'].includes(quote.status)
  const confirmations: Record<Confirm, { title: string; label: string; message: React.ReactNode; action: () => void }> = {
    delete: { title: 'Eliminar cotización', label: 'Eliminar', message: <>¿Eliminar la cotización <strong>{quote.number}</strong>?</>,
      action: () => { void run(() => archiveQuote(quote.id, currentUser.id), 'Cotización eliminada').then((ok) => { if (ok) navigate('/quotes') }) } },
    accept: { title: 'Marcar como aceptada', label: 'Aceptada', message: <>¿El cliente aceptó la cotización <strong>{quote.number}</strong>?
      {wonStage && <> El negocio <strong>{deal?.name}</strong> pasará a su etapa de cierre ganado «{wonStage.name}».</>}</>,
      action: () => { void changeStatus('accepted', 'Cotización aceptada').then(() => setConfirm(null)) } },
    reject: { title: 'Marcar como rechazada', label: 'Rechazada', message: <>¿El cliente rechazó la cotización <strong>{quote.number}</strong>? Podrás volverla a borrador para corregirla.</>,
      action: () => { void changeStatus('rejected', 'Cotización rechazada').then(() => setConfirm(null)) } },
    expire: { title: 'Marcar como vencida', label: 'Vencida', message: <>¿Marcar la cotización <strong>{quote.number}</strong> como vencida?</>,
      action: () => { void changeStatus('expired', 'Cotización vencida').then(() => setConfirm(null)) } },
    draft: { title: 'Volver a borrador', label: 'Volver a borrador', message: <>La cotización <strong>{quote.number}</strong> vuelve a borrador para corregir sus líneas, fechas o cliente. Después podrás enviarla de nuevo.</>,
      action: () => { void changeStatus('draft', 'Cotización en borrador').then(() => setConfirm(null)) } },
    markSent: { title: 'Marcar como enviada', label: 'Marcar como enviada', message: <>Para cuando la enviaste por otro medio (WhatsApp, en persona). Para enviarla por correo desde el CRM usa «Enviar por correo».</>,
      action: () => { void changeStatus('sent', 'Cotización marcada como enviada').then(() => setConfirm(null)) } },
  }
  const current = confirm ? confirmations[confirm] : null

  return <div className="p-4 sm:p-6 max-w-6xl mx-auto">
    <Link to={deal ? `/deals/${deal.id}` : '/quotes'} className="text-sm text-link-500 hover:text-link-600 mb-3 inline-block">← {deal ? deal.name : 'Cotizaciones'}</Link>
    <div className="flex flex-wrap items-start gap-3 mb-5">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3"><h1 className="text-xl font-semibold text-navy-700">{quote.title}</h1><QuoteStatusBadge quote={quote} /></div>
        <p className="text-sm text-navy-500 mt-0.5">{quote.number} · registrada el {formatDateTime(quote.createdAt)} por {userById(quote.createdBy)?.name ?? '—'}</p>
      </div>
      <div className="ml-auto flex flex-wrap gap-2">
        <Button onClick={() => { void download() }} disabled={busy}>Descargar PDF</Button>
        {sendable && <Button onClick={() => setSending(true)} disabled={busy}>{quote.status === 'draft' ? 'Enviar por correo' : 'Reenviar por correo'}</Button>}
        {canEdit && <>
          {quote.status === 'draft' && <>
            <Button onClick={() => setConfirm('delete')} disabled={busy}>Eliminar</Button>
            <Button onClick={() => setConfirm('markSent')} disabled={busy}>Marcar como enviada</Button>
            <Button variant="primary" onClick={() => navigate(`/quotes/${quote.id}/edit`)} disabled={busy}>Editar</Button>
          </>}
          {quote.status === 'sent' && <>
            <Button onClick={() => setConfirm('draft')} disabled={busy}>Volver a borrador</Button>
            <Button onClick={() => setConfirm('expire')} disabled={busy}>Vencida</Button>
            <Button onClick={() => setConfirm('reject')} disabled={busy}>Rechazada</Button>
            <Button variant="primary" onClick={() => setConfirm('accept')} disabled={busy}>Aceptada</Button>
          </>}
          {(quote.status === 'rejected' || quote.status === 'expired') && <>
            <Button onClick={() => setConfirm('delete')} disabled={busy}>Eliminar</Button>
            <Button variant="primary" onClick={() => setConfirm('draft')} disabled={busy}>Volver a borrador</Button>
          </>}
          {quote.status === 'accepted' && !quote.invoiceId && <Button variant="primary" onClick={openConvert} disabled={busy}>Convertir en factura</Button>}
        </>}
        {quote.invoiceId && <Button variant="primary" onClick={() => navigate(`/invoices/${quote.invoiceId}`)}>Ver factura</Button>}
      </div>
    </div>
    {!canEdit && <p className="mb-4 rounded-md bg-tan-100 border border-tan-300 px-4 py-3 text-sm text-tan-700">Solo el asesor, quien la registró o un administrador puede modificar esta cotización.</p>}

    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
      <div className="space-y-4">
        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-4 mb-5 pb-5 border-b border-border-light">
            <div className="flex items-center gap-2"><OrganizationLogo /><span className="font-semibold text-navy-700">{organization?.name}</span></div>
            <div className="text-right">
              <p className="text-2xl font-semibold text-navy-700">Cotización</p>
              <p className="text-sm text-navy-500">{quote.number} · {formatDay(quote.issueDate)}</p>
              {quote.expiresOn && <p className="text-xs text-navy-500 mt-0.5">Válida hasta el {formatDay(quote.expiresOn)}</p>}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Contacto" value={quote.contactId && <RecordLink type="contact" id={quote.contactId} />} />
            <Field label="Empresa" value={quote.companyId && <RecordLink type="company" id={quote.companyId} />} />
            <Field label="Preparada por" value={owner?.name} />
          </div>
        </Card>

        <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[720px]">
          <thead><tr className="border-b border-border-light text-left text-navy-500">
            <th className="py-2.5 px-4 font-medium">Producto o servicio</th>
            <th className="py-2.5 px-4 font-medium text-right">Cantidad</th>
            <th className="py-2.5 px-4 font-medium text-right">Precio unitario</th>
            <th className="py-2.5 px-4 font-medium text-right">Desc.</th>
            <th className="py-2.5 px-4 font-medium text-right">IVA</th>
            <th className="py-2.5 px-4 font-medium text-right">Total</th>
          </tr></thead>
          <tbody>{quote.items.map((item, index) => <tr key={index} className="border-b border-border-light last:border-0 align-top">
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

        <QuoteSummaryCard totals={quote} />

        {quote.terms && <Card className="p-4">
          <Label>Términos y condiciones</Label>
          <p className="text-sm text-navy-700 whitespace-pre-wrap">{quote.terms}</p>
        </Card>}
      </div>

      <div className="space-y-4">
        <Card className="p-4 space-y-3">
          <Field label="Estado" value={QUOTE_STATUS_LABELS[quote.status]} />
          {quote.sentAt && <Field label="Enviada" value={formatDateTime(quote.sentAt)} />}
          {quote.decidedAt && <Field label="Respondida" value={formatDateTime(quote.decidedAt)} />}
          {quote.invoiceId && <Field label="Factura" value={<Link to={`/invoices/${quote.invoiceId}`} className="text-link-500 hover:text-link-600">Ver factura</Link>} />}
          <Field label="Total" value={cop.format(quote.total)} />
        </Card>
        <Card className="p-4 space-y-4">
          <p className="text-xs text-navy-500">Estos datos se pueden corregir en cualquier estado.</p>
          <div><Label>Asesor</Label>
            {canEdit
              ? <UserPicker users={owners} value={quote.ownerId} disabled={busy} className="w-full"
                  onChange={(ownerId) => { if (ownerId !== quote.ownerId) void run(() => updateQuoteDetails(quote.id, { ownerId }), 'Asesor actualizado') }} />
              : <p className="text-sm text-navy-700">{owner?.name ?? '—'}</p>}
          </div>
          <div><Label>Negocio</Label>
            {canEdit
              ? <RecordSearchSelect type="deal" label="Negocio" value={quote.dealId ?? ''} disabled={busy}
                  onChange={(dealId) => { void run(() => updateQuoteDetails(quote.id, { dealId }), dealId ? 'Negocio relacionado' : 'Negocio quitado') }} />
              : <RecordLink type="deal" id={quote.dealId} />}
          </div>
          <div><Label>Válida hasta</Label>
            {canEdit
              ? <Input type="date" value={quote.expiresOn ?? ''} min={quote.issueDate} disabled={busy}
                  onChange={(e) => { void run(() => updateQuoteDetails(quote.id, { expiresOn: e.target.value }), 'Validez actualizada') }} />
              : <p className="text-sm text-navy-700">{formatDay(quote.expiresOn)}</p>}
          </div>
          <div><Label>Notas internas</Label>
            {canEdit
              ? <Textarea rows={4} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)}
                  onBlur={() => { if (notes.trim() !== (quote.notes ?? '')) void run(() => updateQuoteDetails(quote.id, { notes }), 'Notas guardadas') }} />
              : <p className="text-sm text-navy-700 whitespace-pre-wrap">{quote.notes || '—'}</p>}
          </div>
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
      </div>
    </div>

    <Modal open={sending} title={quote.status === 'draft' ? 'Enviar cotización' : 'Reenviar cotización'} onClose={() => setSending(false)}>
      <div className="space-y-4">
        {recipient
          ? <p className="text-sm text-navy-700">Se enviará la cotización <strong>{quote.number}</strong> en PDF al contacto: <strong className="break-all">{recipient}</strong>.
            {quote.status === 'draft' && ' Quedará como «Enviada».'}</p>
          : <p className="text-sm text-danger-500">{quote.contactId ? 'El contacto no tiene correo. Agrégalo en su ficha para poder enviar la cotización.' : 'La cotización no tiene contacto. Edítala y elige uno para enviarla por correo.'}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={() => setSending(false)} disabled={busy}>Cancelar</Button>
          <Button variant="primary" onClick={() => { void send() }} disabled={busy || !recipient}>{busy ? 'Enviando…' : 'Enviar'}</Button>
        </div>
      </div>
    </Modal>
    <Modal open={converting} title="Convertir en factura" onClose={() => setConverting(false)}>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void convert() }}>
        <p className="text-sm text-navy-700">Se crea una factura en borrador con el mismo cliente, negocio, asesor y productos de <strong>{quote.number}</strong> ({cop.format(quote.total)}). Después podrás revisarla y crearla.</p>
        <div><Label>Número de factura</Label>
          <Input required value={invoiceNumber} maxLength={40} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="Ej. CDCVFP-6553" /></div>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={() => setConverting(false)} disabled={busy}>Cancelar</Button>
          <Button type="submit" variant="primary" disabled={busy || !invoiceNumber.trim()}>{busy ? 'Creando…' : 'Crear factura'}</Button>
        </div>
      </form>
    </Modal>
    <ConfirmDialog open={Boolean(current)} busy={busy} title={current?.title ?? ''} confirmLabel={current?.label}
      tone={confirm === 'delete' || confirm === 'reject' ? 'danger' : 'primary'}
      message={current?.message} onCancel={() => setConfirm(null)} onConfirm={() => current?.action()} />
  </div>
}

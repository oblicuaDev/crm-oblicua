import { Link, useNavigate, useParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import { Badge, Button, Card, Field, cop, formatDate } from '../../components/ui'
import { lineTotal, quoteTotals, type QuoteStatus } from '../../types'
import { useRecordSearch } from '../../hooks/useRecordData'
import { useAuth } from '../../context/AuthContext'
import OrganizationLogo from '../../components/OrganizationLogo'

export const statusTone: Record<QuoteStatus, 'neutral' | 'info' | 'success' | 'danger' | 'warning'> =
  {
    Borrador: 'neutral',
    Enviada: 'info',
    Aceptada: 'success',
    Rechazada: 'danger',
    Vencida: 'warning',
  }

function QuoteDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const {
    quotes,
    userById,
    setQuoteStatus,
    deleteQuote,
    moveDeal,
    stagesFor,
    addActivity,
    currentUser,
  } = useCrm()
  const { organization } = useAuth()
  // Prototipo: opciones de los primeros 200 por nombre (los registros ya no se cargan todos).
  const contacts = useRecordSearch('contact', '', 200).records
  const companies = useRecordSearch('company', '', 200).records
  const deals = useRecordSearch('deal', '', 200).records

  const quote = quotes.find((q) => q.id === id)
  if (!quote) return <div className="p-6 text-navy-500">Cotización no encontrada.</div>

  const deal = deals.find((d) => d.id === quote.dealId)
  const contact = contacts.find((c) => c.id === quote.contactId)
  const company = companies.find((c) => c.id === quote.companyId)
  const owner = userById(quote.ownerId)
  const totals = quoteTotals(quote)

  function send() {
    setQuoteStatus(quote!.id, 'Enviada')
    addActivity({
      type: 'email',
      objectType: 'deal',
      objectId: quote!.dealId,
      authorId: currentUser.id,
      subject: `Cotización ${quote!.number} — ${quote!.title}`,
      body: `Se envió la cotización ${quote!.number} por ${cop.format(totals.total)} a ${
        contact ? `${contact.firstName} ${contact.lastName}` : 'el cliente'
      }.`,
      direction: 'saliente',
    })
  }

  function accept() {
    setQuoteStatus(quote!.id, 'Aceptada')
    // Aceptar mueve el negocio a la etapa «ganado» de su pipeline, si existe.
    const won = deal ? stagesFor(deal.pipelineId).find((stage) => stage.outcome === 'won') : undefined
    if (deal && won) void moveDeal(deal.id, won.id).catch(() => undefined)
    addActivity({
      type: 'note',
      objectType: 'deal',
      objectId: quote!.dealId,
      authorId: currentUser.id,
      body: `Cotización ${quote!.number} aceptada por el cliente. El negocio pasa a su etapa de cierre ganado.`,
    })
  }

  function reject() {
    setQuoteStatus(quote!.id, 'Rechazada')
    addActivity({
      type: 'note',
      objectType: 'deal',
      objectId: quote!.dealId,
      authorId: currentUser.id,
      body: `Cotización ${quote!.number} rechazada por el cliente.`,
    })
  }

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto">
      <Link
        to={deal ? `/deals/${deal.id}` : '/quotes'}
        className="text-sm text-link-500 hover:text-link-600 mb-3 inline-block"
      >
        ← {deal ? deal.name : 'Cotizaciones'}
      </Link>

      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold text-navy-700">{quote.title}</h1>
            <Badge tone={statusTone[quote.status]}>{quote.status}</Badge>
          </div>
          <p className="text-sm text-navy-500">
            {quote.number} · Vence {formatDate(quote.expiresAt)}
          </p>
        </div>

        <div className="ml-auto flex items-center gap-2">
          {quote.status === 'Borrador' && (
            <Button variant="primary" onClick={send}>
              Enviar al cliente
            </Button>
          )}
          {quote.status === 'Enviada' && (
            <>
              <Button variant="primary" onClick={accept}>
                Marcar aceptada
              </Button>
              <Button onClick={reject}>Marcar rechazada</Button>
            </>
          )}
          <Button onClick={() => navigate(`/quotes/${quote.id}/edit`)}>Editar</Button>
          <Button
            onClick={() => {
              deleteQuote(quote.id)
              navigate(deal ? `/deals/${deal.id}` : '/quotes')
            }}
          >
            Eliminar
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_260px] gap-5 items-start">
        {/* Documento */}
        <Card className="p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 mb-6 pb-6 border-b border-border-light">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <OrganizationLogo />
                <span className="font-semibold text-navy-700">{organization?.name}</span>
              </div>
              {owner?.email && <p className="text-xs text-navy-500">{owner.email}</p>}
            </div>
            <div className="text-right">
              <p className="font-serif text-2xl text-navy-700">Cotización</p>
              <p className="text-sm text-navy-500">{quote.number}</p>
              <p className="text-xs text-navy-500 mt-1">Emitida {formatDate(quote.createdAt)}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-6">
            <div>
              <p className="text-xs text-navy-500 mb-1">Para</p>
              {company ? (
                <Link
                  to={`/companies/${company.id}`}
                  className="text-sm font-medium text-link-500 hover:text-link-600"
                >
                  {company.name}
                </Link>
              ) : (
                <p className="text-sm text-navy-700">—</p>
              )}
              {contact && (
                <Link
                  to={`/contacts/${contact.id}`}
                  className="block text-sm text-link-500 hover:text-link-600"
                >
                  {contact.firstName} {contact.lastName}
                </Link>
              )}
              {contact && <p className="text-xs text-navy-500">{contact.email}</p>}
            </div>
            <div>
              <p className="text-xs text-navy-500 mb-1">Preparada por</p>
              <p className="text-sm text-navy-700">{owner?.name}</p>
              <p className="text-xs text-navy-500">{owner?.email}</p>
            </div>
          </div>

          <div className="overflow-x-auto mb-5"><table className="w-full text-sm min-w-[520px]">
            <thead>
              <tr className="border-b border-border-light text-left text-navy-500">
                <th className="py-2 font-medium">Concepto</th>
                <th className="py-2 font-medium w-20 text-right">Cant.</th>
                <th className="py-2 font-medium w-32 text-right">Unitario</th>
                <th className="py-2 font-medium w-20 text-right">Desc.</th>
                <th className="py-2 font-medium w-36 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {quote.lineItems.map((l) => (
                <tr key={l.id} className="border-b border-border-light last:border-0">
                  <td className="py-2.5">
                    <p className="text-navy-700 font-medium">{l.name}</p>
                    {l.description && <p className="text-xs text-navy-500">{l.description}</p>}
                  </td>
                  <td className="py-2.5 text-right text-navy-700">{l.quantity}</td>
                  <td className="py-2.5 text-right text-navy-700">{cop.format(l.unitPrice)}</td>
                  <td className="py-2.5 text-right text-navy-700">
                    {l.discountPct ? `${l.discountPct}%` : '—'}
                  </td>
                  <td className="py-2.5 text-right text-navy-700 font-medium">
                    {cop.format(lineTotal(l))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>

          <div className="ml-auto w-full sm:w-72 space-y-2 text-sm">
            <Row label="Subtotal bruto" value={cop.format(totals.listTotal)} />
            <Row label="Descuentos" value={`− ${cop.format(totals.discount)}`} />
            <Row label="Subtotal" value={cop.format(totals.subtotal)} strong />
            <Row label={`IVA (${quote.taxPct}%)`} value={cop.format(totals.tax)} />
            <div className="flex items-center justify-between border-t border-border-light pt-2">
              <span className="font-semibold text-navy-700">Total</span>
              <span className="font-semibold text-navy-700 text-lg">
                {cop.format(totals.total)}
              </span>
            </div>
          </div>

          {quote.terms && (
            <div className="mt-6 pt-5 border-t border-border-light">
              <p className="text-xs font-medium text-navy-500 mb-1">Términos y condiciones</p>
              <p className="text-sm text-navy-700 whitespace-pre-wrap">{quote.terms}</p>
            </div>
          )}

          {quote.status === 'Enviada' && (
            <div className="mt-6 pt-5 border-t border-border-light flex items-center gap-3">
              <div className="flex-1">
                <p className="text-xs text-navy-500 mb-1">Firma del cliente</p>
                <div className="border-b border-dashed border-border h-8" />
              </div>
              <div className="flex-1">
                <p className="text-xs text-navy-500 mb-1">Fecha</p>
                <div className="border-b border-dashed border-border h-8" />
              </div>
            </div>
          )}
        </Card>

        {/* Panel lateral */}
        <div className="space-y-4">
          <Card className="p-4 space-y-3">
            <p className="text-sm font-semibold text-navy-700">Detalles</p>
            <Field label="Estado" value={<Badge tone={statusTone[quote.status]}>{quote.status}</Badge>} />
            <Field
              label="Negocio"
              value={
                deal ? (
                  <Link to={`/deals/${deal.id}`} className="text-link-500 hover:text-link-600">
                    {deal.name}
                  </Link>
                ) : (
                  '—'
                )
              }
            />
            <Field label="Propietario" value={owner?.name} />
            <Field label="Creada" value={formatDate(quote.createdAt)} />
            <Field label="Vence" value={formatDate(quote.expiresAt)} />
            {quote.sentAt && <Field label="Enviada" value={formatDate(quote.sentAt)} />}
            {quote.decidedAt && <Field label="Respondida" value={formatDate(quote.decidedAt)} />}
            <Field label="Valor total" value={cop.format(totals.total)} />
          </Card>

          {quote.notes && (
            <Card className="p-4">
              <p className="text-sm font-semibold text-navy-700 mb-2">Notas internas</p>
              <p className="text-sm text-navy-500 whitespace-pre-wrap">{quote.notes}</p>
            </Card>
          )}
        </div>
      </div>
    </div>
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

export default QuoteDetail

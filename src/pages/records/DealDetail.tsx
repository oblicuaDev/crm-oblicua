import { Link, useNavigate, useParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import RecordLayout, { type Association } from '../../components/RecordLayout'
import { Badge, Button, Card, Field, Select, cop, formatDate } from '../../components/ui'
import { DEAL_STAGES, quoteTotals, type DealStage } from '../../types'
import { statusTone } from '../quotes/QuoteDetail'

function DealDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { deals, contacts, companies, tasks, userById, moveDeal, quotesForDeal } = useCrm()
  const deal = deals.find((d) => d.id === id)

  if (!deal) return <div className="p-6 text-navy-500">Negocio no encontrado.</div>

  const company = companies.find((c) => c.id === deal.companyId)
  const owner = userById(deal.ownerId)

  const relatedContacts: Association[] = deal.contactIds
    .map((cid) => contacts.find((c) => c.id === cid))
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .map((c) => ({
      type: 'contact' as const,
      id: c.id,
      title: `${c.firstName} ${c.lastName}`,
      subtitle: c.jobTitle,
      to: `/contacts/${c.id}`,
    }))

  const relatedCompany: Association[] = company
    ? [
        {
          type: 'company' as const,
          id: company.id,
          title: company.name,
          subtitle: `${company.industry} · ${company.city}`,
          to: `/companies/${company.id}`,
        },
      ]
    : []

  const relatedTasks: Association[] = tasks
    .filter((t) => t.objectType === 'deal' && t.objectId === deal.id)
    .map((t) => ({
      type: 'task' as const,
      id: t.id,
      title: t.title,
      subtitle: `Vence ${formatDate(t.dueDate)} · ${t.status}`,
      to: '/tasks',
    }))

  const quotes = quotesForDeal(deal.id)

  const quotesPanel = (
    <Card className="p-4">
      <div className="flex items-center gap-2 mb-3">
        <p className="text-sm font-semibold text-navy-700">
          Cotizaciones <span className="text-navy-500 font-normal">({quotes.length})</span>
        </p>
        <Button
          size="sm"
          variant="primary"
          className="ml-auto"
          onClick={() => navigate(`/quotes/new?deal=${deal.id}`)}
        >
          Crear
        </Button>
      </div>
      {quotes.length === 0 ? (
        <p className="text-xs text-navy-500">
          Aún no hay cotizaciones para este negocio.
        </p>
      ) : (
        <div className="space-y-2">
          {quotes.map((q) => (
            <Link
              key={q.id}
              to={`/quotes/${q.id}`}
              className="block border border-border-light rounded-md p-2.5 hover:bg-canvas transition-colors"
            >
              <div className="flex items-center gap-2 mb-1">
                <span className="text-sm font-medium text-teal-500 leading-snug">{q.title}</span>
                <span className="ml-auto shrink-0">
                  <Badge tone={statusTone[q.status]}>{q.status}</Badge>
                </span>
              </div>
              <p className="text-xs text-navy-500">
                {q.number} · {cop.format(quoteTotals(q).total)}
              </p>
              <p className="text-xs text-navy-500">Vence {formatDate(q.expiresAt)}</p>
            </Link>
          ))}
        </div>
      )}
    </Card>
  )

  return (
    <RecordLayout
      objectType="deal"
      objectId={deal.id}
      title={deal.name}
      subtitle={cop.format(deal.amount)}
      initials={deal.name.slice(0, 2).toUpperCase()}
      backTo="/deals"
      backLabel="Negocios"
      fields={
        <>
          <Field label="Valor" value={cop.format(deal.amount)} />
          <Field
            label="Etapa del negocio"
            value={
              <Select
                value={deal.stage}
                onChange={(v) => moveDeal(deal.id, v as DealStage)}
                options={DEAL_STAGES.map((s) => ({ value: s, label: s }))}
                className="w-full"
              />
            }
          />
          <Field label="Fecha de cierre" value={formatDate(deal.closeDate)} />
          <Field
            label="Prioridad"
            value={<Badge tone={deal.priority === 'Alta' ? 'warning' : 'neutral'}>{deal.priority}</Badge>}
          />
          <Field label="Propietario del negocio" value={owner?.name} />
          <Field label="Empresa" value={company?.name} />
          <Field label="Fecha de creación" value={formatDate(deal.createdAt)} />
        </>
      }
      extraPanel={quotesPanel}
      associations={[
        { heading: 'Contactos', items: relatedContacts },
        { heading: 'Empresa', items: relatedCompany },
        { heading: 'Tareas', items: relatedTasks },
      ]}
    />
  )
}

export default DealDetail

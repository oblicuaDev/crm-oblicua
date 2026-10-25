import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import CustomFields from '../../components/CustomFields'
import DealFields from '../../components/DealFields'
import NoteComposer from '../../components/NoteComposer'
import { AboutCard, ActivityTimeline, AssociationCard, RecordActions, RecordGrid, type Related } from '../../components/record/RecordParts'
import { Avatar, Card, cop } from '../../components/ui'
import { companyInitials } from '../../lib/initials'
import { quoteTotals } from '../../types'

export default function DealDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { deals, dealLoading, dealError, stageById, pipelineById, contactsForDeal, companiesForDeal, quotesForDeal } = useCrm()
  const deal = deals.find((item) => item.id === id)
  const [noteOpen, setNoteOpen] = useState(false)
  if (dealLoading) return <p className="p-6 text-sm text-navy-500">Cargando negocio…</p>
  if (!deal) return <div className="p-6 text-sm text-navy-500">{dealError || 'Negocio no encontrado.'} <Link to="/deals" className="text-teal-500">Volver a negocios</Link></div>

  const stage = stageById(deal.stageId)
  const relatedContacts: Related[] = contactsForDeal(deal.id).map((c) => ({ id: c.id, title: `${c.firstName} ${c.lastName}`, subtitle: c.email, to: `/contacts/${c.id}` }))
  const relatedCompanies: Related[] = companiesForDeal(deal.id).map((c) => ({ id: c.id, title: c.name, subtitle: c.domain, to: `/companies/${c.id}` }))
  // Las cotizaciones siguen siendo de prototipo (en memoria).
  const relatedQuotes: Related[] = quotesForDeal(deal.id).map((q) => ({ id: q.id, title: q.title, subtitle: `${q.number} · ${cop.format(quoteTotals(q).total)} · ${q.status}`, to: `/quotes/${q.id}` }))

  return <>
    <RecordGrid
      back={<Link to="/deals" className="inline-block text-sm text-teal-500 hover:text-teal-600 mb-4">← Negocios</Link>}
      left={<>
        <Card className="p-5">
          <div className="flex items-center gap-3 mb-3"><Avatar initials={companyInitials(deal.name)} size="lg" /><div className="min-w-0">
            <h1 className="text-lg font-semibold text-navy-700 leading-tight">{deal.name}</h1>
            <p className="text-sm text-navy-700 mt-0.5">{cop.format(deal.amount)}</p>
            <p className="text-xs text-navy-500">{pipelineById(deal.pipelineId)?.name} · {stage?.name}</p>
          </div></div>
          <RecordActions onNote={() => setNoteOpen(true)} />
        </Card>
        <AboutCard>
          <DealFields deal={deal} />
          <CustomFields objectType="deal" objectId={deal.id} hideEmpty />
        </AboutCard>
      </>}
      center={<ActivityTimeline objectType="deal" objectId={deal.id} description="Notas y actividades relacionadas con este negocio." />}
      right={<>
        <AssociationCard title="Contactos" items={relatedContacts} />
        <AssociationCard title="Empresas" items={relatedCompanies} />
        <AssociationCard title="Cotizaciones" items={relatedQuotes} onAdd={() => navigate(`/quotes/new?deal=${deal.id}`)} />
        <AssociationCard title="Archivos adjuntos" items={[]} />
      </>}
    />
    {noteOpen && <NoteComposer target={{ objectType: 'deal', id: deal.id }} onClose={() => setNoteOpen(false)} />}
  </>
}

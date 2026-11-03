import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useCrm } from '../../context/CrmContext'
import CustomFields from '../../components/CustomFields'
import DealFields from '../../components/DealFields'
import NoteComposer from '../../components/NoteComposer'
import RecordAssociations from '../../components/record/RecordAssociations'
import RecordAttachments from '../../components/record/RecordAttachments'
import RecordTabs from '../../components/record/RecordTabs'
import RecordTasks from '../../components/tasks/RecordTasks'
import RecordInvoices from '../../components/invoices/RecordInvoices'
import TaskFormDrawer from '../../components/tasks/TaskFormDrawer'
import { AboutCard, FieldGroupCards, AssociationCard, RecordActions, RecordGrid, type Related } from '../../components/record/RecordParts'
import { Avatar, Card, RecordSkeleton } from '../../components/ui'
import { cop, formatDate, formatDateTime } from '../../lib/format'
import { companyInitials } from '../../lib/initials'
import { QUOTE_STATUS_LABELS } from '../../types'
import { useQuoteList } from '../../hooks/useQuotes'
import { useRecord } from '../../hooks/useRecordData'

export default function DealDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { stageById, pipelineById, userById } = useCrm()
  const { record: deal, loading: dealLoading } = useRecord('deal', id)
  const quotes = useQuoteList({ record: { type: 'deal', id }, sort: 'issueDate', desc: true }, 0, 20, Boolean(id))
  const [noteOpen, setNoteOpen] = useState<false | 'note' | 'call' | 'meeting' | 'whatsapp'>(false)
  const [taskOpen, setTaskOpen] = useState(false)
  if (!deal && dealLoading) return <RecordSkeleton label="Cargando negocio…" />
  if (!deal) return <div className="p-6 text-sm text-navy-500">{'Negocio no encontrado.'} <Link to="/deals" className="text-link-500">Volver a negocios</Link></div>

  const stage = stageById(deal.stageId)
  const relatedQuotes: Related[] = quotes.quotes.map((q) => ({ id: q.id, title: q.title, subtitle: `${q.number} · ${cop.format(q.total)} · ${QUOTE_STATUS_LABELS[q.status]}`, to: `/quotes/${q.id}` }))

  return <>
    <RecordGrid
      back={<Link to="/deals" className="inline-block text-sm text-link-500 hover:text-link-600 mb-4">← Negocios</Link>}
      left={<>
        <Card className="p-5">
          <div className="flex items-center gap-3 mb-3"><Avatar initials={companyInitials(deal.name)} size="lg" /><div className="min-w-0">
            <h1 className="text-lg font-semibold text-navy-700 leading-tight">{deal.name}</h1>
            <p className="text-sm text-navy-700 mt-0.5">{cop.format(deal.amount)}</p>
            <p className="text-xs text-navy-500">{pipelineById(deal.pipelineId)?.name} · {stage?.name}</p>
          </div></div>
          <RecordActions onNote={() => setNoteOpen('note')} onCall={() => setNoteOpen('call')} onMeeting={() => setNoteOpen('meeting')} onWhatsapp={() => setNoteOpen('whatsapp')} onTask={() => setTaskOpen(true)} />
        </Card>
        <AboutCard>
          <DealFields deal={deal} />
          <CustomFields objectType="deal" objectId={deal.id} groupId={null} hideEmpty />
        </AboutCard>
        <FieldGroupCards objectType="deal" objectId={deal.id} />
      </>}
      center={<RecordTabs objectType="deal" objectId={deal.id} showActivity={Boolean(noteOpen) || taskOpen}
        description="Notas, llamadas, reuniones y tareas relacionadas con este negocio."
        info={[
          { label: 'Nombre del negocio', value: deal.name },
          { label: 'Valor del negocio', value: cop.format(deal.amount) },
          { label: 'Pipeline', value: pipelineById(deal.pipelineId)?.name ?? '—' },
          { label: 'Etapa del negocio', value: stage?.name ?? '—' },
          { label: 'Propietario del negocio', value: userById(deal.ownerId)?.name ?? '—' },
          { label: 'Fecha de creación', value: formatDate(deal.createdAt) },
          { label: 'Fecha de última actividad', value: deal.lastActivityAt ? formatDateTime(deal.lastActivityAt) : '—' },
        ]} />}
      right={<>
        <RecordAssociations sourceType="deal" sourceId={deal.id} targets={['contact', 'company']} />
        <RecordTasks objectType="deal" objectId={deal.id} onAdd={() => setTaskOpen(true)} />
        <RecordInvoices objectType="deal" objectId={deal.id} />
        <AssociationCard title="Cotizaciones" items={relatedQuotes} onAdd={() => navigate(`/quotes/new?deal=${deal.id}`)} />
        <RecordAttachments objectType="deal" objectId={deal.id} />
      </>}
    />
    {noteOpen && <NoteComposer kind={noteOpen} target={{ objectType: 'deal', id: deal.id }} onClose={() => setNoteOpen(false)} />}
    {taskOpen && <TaskFormDrawer open links={[{ type: 'deal', id: deal.id }]} onClose={() => setTaskOpen(false)} />}
  </>
}

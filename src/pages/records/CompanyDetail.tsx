import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import CustomFields from '../../components/CustomFields'
import NoteComposer from '../../components/NoteComposer'
import RecordAssociations from '../../components/record/RecordAssociations'
import RecordAttachments from '../../components/record/RecordAttachments'
import RecordTabs from '../../components/record/RecordTabs'
import RecordOwnerSelect from '../../components/RecordOwnerSelect'
import RecordTasks from '../../components/tasks/RecordTasks'
import RecordInvoices from '../../components/invoices/RecordInvoices'
import TaskFormDrawer from '../../components/tasks/TaskFormDrawer'
import { EditCompanyDrawer, EditDetailsButton } from '../../components/record/EditRecordDetails'
import { AboutCard, FieldGroupCards, RecordActions, RecordGrid } from '../../components/record/RecordParts'
import { Avatar, Card, RecordSkeleton } from '../../components/ui'
import { formatDate, formatDateTime } from '../../lib/format'
import { companyInitials } from '../../lib/initials'
import { useRecord } from '../../hooks/useRecordData'
import { useCrm } from '../../context/CrmContext'

export default function CompanyDetail() {
  const { id = '' } = useParams()
  const { userById } = useCrm()
  const { record: company, loading: companyLoading } = useRecord('company', id)
  const [noteOpen, setNoteOpen] = useState<false | 'note' | 'call' | 'meeting' | 'whatsapp'>(false)
  const [taskOpen, setTaskOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  if (!company && companyLoading) return <RecordSkeleton label="Cargando empresa…" />
  if (!company) return <div className="p-6 text-sm text-navy-500">{'Empresa no encontrada.'} <Link to="/companies" className="text-link-500">Volver a empresas</Link></div>


  return <>
    <RecordGrid
      back={<Link to="/companies" className="inline-block text-sm text-link-500 hover:text-link-600 mb-4">← Empresas</Link>}
      left={<>
        <Card className="p-5">
          <div className="flex items-center gap-3 mb-3"><Avatar initials={companyInitials(company.name)} size="lg" /><div className="min-w-0">
            <h1 className="text-lg font-semibold text-navy-700 leading-tight">{company.name}</h1>
            <a href={`https://${company.domain}`} target="_blank" rel="noopener noreferrer" className="block text-sm text-link-500 break-all mt-0.5">{company.domain} ↗</a>
          </div><EditDetailsButton label="Editar empresa" onClick={() => setEditing(true)} /></div>
          <RecordActions onNote={() => setNoteOpen('note')} onCall={() => setNoteOpen('call')} onMeeting={() => setNoteOpen('meeting')} onWhatsapp={() => setNoteOpen('whatsapp')} onTask={() => setTaskOpen(true)} />
        </Card>
        <AboutCard>
          <div><p className="text-xs text-navy-500 mb-0.5">Propietario de la empresa</p><RecordOwnerSelect objectType="company" recordId={company.id} className="w-full" inline /></div>
          <div><p className="text-xs text-navy-500">Fecha de creación</p><p className="text-sm text-navy-700">{formatDate(company.createdAt)}</p></div>
          <div><p className="text-xs text-navy-500">Fecha de última actividad</p><p className="text-sm text-navy-700">{company.lastActivityAt ? formatDateTime(company.lastActivityAt) : '—'}</p></div>
          <CustomFields objectType="company" objectId={company.id} groupId={null} hideEmpty />
        </AboutCard>
        <FieldGroupCards objectType="company" objectId={company.id} />
      </>}
      center={<RecordTabs objectType="company" objectId={company.id} showActivity={Boolean(noteOpen) || taskOpen}
        description="Notas, llamadas, reuniones y tareas relacionadas con esta empresa."
        info={[
          { label: 'Nombre de la empresa', value: company.name },
          { label: 'Dominio web de la empresa', value: company.domain || '—' },
          { label: 'Propietario de la empresa', value: userById(company.ownerId)?.name ?? '—' },
          { label: 'Fecha de creación', value: formatDate(company.createdAt) },
          { label: 'Fecha de última actividad', value: company.lastActivityAt ? formatDateTime(company.lastActivityAt) : '—' },
        ]} />}
      right={<>
        <RecordAssociations sourceType="company" sourceId={company.id} targets={['contact', 'deal']} />
        <RecordTasks objectType="company" objectId={company.id} onAdd={() => setTaskOpen(true)} />
        <RecordInvoices objectType="company" objectId={company.id} />
        <RecordAttachments objectType="company" objectId={company.id} />
      </>}
    />
    {noteOpen && <NoteComposer kind={noteOpen} target={{ objectType: 'company', id: company.id }} onClose={() => setNoteOpen(false)} />}
    {editing && <EditCompanyDrawer company={company} open onClose={() => setEditing(false)} />}
    {taskOpen && <TaskFormDrawer open links={[{ type: 'company', id: company.id }]} onClose={() => setTaskOpen(false)} />}
  </>
}

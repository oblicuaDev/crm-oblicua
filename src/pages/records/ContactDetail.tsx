import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import CustomFields from '../../components/CustomFields'
import NoteComposer from '../../components/NoteComposer'
import RecordAssociations from '../../components/record/RecordAssociations'
import RecordAttachments from '../../components/record/RecordAttachments'
import RecordOwnerSelect from '../../components/RecordOwnerSelect'
import RecordTasks from '../../components/tasks/RecordTasks'
import RecordInvoices from '../../components/invoices/RecordInvoices'
import TaskFormDrawer from '../../components/tasks/TaskFormDrawer'
import { AboutCard, FieldGroupCards, ActivityTimeline, RecordActions, RecordGrid } from '../../components/record/RecordParts'
import { Avatar, Card, formatDate, formatDateTime, RecordSkeleton } from '../../components/ui'
import { useRecord } from '../../hooks/useRecordData'

export default function ContactDetail() {
  const { id = '' } = useParams()
  const { record: contact, loading: contactLoading } = useRecord('contact', id)
  const [noteOpen, setNoteOpen] = useState<false | 'note' | 'call' | 'meeting' | 'whatsapp'>(false)
  const [taskOpen, setTaskOpen] = useState(false)
  if (!contact && contactLoading) return <RecordSkeleton label="Cargando contacto…" />
  if (!contact) return <div className="p-6 text-sm text-navy-500">{'Contacto no encontrado.'} <Link to="/contacts" className="text-link-500">Volver a contactos</Link></div>



  return <>
    <RecordGrid
      back={<Link to="/contacts" className="inline-block text-sm text-link-500 hover:text-link-600 mb-4">← Contactos</Link>}
      left={<>
        <Card className="p-5">
          <div className="flex items-center gap-3 mb-3"><Avatar initials={`${contact.firstName[0] ?? ''}${contact.lastName[0] ?? ''}`} size="lg" /><div className="min-w-0">
            <h1 className="text-lg font-semibold text-navy-700 leading-tight">{contact.firstName} {contact.lastName}</h1>
            <a href={`mailto:${contact.email}`} className="block text-sm text-link-500 break-all mt-0.5">{contact.email}</a>
          </div></div>
          <RecordActions onNote={() => setNoteOpen('note')} onCall={() => setNoteOpen('call')} onMeeting={() => setNoteOpen('meeting')} onWhatsapp={() => setNoteOpen('whatsapp')} onTask={() => setTaskOpen(true)} />
        </Card>
        <AboutCard>
          <div><p className="text-xs text-navy-500">Número telefónico</p><a href={`tel:${contact.phone}`} className="text-sm text-navy-700">{contact.phone}</a></div>
          <div><p className="text-xs text-navy-500 mb-0.5">Propietario del contacto</p><RecordOwnerSelect objectType="contact" recordId={contact.id} className="w-full" inline /></div>
          <div><p className="text-xs text-navy-500">Fecha de creación</p><p className="text-sm text-navy-700">{formatDate(contact.createdAt)}</p></div>
          <div><p className="text-xs text-navy-500">Fecha de última actividad</p><p className="text-sm text-navy-700">{contact.lastActivityAt ? formatDateTime(contact.lastActivityAt) : '—'}</p></div>
          <CustomFields objectType="contact" objectId={contact.id} groupId={null} hideEmpty />
        </AboutCard>
        <FieldGroupCards objectType="contact" objectId={contact.id} />
      </>}
      center={<ActivityTimeline objectType="contact" objectId={contact.id} description="Notas y actividades relacionadas con este contacto." />}
      right={<>
        <RecordAssociations sourceType="contact" sourceId={contact.id} targets={['deal', 'contact', 'company']} />
        <RecordTasks objectType="contact" objectId={contact.id} onAdd={() => setTaskOpen(true)} />
        <RecordInvoices objectType="contact" objectId={contact.id} />
        <RecordAttachments objectType="contact" objectId={contact.id} />
      </>}
    />
    {noteOpen && <NoteComposer kind={noteOpen} target={{ objectType: 'contact', id: contact.id }} onClose={() => setNoteOpen(false)} />}
    {taskOpen && <TaskFormDrawer open links={[{ type: 'contact', id: contact.id }]} onClose={() => setTaskOpen(false)} />}
  </>
}

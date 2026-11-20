import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import CustomFields from '../../components/CustomFields'
import NoteComposer from '../../components/NoteComposer'
import RecordAssociations from '../../components/record/RecordAssociations'
import RecordAttachments from '../../components/record/RecordAttachments'
import RecordTabs from '../../components/record/RecordTabs'
import RecordOwnerSelect from '../../components/RecordOwnerSelect'
import RecordTasks from '../../components/tasks/RecordTasks'
import RecordInvoices from '../../components/invoices/RecordInvoices'
import TaskFormDrawer from '../../components/tasks/TaskFormDrawer'
import { AboutCard, FieldGroupCards, RecordActions, RecordGrid } from '../../components/record/RecordParts'
import { Card, ConfirmDialog, RecordSkeleton } from '../../components/ui'
import ContactPhoto from '../../components/ContactPhoto'
import { EditContactDrawer, EditDetailsButton } from '../../components/record/EditRecordDetails'
import { PencilIcon, TrashIcon } from '../../components/icons'
import { formatDate, formatDateTime } from '../../lib/format'
import { contactErrorMessage } from '../../lib/contactRepository'
import { useRecord } from '../../hooks/useRecordData'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'

export default function ContactDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { userById, removeContact } = useCrm()
  const toast = useToast()
  const { record: contact, loading: contactLoading } = useRecord('contact', id)
  const [noteOpen, setNoteOpen] = useState<false | 'note' | 'call' | 'meeting' | 'whatsapp'>(false)
  const [taskOpen, setTaskOpen] = useState(false)
  const [editing, setEditing] = useState<false | 'firstName' | 'phone'>(false)
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  if (!contact && contactLoading) return <RecordSkeleton label="Cargando contacto…" />
  if (!contact) return <div className="p-6 text-sm text-navy-500">{'Contacto no encontrado.'} <Link to="/contacts" className="text-link-500">Volver a contactos</Link></div>

  async function remove() {
    setDeleting(true)
    try {
      await removeContact(contact.id)
      toast.success('Contacto eliminado', { description: `${contact.firstName} ${contact.lastName}` })
      navigate('/contacts')
    } catch (cause) {
      toast.error('No se pudo eliminar el contacto', { description: contactErrorMessage(cause) })
      setConfirming(false)
    } finally { setDeleting(false) }
  }

  return <>
    <RecordGrid
      back={<Link to="/contacts" className="inline-block text-sm text-link-500 hover:text-link-600 mb-4">← Contactos</Link>}
      left={<>
        <Card className="p-5">
          <div className="flex items-center gap-3 mb-3"><ContactPhoto contact={contact} /><div className="min-w-0">
            <h1 className="text-lg font-semibold text-navy-700 leading-tight">{contact.firstName} {contact.lastName}</h1>
            <a href={`mailto:${contact.email}`} className="block text-sm text-link-500 break-all mt-0.5">{contact.email}</a>
          </div>
            <div className="ml-auto flex items-center gap-1">
              <button type="button" onClick={() => setConfirming(true)} aria-label="Eliminar contacto" title="Eliminar contacto"
                className="shrink-0 self-start w-8 h-8 inline-flex items-center justify-center rounded-full text-navy-500 hover:bg-canvas hover:text-danger-500">
                <TrashIcon className="w-4 h-4" />
              </button>
              <EditDetailsButton label="Editar contacto" onClick={() => setEditing('firstName')} />
            </div></div>
          <RecordActions onNote={() => setNoteOpen('note')} onCall={() => setNoteOpen('call')} onMeeting={() => setNoteOpen('meeting')} onWhatsapp={() => setNoteOpen('whatsapp')} onTask={() => setTaskOpen(true)} />
        </Card>
        <AboutCard>
          <div><p className="text-xs text-navy-500">Teléfono principal</p>{/* Sin enlace tel:: en Windows lo abre WhatsApp. Clic = editar el número. */}
            <button type="button" onClick={() => setEditing('phone')} title="Editar teléfono principal"
              className="group inline-flex items-center gap-1.5 text-sm text-navy-700 hover:text-link-500 text-left">
              {contact.phone || '—'}<PencilIcon className="w-3.5 h-3.5 text-navy-300 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
            </button></div>
          <div><p className="text-xs text-navy-500 mb-0.5">Propietario del contacto</p><RecordOwnerSelect objectType="contact" recordId={contact.id} className="w-full" inline /></div>
          <div><p className="text-xs text-navy-500">Fecha de creación</p><p className="text-sm text-navy-700">{formatDate(contact.createdAt)}</p></div>
          <div><p className="text-xs text-navy-500">Fecha de última actividad</p><p className="text-sm text-navy-700">{contact.lastActivityAt ? formatDateTime(contact.lastActivityAt) : '—'}</p></div>
          <CustomFields objectType="contact" objectId={contact.id} groupId={null} hideEmpty />
        </AboutCard>
        <FieldGroupCards objectType="contact" objectId={contact.id} />
      </>}
      center={<RecordTabs objectType="contact" objectId={contact.id} showActivity={Boolean(noteOpen) || taskOpen}
        description="Notas, llamadas, reuniones y tareas de este contacto y de sus negocios."
        info={[
          { label: 'Nombre', value: `${contact.firstName} ${contact.lastName}` },
          { label: 'Correo electrónico', value: contact.email || '—' },
          { label: 'Teléfono principal', value: contact.phone || '—' },
          { label: 'Propietario del contacto', value: userById(contact.ownerId)?.name ?? '—' },
          { label: 'Fecha de creación', value: formatDate(contact.createdAt) },
          { label: 'Fecha de última actividad', value: contact.lastActivityAt ? formatDateTime(contact.lastActivityAt) : '—' },
        ]} />}
      right={<>
        <RecordAssociations sourceType="contact" sourceId={contact.id} targets={['deal', 'contact', 'company']} />
        <RecordTasks objectType="contact" objectId={contact.id} onAdd={() => setTaskOpen(true)} />
        <RecordInvoices objectType="contact" objectId={contact.id} />
        <RecordAttachments objectType="contact" objectId={contact.id} />
      </>}
    />
    {noteOpen && <NoteComposer kind={noteOpen} target={{ objectType: 'contact', id: contact.id }} onClose={() => setNoteOpen(false)} />}
    {editing && <EditContactDrawer contact={contact} open focus={editing} onClose={() => setEditing(false)} />}
    {taskOpen && <TaskFormDrawer open links={[{ type: 'contact', id: contact.id }]} onClose={() => setTaskOpen(false)} />}
    <ConfirmDialog open={confirming} busy={deleting} title="Eliminar contacto"
      message={<>¿Seguro que quieres eliminar a <strong>{contact.firstName} {contact.lastName}</strong>? Dejará de verse en la lista, en sus asociaciones y en su cronología.</>}
      onConfirm={() => { void remove() }} onCancel={() => setConfirming(false)} />
  </>
}

import { useState } from 'react'
import NoteComposer from './NoteComposer'
import TaskFormDrawer from './tasks/TaskFormDrawer'
import { RecordActions } from './record/RecordParts'
import { Link } from 'react-router-dom'
import CustomFields from './CustomFields'
import RecordOwnerSelect from './RecordOwnerSelect'
import { Avatar, Drawer, Field } from './ui'
import { formatDate, formatDateTime } from '../lib/format'
import { useRecord } from '../hooks/useRecordData'

export default function ContactPreviewDrawer({ contactId, onClose }: { contactId: string | null; onClose: () => void }) {
  // Recuerda el último contacto para que el panel no se vacíe durante la animación de cierre.
  const [lastId, setLastId] = useState(contactId)
  if (contactId && contactId !== lastId) setLastId(contactId)
  const contact = useRecord('contact', (contactId ?? lastId) ?? undefined).record

  const [noteOpen, setNoteOpen] = useState<false | 'note' | 'call' | 'meeting' | 'whatsapp'>(false)
  const [taskOpen, setTaskOpen] = useState(false)

  return (<>
    <Drawer
      open={Boolean(contactId && contact)}
      title="Vista previa"
      onClose={onClose}
    >
      {contact && <div className="space-y-5">
        <div className="flex items-center gap-3">
          <Avatar initials={`${contact.firstName[0] ?? ''}${contact.lastName[0] ?? ''}`} size="lg" />
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 min-w-0">
              <Link to={`/contacts/${contact.id}`} className="font-semibold text-navy-700 hover:text-link-600 truncate">{contact.firstName} {contact.lastName}</Link>
              <Link to={`/contacts/${contact.id}`} className="shrink-0 text-xs font-medium text-link-600 hover:underline">Ver contacto completo →</Link>
            </div>
            <a href={`mailto:${contact.email}`} className="block text-sm text-link-500 truncate">{contact.email}</a>
          </div>
        </div>
        <RecordActions onNote={() => setNoteOpen('note')} onCall={() => setNoteOpen('call')} onMeeting={() => setNoteOpen('meeting')} onWhatsapp={() => setNoteOpen('whatsapp')} onTask={() => setTaskOpen(true)} />
        <div className="border-t border-border-light pt-4 space-y-3">
          <p className="text-sm font-semibold text-navy-700">Acerca de este contacto</p>
          <Field label="Correo electrónico" value={contact.email} />
          <Field label="Teléfono principal" value={contact.phone} />
          <Field label="Propietario del contacto" value={<RecordOwnerSelect objectType="contact" recordId={contact.id} className="w-full" inline />} />
          <Field label="Creado" value={formatDate(contact.createdAt)} />
          <Field label="Fecha de última actividad" value={contact.lastActivityAt ? formatDateTime(contact.lastActivityAt) : '—'} />
          <CustomFields objectType="contact" objectId={contact.id} hideEmpty />
        </div>
      </div>}
    </Drawer>
    {/* Fuera del panel: su transformación rompería la posición fija de la ventana. */}
    {noteOpen && contact && <NoteComposer kind={noteOpen} target={{ objectType: 'contact', id: contact.id }} onClose={() => setNoteOpen(false)} />}
    {taskOpen && contact && <TaskFormDrawer open links={[{ type: 'contact', id: contact.id }]} onClose={() => setTaskOpen(false)} />}
  </>)
}

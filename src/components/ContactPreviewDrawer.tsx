import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import CustomFields from './CustomFields'
import ContactOwnerSelect from './ContactOwnerSelect'
import { Avatar, Drawer, Field, formatDate } from './ui'

export default function ContactPreviewDrawer({ contactId, onClose }: { contactId: string | null; onClose: () => void }) {
  const { contacts } = useCrm()
  // Recuerda el último contacto para que el panel no se vacíe durante la animación de cierre.
  const [lastId, setLastId] = useState(contactId)
  if (contactId && contactId !== lastId) setLastId(contactId)
  const contact = contacts.find((item) => item.id === (contactId ?? lastId))

  return (
    <Drawer
      open={Boolean(contactId && contact)}
      title="Vista previa"
      onClose={onClose}
      footer={contact && <Link to={`/contacts/${contact.id}`} className="block text-center rounded-full bg-green-500 hover:bg-green-600 text-white text-sm font-medium px-4 py-2">Ver contacto completo</Link>}
    >
      {contact && <div className="space-y-5">
        <div className="flex items-center gap-3">
          <Avatar initials={`${contact.firstName[0] ?? ''}${contact.lastName[0] ?? ''}`} size="lg" />
          <div className="min-w-0">
            <Link to={`/contacts/${contact.id}`} className="block font-semibold text-navy-700 hover:text-teal-600 truncate">{contact.firstName} {contact.lastName}</Link>
            <a href={`mailto:${contact.email}`} className="block text-sm text-teal-500 truncate">{contact.email}</a>
          </div>
        </div>
        <div className="border-t border-border-light pt-4 space-y-3">
          <p className="text-sm font-semibold text-navy-700">Acerca de este contacto</p>
          <Field label="Correo electrónico" value={contact.email} />
          <Field label="Número telefónico" value={contact.phone} />
          <Field label="Propietario del contacto" value={<ContactOwnerSelect contactId={contact.id} className="w-full mt-0.5" />} />
          <Field label="Creado" value={formatDate(contact.createdAt)} />
        </div>
        <div className="border-t border-border-light pt-4">
          <p className="text-sm font-semibold text-navy-700 mb-3">Campos personalizados</p>
          <CustomFields objectType="contact" objectId={contact.id} />
        </div>
      </div>}
    </Drawer>
  )
}

import { useCrm } from '../context/CrmContext'
import NewContactDrawer from '../components/NewContactDrawer'
import ImportRecordsModal from '../components/ImportRecordsModal'
import ContactPreviewDrawer from '../components/ContactPreviewDrawer'
import RecordOwnerSelect from '../components/RecordOwnerSelect'
import RecordListPage, { NameCell, type ListColumn } from '../components/list/RecordListPage'
import { CONTACT_IMPORT } from '../lib/recordExcel'
import { Avatar } from '../components/ui'
import { formatDateTime } from '../lib/format'
import type { Contact } from '../types'

export default function Contacts() {
  const { importContacts } = useCrm()
  const columns: ListColumn<Contact>[] = [
    {
      key: 'name', label: 'Nombre', sortable: true,
      render: (c, { openPreview }) => <NameCell to={`/contacts/${c.id}`} label={`${c.firstName} ${c.lastName}`} onPreview={openPreview}
        avatar={<Avatar initials={`${c.firstName[0] ?? ''}${c.lastName[0] ?? ''}`} size="md" />} />,
    },
    { key: 'email', label: 'Correo electrónico', sortable: true, render: (c) => c.email },
    { key: 'phone', label: 'Teléfono principal', sortable: true, render: (c) => c.phone },
    {
      key: 'owner', label: 'Propietario', className: 'py-2 px-4',
      sortable: true,
      render: (c) => <RecordOwnerSelect objectType="contact" recordId={c.id} />,
    },
    {
      key: 'lastActivityAt', label: 'Fecha de última actividad', className: 'py-3 px-4 text-navy-500',
      sortable: true,
      render: (c) => (c.lastActivityAt ? formatDateTime(c.lastActivityAt) : '—'),
    },
    { key: 'createdAt', label: 'Fecha de creación', className: 'py-3 px-4 text-navy-500', render: (c) => formatDateTime(c.createdAt) },
  ]

  return <RecordListPage
    objectType="contact" title="Contactos" subtitle="Personas vinculadas a tu empresa." plural="contactos" allLabel="Todos los contactos" mineLabel="Mis contactos"
    addLabel="Agregar contactos" ownerLabel="Propietario del contacto"
    searchPlaceholder="Buscar en todos los campos"
    columns={columns}
    emptyMessage="Aún no hay contactos. Agrega el primero para comenzar."
    renderCreate={(open, onClose) => <NewContactDrawer open={open} onClose={onClose} />}
    renderImport={(open, onClose) => <ImportRecordsModal open={open} onClose={onClose} objectType="contact" config={CONTACT_IMPORT}
      onImport={(rows, onProgress) => importContacts(rows.map(({ base, values }) => ({
        email: base.email, firstName: base.firstName, lastName: base.lastName, phone: base.phone, values,
      })), onProgress)} />}
    renderPreview={(id, onClose) => <ContactPreviewDrawer contactId={id} onClose={onClose} />}
  />
}

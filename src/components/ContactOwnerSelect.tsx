import { useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import UserPicker from './UserPicker'

/** Propietario del contacto: relación directa con un usuario del CRM. */
export default function ContactOwnerSelect({ contactId, className = '' }: { contactId: string; className?: string }) {
  const { contacts, users, setContactOwner } = useCrm()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const contact = contacts.find((item) => item.id === contactId)
  if (!contact) return null

  async function change(ownerId: string) {
    setBusy(true)
    try {
      await setContactOwner(contactId, ownerId)
      toast.success('Propietario actualizado', { description: users.find((user) => user.id === ownerId)?.name })
    } catch {
      toast.error('No se pudo cambiar el propietario', { description: 'Revisa la conexión e inténtalo de nuevo.' })
    } finally { setBusy(false) }
  }

  return <UserPicker users={users} value={contact.ownerId} disabled={busy} onChange={(id) => { void change(id) }} className={className} />
}

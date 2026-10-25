import { useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import UserPicker from './UserPicker'

/** Propietario de un contacto o una empresa: relación directa con un usuario del CRM. */
export default function RecordOwnerSelect({ objectType, recordId, className = '', inline = false }: {
  objectType: 'contact' | 'company'
  recordId: string
  className?: string
  inline?: boolean
}) {
  const { contacts, companies, users, setRecordOwner } = useCrm()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const record = objectType === 'contact'
    ? contacts.find((item) => item.id === recordId)
    : companies.find((item) => item.id === recordId)
  if (!record) return null

  async function change(ownerId: string) {
    setBusy(true)
    try {
      await setRecordOwner(objectType, recordId, ownerId)
      toast.success('Propietario actualizado', { description: users.find((user) => user.id === ownerId)?.name })
    } catch {
      toast.error('No se pudo cambiar el propietario', { description: 'Revisa la conexión e inténtalo de nuevo.' })
    } finally { setBusy(false) }
  }

  return <UserPicker users={users} value={record.ownerId} disabled={busy} onChange={(id) => { void change(id) }} className={className} inline={inline} />
}

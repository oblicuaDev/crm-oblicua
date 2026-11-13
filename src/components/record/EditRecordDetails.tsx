import { useState } from 'react'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { companyErrorMessage } from '../../lib/companyRepository'
import { contactErrorMessage } from '../../lib/contactRepository'
import type { Company, Contact } from '../../types'
import { Button, Drawer, Input } from '../ui'
import { PencilIcon } from '../icons'

/** Lápiz junto al nombre en la ficha. */
export function EditDetailsButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} aria-label={label} title={label}
    className="ml-auto shrink-0 self-start w-8 h-8 inline-flex items-center justify-center rounded-full text-navy-500 hover:bg-canvas hover:text-navy-700">
    <PencilIcon className="w-4 h-4" />
  </button>
}

/** Nombre, apellido, correo y teléfono del contacto. `focus` elige el campo que recibe el foco al abrir. */
export function EditContactDrawer({ contact, open, onClose, focus = 'firstName' }: { contact: Contact; open: boolean; onClose: () => void; focus?: 'firstName' | 'phone' }) {
  const { updateContactFields } = useCrm()
  const toast = useToast()
  const [form, setForm] = useState({ firstName: contact.firstName, lastName: contact.lastName, email: contact.email, phone: contact.phone })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm((prev) => ({ ...prev, [key]: event.target.value }))

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await updateContactFields(contact.id, form)
      toast.success('Contacto actualizado', { description: `${form.firstName.trim()} ${form.lastName.trim()}` })
      onClose()
    } catch (cause) {
      setError(contactErrorMessage(cause))
    } finally { setBusy(false) }
  }

  return <Drawer open={open} title="Editar contacto" onClose={onClose} footer={<div className="flex justify-end gap-2">
    <Button type="button" onClick={onClose}>Cancelar</Button>
    <Button type="submit" form="edit-contact-form" variant="primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Button>
  </div>}>
    <form id="edit-contact-form" onSubmit={submit} className="space-y-4">
      <label className="block text-xs font-medium text-navy-500">Nombre
        <Input className="mt-1" required autoFocus={focus === 'firstName'} maxLength={80} value={form.firstName} disabled={busy} onChange={set('firstName')} /></label>
      <label className="block text-xs font-medium text-navy-500">Apellido
        <Input className="mt-1" required maxLength={80} value={form.lastName} disabled={busy} onChange={set('lastName')} /></label>
      <label className="block text-xs font-medium text-navy-500">Correo electrónico
        <Input className="mt-1" type="email" required maxLength={254} value={form.email} disabled={busy} onChange={set('email')} /></label>
      <label className="block text-xs font-medium text-navy-500">Teléfono principal
        <Input className="mt-1" type="tel" required autoFocus={focus === 'phone'} minLength={3} maxLength={40} value={form.phone} disabled={busy} onChange={set('phone')} /></label>
      <p className="text-xs text-navy-500">El propietario y los campos personalizados se editan directamente en la ficha.</p>
      {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
    </form>
  </Drawer>
}

/** Nombre y dominio web de la empresa. */
export function EditCompanyDrawer({ company, open, onClose }: { company: Company; open: boolean; onClose: () => void }) {
  const { updateCompanyFields } = useCrm()
  const toast = useToast()
  const [name, setName] = useState(company.name)
  const [domain, setDomain] = useState(company.domain)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await updateCompanyFields(company.id, { name, domain })
      toast.success('Empresa actualizada', { description: name.trim() })
      onClose()
    } catch (cause) {
      setError(companyErrorMessage(cause))
    } finally { setBusy(false) }
  }

  return <Drawer open={open} title="Editar empresa" onClose={onClose} footer={<div className="flex justify-end gap-2">
    <Button type="button" onClick={onClose}>Cancelar</Button>
    <Button type="submit" form="edit-company-form" variant="primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Button>
  </div>}>
    <form id="edit-company-form" onSubmit={submit} className="space-y-4">
      <label className="block text-xs font-medium text-navy-500">Nombre de la empresa
        <Input className="mt-1" required autoFocus maxLength={160} value={name} disabled={busy} onChange={(e) => setName(e.target.value)} /></label>
      <label className="block text-xs font-medium text-navy-500">Dominio web
        <Input className="mt-1" required maxLength={253} value={domain} disabled={busy} placeholder="empresa.com" onChange={(e) => setDomain(e.target.value)} /></label>
      <p className="text-xs text-navy-500">Los contactos nuevos con correo de este dominio se asocian solos a la empresa.</p>
      {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
    </form>
  </Drawer>
}

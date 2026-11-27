import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { Button, Drawer, Input } from './ui'
import CustomFieldsForm from './CustomFieldsForm'
import { missingRequired } from '../lib/customFields'
import { companyDomainFromEmail, companyNameFromDomain } from '../lib/domain'
import { findCompanyByDomain } from '../lib/recordQueries'
import { findContactDuplicates, type DuplicateContactField } from '../lib/contactRepository'
import { CONTACT_DOCUMENT_KEYS } from '../lib/invoiceSettings'

/** «El correo electrónico y el teléfono ya pertenecen a un contacto existente.» */
function duplicateMessage(fields: DuplicateContactField[], documentLabel = 'Documento de identidad') {
  const names = { document: `el campo «${documentLabel}»`, email: 'el correo electrónico', phone: 'el teléfono' }
  const list = fields.map((field) => names[field])
  const joined = list.length > 1 ? `${list.slice(0, -1).join(', ')} y ${list[list.length - 1]}` : list[0]
  return `${joined[0].toUpperCase()}${joined.slice(1)} ${list.length > 1 ? 'ya pertenecen' : 'ya pertenece'} a un contacto existente. Verifica la información.`
}

export default function NewContactDrawer({
  open,
  onClose,
  embedded = false,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  /** Muestra solo el formulario (p. ej. dentro del panel de asociación). */
  embedded?: boolean
  /** Recibe el id del registro creado (p. ej. para asociarlo). */
  onCreated?: (id: string) => void | Promise<void>
}) {
  const navigate = useNavigate()
  const toast = useToast()
  const { addContact, fieldsFor, setCustomValue } = useCrm()
  const fields = fieldsFor('contact')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [values, setValues] = useState<Record<string, string>>({})
  const [createdId, setCreatedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function setValue(key: string, value: string) {
    setValues((previous) => ({ ...previous, [key]: value }))
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    setError('')
    const missing = missingRequired(fields, values)
    if (missing) { setError(`Completa el campo «${missing.label}».`); return }
    setBusy(true)
    let id = createdId
    // Cédula, correo y teléfono no pueden pertenecer ya a otro contacto.
    if (!id) {
      const documentField = fields.find((field) => (CONTACT_DOCUMENT_KEYS as readonly string[]).includes(field.key))
      const duplicated = await findContactDuplicates({ email, phone, document: documentField ? values[documentField.key] ?? '' : '' }).catch(() => null)
      if (!duplicated) { setError('No se pudo verificar si el contacto ya existe. Revisa la conexión e inténtalo de nuevo.'); setBusy(false); return }
      if (duplicated.length) { setError(duplicateMessage(duplicated, documentField?.label)); setBusy(false); return }
    }
    // Empresa existente del dominio del correo, consultada antes de que la base cree una nueva.
    const domain = companyDomainFromEmail(email)
    const existing = domain && !id ? await findCompanyByDomain(domain).catch(() => undefined) : undefined
    try {
      if (!id) {
        id = await addContact({ firstName, lastName, email, phone })
        setCreatedId(id)
      }
      for (const field of fields) {
        const value = values[field.key]
        if (value !== undefined && value !== '') await setCustomValue('contact', id, field.key, value)
      }
      setFirstName('')
      setLastName('')
      setEmail('')
      setPhone('')
      setValues({})
      setCreatedId(null)
      await onCreated?.(id)
      onClose()
      // La base asocia (y si hace falta crea) la empresa del dominio del correo.
      const companyNote = domain ? (existing ? ` · Asociado a ${existing.name}` : ` · Empresa ${companyNameFromDomain(domain)} creada y asociada`) : ''
      toast.success('Contacto creado', {
        description: `${firstName.trim()} ${lastName.trim()}${companyNote}`,
        action: { label: 'Ver registro completo', to: `/contacts/${id}` },
      })
    } catch {
      setError(id
        ? 'El contacto se creó, pero no se guardaron todos los campos. Puedes reintentar o abrir su ficha.'
        : 'No se pudo crear el contacto. Revisa los datos y la conexión.')
    } finally { setBusy(false) }
  }

  const footer = <div className="flex justify-end gap-2">
        {createdId && <Button type="button" onClick={() => navigate(`/contacts/${createdId}`)}>Abrir ficha</Button>}
        <Button type="button" onClick={onClose}>Cancelar</Button>
        <Button type="submit" form="new-contact-form" variant="primary" disabled={busy}>{busy ? 'Guardando…' : createdId ? 'Reintentar guardado' : 'Crear contacto'}</Button>
      </div>
  const body = (<>
      <form id="new-contact-form" onSubmit={submit} className="space-y-4">
        <label className="block text-xs font-medium text-navy-500">Correo electrónico
          <Input className="mt-1" type="email" required autoFocus maxLength={254} value={email} disabled={Boolean(createdId) || busy} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="block text-xs font-medium text-navy-500">Nombre
          <Input className="mt-1" required maxLength={80} value={firstName} disabled={Boolean(createdId) || busy} onChange={(e) => setFirstName(e.target.value)} />
        </label>
        <label className="block text-xs font-medium text-navy-500">Apellido
          <Input className="mt-1" required maxLength={80} value={lastName} disabled={Boolean(createdId) || busy} onChange={(e) => setLastName(e.target.value)} />
        </label>
        <label className="block text-xs font-medium text-navy-500">Teléfono principal
          <Input className="mt-1" type="tel" required minLength={3} maxLength={40} value={phone} disabled={Boolean(createdId) || busy} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <CustomFieldsForm fields={fields} values={values} onChange={setValue} />
        {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
      </form>
  </>)
  if (embedded) return <div className="space-y-4">{body}<div className="border-t border-border-light pt-3">{footer}</div></div>
  return (
    <Drawer
      open={open}
      title="Crear contacto"
      onClose={onClose}
      footer={footer}
    >
      {body}
    </Drawer>
  )
}

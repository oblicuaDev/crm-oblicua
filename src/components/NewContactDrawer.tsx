import { useState } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { Button, Drawer, Input } from './ui'
import CustomFieldsForm from './CustomFieldsForm'
import { missingRequired } from '../lib/customFields'
import { reportFieldError, validationHandlers } from '../lib/formValidation'
import { companyDomainFromEmail, companyNameFromDomain } from '../lib/domain'
import { findCompanyByDomain } from '../lib/recordQueries'
import { findContactDuplicates, type DuplicateContactField } from '../lib/contactRepository'
import { CONTACT_DOCUMENT_KEYS } from '../lib/invoiceSettings'

/** Mensaje junto a cada dato que ya pertenece a otro contacto. */
const DUPLICATE_MESSAGES: Record<DuplicateContactField, string> = {
  document: 'Este documento ya pertenece a un contacto existente. Verifica la información.',
  email: 'Este correo ya pertenece a un contacto existente. Verifica la información.',
  phone: 'Este teléfono ya pertenece a un contacto existente. Verifica la información.',
}

/**
 * Formato de cada dato, revisado por el navegador como el del correo. Los patrones
 * usan la sintaxis de `pattern` (bandera v): «-», «(» y «)» van escapados.
 */
const NAME_RULES = { pattern: String.raw`[\p{L}\p{M}' .\-]+`, 'data-message': 'Usa solo letras, espacios, guiones o apóstrofos.' }
const EMAIL_RULES = { pattern: String.raw`[^@\s]+@[^@\s]+\.[^@\s]+`, 'data-message': 'Escribe un correo válido, por ejemplo nombre@dominio.com.' }
const PHONE_RULES = { pattern: String.raw`\+?[\s\(\)\-]*([0-9][\s\(\)\-]*){7,15}`, 'data-message': 'Escribe un teléfono válido: de 7 a 15 números, con o sin indicativo (+57).' }
const DOCUMENT_RULES = { pattern: String.raw`[\s.\-]*([A-Za-z0-9][\s.\-]*){5,20}`, 'data-message': 'Escribe un documento válido: de 5 a 20 números o letras (pasaporte).' }
const ADDRESS_RULES = { minLength: 5, maxLength: 200 }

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

  const documentField = fields.find((field) => (CONTACT_DOCUMENT_KEYS as readonly string[]).includes(field.key))

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    setError('')
    const missing = missingRequired(fields, values)
    if (missing) { setError(`Completa el campo «${missing.label}».`); return }
    setBusy(true)
    let id = createdId
    // Cédula, correo y teléfono no pueden pertenecer ya a otro contacto.
    if (!id) {
      const duplicated = await findContactDuplicates({ email, phone, document: documentField ? values[documentField.key] ?? '' : '' }).catch(() => null)
      if (!duplicated) { setError('No se pudo verificar si el contacto ya existe. Revisa la conexión e inténtalo de nuevo.'); setBusy(false); return }
      if (duplicated.length) {
        // Igual que los demás errores: el globo del navegador sobre cada dato repetido.
        for (const field of duplicated) reportFieldError(form, field === 'document' ? documentField?.key ?? '' : field, DUPLICATE_MESSAGES[field])
        // Los campos deshabilitados no muestran el aviso: se reactivan antes.
        flushSync(() => setBusy(false))
        form.reportValidity()
        return
      }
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
      <form id="new-contact-form" onSubmit={submit} {...validationHandlers} className="space-y-4">
        <label className="block text-xs font-medium text-navy-500">Correo electrónico *
          <Input className="mt-1" type="email" name="email" required autoFocus maxLength={254} {...EMAIL_RULES} value={email} disabled={Boolean(createdId) || busy} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="block text-xs font-medium text-navy-500">Nombre *
          <Input className="mt-1" required maxLength={80} {...NAME_RULES} value={firstName} disabled={Boolean(createdId) || busy} onChange={(e) => setFirstName(e.target.value)} />
        </label>
        <label className="block text-xs font-medium text-navy-500">Apellido *
          <Input className="mt-1" required maxLength={80} {...NAME_RULES} value={lastName} disabled={Boolean(createdId) || busy} onChange={(e) => setLastName(e.target.value)} />
        </label>
        <label className="block text-xs font-medium text-navy-500">Teléfono principal *
          <Input className="mt-1" type="tel" name="phone" required maxLength={40} {...PHONE_RULES} value={phone} disabled={Boolean(createdId) || busy} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <CustomFieldsForm fields={fields} values={values} onChange={setValue}
          rules={{ ...(documentField && { [documentField.key]: DOCUMENT_RULES }), direccion: ADDRESS_RULES }} />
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

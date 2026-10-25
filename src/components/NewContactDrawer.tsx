import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { Button, Drawer, Input, Select, Textarea } from './ui'

export default function NewContactDrawer({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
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
    const missing = fields.find((field) => field.required &&
      (!values[field.key] || (field.type === 'checkbox' && values[field.key] !== 'true')))
    if (missing) { setError(`Completa el campo «${missing.label}».`); return }
    setBusy(true)
    let id = createdId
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
      onClose()
      toast.success('Contacto creado', {
        description: `${firstName.trim()} ${lastName.trim()}`,
        action: { label: 'Ver registro completo', to: `/contacts/${id}` },
      })
    } catch {
      setError(id
        ? 'El contacto se creó, pero no se guardaron todos los campos. Puedes reintentar o abrir su ficha.'
        : 'No se pudo crear el contacto. Revisa los datos y la conexión.')
    } finally { setBusy(false) }
  }

  return (
    <Drawer
      open={open}
      title="Crear contacto"
      onClose={onClose}
      footer={<div className="flex justify-end gap-2">
        {createdId && <Button type="button" onClick={() => navigate(`/contacts/${createdId}`)}>Abrir ficha</Button>}
        <Button type="button" onClick={onClose}>Cancelar</Button>
        <Button type="submit" form="new-contact-form" variant="primary" disabled={busy}>{busy ? 'Guardando…' : createdId ? 'Reintentar guardado' : 'Crear contacto'}</Button>
      </div>}
    >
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
        <label className="block text-xs font-medium text-navy-500">Número telefónico
          <Input className="mt-1" type="tel" required minLength={3} maxLength={40} value={phone} disabled={Boolean(createdId) || busy} onChange={(e) => setPhone(e.target.value)} />
        </label>
        {fields.length > 0 && <div className="border-t border-border-light pt-4 space-y-3">
          <p className="text-sm font-semibold text-navy-700">Campos personalizados</p>
          {fields.map((field) => <label key={field.id} className="block text-xs font-medium text-navy-500">
            {field.label}{field.required && ' *'}
            {field.type === 'select' ? <Select value={values[field.key] ?? ''} onChange={(value) => setValue(field.key, value)} className="mt-1 w-full"
              options={[{ value: '', label: 'Selecciona…' }, ...(field.options ?? []).map((option) => ({ value: option, label: option }))]} />
              : field.type === 'checkbox' ? <span className="mt-1 flex items-center gap-2 text-sm text-navy-700"><input type="checkbox" checked={values[field.key] === 'true'} onChange={(e) => setValue(field.key, String(e.target.checked))} /> Sí</span>
                : field.type === 'textarea' ? <Textarea className="mt-1" rows={2} value={values[field.key] ?? ''} onChange={(e) => setValue(field.key, e.target.value)} />
                  : <Input className="mt-1" type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'} value={values[field.key] ?? ''} onChange={(e) => setValue(field.key, e.target.value)} />}
          </label>)}
        </div>}
        {error && <p role="alert" className="text-sm text-orange-600">{error}</p>}
      </form>
    </Drawer>
  )
}

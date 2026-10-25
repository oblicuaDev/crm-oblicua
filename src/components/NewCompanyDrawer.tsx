import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { companyErrorMessage } from '../lib/companyRepository'
import { domainError, normalizeDomain } from '../lib/domain'
import { Button, Drawer, Input } from './ui'
import CustomFieldsForm from './CustomFieldsForm'
import { missingRequired } from '../lib/customFields'
import { useCompanyByDomain } from '../hooks/useRecordData'

export default function NewCompanyDrawer({ open, onClose, embedded = false, onCreated }: {
  open: boolean
  onClose: () => void
  embedded?: boolean
  onCreated?: (id: string) => void | Promise<void>
}) {
  const navigate = useNavigate()
  const toast = useToast()
  const { addCompany, fieldsFor, setCustomValue } = useCrm()
  const fields = fieldsFor('company')
  const [domain, setDomain] = useState('')
  const [name, setName] = useState('')
  const [domainTouched, setDomainTouched] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [createdId, setCreatedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const normalized = normalizeDomain(domain)
  const duplicate = useCompanyByDomain(domainError(domain) ? '' : normalized)
  const domainProblem = domain ? domainError(domain) : null

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    setError('')
    setDomainTouched(true)
    if (domainError(domain)) return
    if (!name.trim()) { setError('Escribe el nombre de la empresa.'); return }
    if (duplicate && !createdId) { setError('Ya existe una empresa con ese dominio.'); return }
    const missing = missingRequired(fields, values)
    if (missing) { setError(`Completa el campo «${missing.label}».`); return }
    setBusy(true)
    let id = createdId
    try {
      if (!id) {
        id = await addCompany({ name, domain })
        setCreatedId(id)
      }
      for (const field of fields) {
        const value = values[field.key]
        if (value !== undefined && value !== '') await setCustomValue('company', id, field.key, value)
      }
      setDomain('')
      setName('')
      setDomainTouched(false)
      setValues({})
      setCreatedId(null)
      await onCreated?.(id)
      onClose()
      toast.success('Empresa creada', {
        description: name.trim(),
        action: { label: 'Ver registro completo', to: `/companies/${id}` },
      })
    } catch (cause) {
      setError(id
        ? 'La empresa se creó, pero no se guardaron todos los campos. Puedes reintentar o abrir su ficha.'
        : companyErrorMessage(cause))
    } finally { setBusy(false) }
  }

  const footer = <div className="flex justify-end gap-2">
        {createdId && <Button type="button" onClick={() => navigate(`/companies/${createdId}`)}>Abrir ficha</Button>}
        <Button type="button" onClick={onClose}>Cancelar</Button>
        <Button type="submit" form="new-company-form" variant="primary" disabled={busy}>{busy ? 'Guardando…' : createdId ? 'Reintentar guardado' : 'Crear empresa'}</Button>
      </div>
  const body = (<>
      <form id="new-company-form" onSubmit={submit} className="space-y-4" noValidate>
        <label className="block text-xs font-medium text-navy-500">Dominio web de la empresa
          <Input className="mt-1" required autoFocus maxLength={253} placeholder="empresa.com" value={domain}
            disabled={Boolean(createdId) || busy} onChange={(e) => setDomain(e.target.value)} onBlur={() => setDomainTouched(true)}
            aria-invalid={Boolean(domainTouched && domainProblem)} />
          {domainTouched && domainProblem && <span role="alert" className="block mt-1 text-xs font-normal text-danger-500">{domainProblem}</span>}
          {!domainProblem && duplicate && !createdId && <span className="block mt-1 text-xs font-normal text-danger-500">
            Ya existe: <button type="button" className="underline" onClick={() => { onClose(); navigate(`/companies/${duplicate.id}`) }}>{duplicate.name}</button>
          </span>}
          {!domainProblem && normalized && normalized !== domain.trim().toLowerCase() && <span className="block mt-1 text-xs font-normal text-navy-500">Se guardará como {normalized}</span>}
        </label>
        <label className="block text-xs font-medium text-navy-500">Nombre de la empresa
          <Input className="mt-1" required maxLength={160} value={name} disabled={Boolean(createdId) || busy} onChange={(e) => setName(e.target.value)} />
        </label>
        <CustomFieldsForm fields={fields} values={values} onChange={(key, value) => setValues((previous) => ({ ...previous, [key]: value }))} />
        {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
      </form>
  </>)
  if (embedded) return <div className="space-y-4">{body}<div className="border-t border-border-light pt-3">{footer}</div></div>
  return (
    <Drawer
      open={open}
      title="Crear empresa"
      onClose={onClose}
      footer={footer}
    >
      {body}
    </Drawer>
  )
}

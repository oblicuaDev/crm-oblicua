import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { Input, Select, Textarea } from './ui'
import type { CustomField, ObjectType } from '../types'

function EditableField({ field, stored, save }: { field: CustomField; stored: string; save: (value: string) => Promise<void> }) {
  const [draft, setDraft] = useState(stored)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setDraft(stored) }, [stored])
  async function commit(value: string) {
    setDraft(value)
    if (value === stored) return
    setBusy(true)
    setError('')
    try { await save(value) }
    catch { setError('No se pudo guardar este campo.') }
    finally { setBusy(false) }
  }
  return <div>
    <label className="block text-xs font-medium text-navy-500 mb-1">{field.label}{field.required && <span className="text-orange-600"> *</span>}</label>
    {field.type === 'select' ? <Select value={draft} onChange={(value) => { void commit(value) }} options={[{ value: '', label: 'Selecciona…' }, ...(field.options ?? []).map((option) => ({ value: option, label: option }))]} className="w-full" />
      : field.type === 'checkbox' ? <label className="flex items-center gap-2 text-sm text-navy-700"><input type="checkbox" checked={draft === 'true'} onChange={(event) => { void commit(String(event.target.checked)) }} />{draft === 'true' ? 'Sí' : 'No'}</label>
        : field.type === 'textarea' ? <Textarea rows={2} value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={() => { void commit(draft) }} />
          : <Input type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'} value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={() => { void commit(draft) }} />}
    {busy && <p className="text-xs text-navy-500 mt-1">Guardando…</p>}
    {error && <p role="alert" className="text-xs text-orange-600 mt-1">{error}</p>}
  </div>
}

export default function CustomFields({ objectType, objectId, hideEmpty = false }: { objectType: ObjectType; objectId: string; hideEmpty?: boolean }) {
  const { fieldsFor, valuesFor, setCustomValue } = useCrm()
  const fields = fieldsFor(objectType)
  const values = valuesFor(objectType, objectId)
  if (fields.length === 0) return hideEmpty ? null : <p className="text-xs text-navy-500">No hay campos personalizados. <Link to="/settings/fields" className="text-teal-500">Crear uno</Link></p>
  return <div className="space-y-3">{fields.map((field) => <EditableField key={field.id} field={field} stored={values[field.key] ?? ''} save={(value) => setCustomValue(objectType, objectId, field.key, value)} />)}</div>
}

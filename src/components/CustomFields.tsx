import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { fieldInputProps } from '../lib/customFields'
import { FileFields } from './record/RecordAttachments'
import { Input, Select, Textarea } from './ui'
import type { CustomField, ObjectType } from '../types'

/**
 * Estilo de edición en línea: el valor se lee como texto sin borde y el
 * control aparece al pasar el mouse o al enfocarlo.
 */
export const INLINE_FIELD = '!border-transparent !bg-transparent hover:!border-border-light hover:!bg-card focus:!border-link-500 focus:!bg-card !px-2 -mx-2 transition-colors'

function EditableField({ field, stored, save }: { field: CustomField; stored: string; save: (value: string) => Promise<void> }) {
  const [draft, setDraft] = useState(stored)
  const [lastStored, setLastStored] = useState(stored)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Si el valor guardado cambia desde fuera, el borrador se sincroniza.
  if (stored !== lastStored) { setLastStored(stored); setDraft(stored) }

  async function commit(value: string) {
    setDraft(value)
    if (value === stored) return
    setBusy(true)
    setError('')
    try { await save(value) }
    catch { setError('No se pudo guardar este campo.'); setDraft(stored) }
    finally { setBusy(false) }
  }

  const empty = field.type === 'select' ? 'Selecciona…' : '—'
  return <div>
    <label className="block text-xs text-navy-500 mb-0.5">{field.label}{field.required && <span className="text-danger-500"> *</span>}</label>
    {field.type === 'select'
      ? <Select value={draft} onChange={(value) => { void commit(value) }} className={`w-full appearance-none hover:appearance-auto focus:appearance-auto ${INLINE_FIELD}`}
          options={[{ value: '', label: empty }, ...(field.options ?? []).map((option) => ({ value: option, label: option }))]} />
      : field.type === 'checkbox'
        ? <label className="flex items-center gap-2 text-sm text-navy-700"><input type="checkbox" checked={draft === 'true'} onChange={(event) => { void commit(String(event.target.checked)) }} />{draft === 'true' ? 'Sí' : 'No'}</label>
        : field.type === 'textarea'
          ? <Textarea rows={2} value={draft} placeholder={empty} onChange={(event) => setDraft(event.target.value)} onBlur={() => { void commit(draft) }} className={INLINE_FIELD} />
          : <Input value={draft} placeholder={empty} {...fieldInputProps(field.type, setDraft)}
              onBlur={() => { void commit(draft) }}
              onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { setDraft(stored); event.currentTarget.blur() } }}
              className={INLINE_FIELD} />}
    {busy && <p className="text-xs text-navy-500 mt-1">Guardando…</p>}
    {error && <p role="alert" className="text-xs text-danger-500 mt-1">{error}</p>}
  </div>
}

export default function CustomFields({ objectType, objectId, hideEmpty = false, groupId }: {
  objectType: ObjectType
  objectId: string
  hideEmpty?: boolean
  /** Solo los campos de este grupo; null, los que no tienen grupo; sin indicar, todos. */
  groupId?: string | null
}) {
  const { fieldsFor, valuesFor, setCustomValue } = useCrm()
  const fields = fieldsFor(objectType).filter((field) => groupId === undefined || (field.groupId ?? null) === groupId)
  const values = valuesFor(objectType, objectId)
  if (fields.length === 0) return hideEmpty ? null : <p className="text-xs text-navy-500">No hay campos personalizados. <Link to="/settings/fields" className="text-link-500">Crear uno</Link></p>
  const fileFields = fields.filter((field) => field.type === 'file')
  return <div className="space-y-3">
    {fields.filter((field) => field.type !== 'file').map((field) => <EditableField key={field.id} field={field} stored={values[field.key] ?? ''} save={(value) => setCustomValue(objectType, objectId, field.key, value)} />)}
    {fileFields.length > 0 && <FileFields objectType={objectType} objectId={objectId} fields={fileFields} />}
  </div>
}

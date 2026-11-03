import type { CustomField } from '../types'
import { fieldInputProps } from '../lib/customFields'
import { Input, Select, Textarea } from './ui'

/** Campos personalizados en formularios de creación (contactos, empresas…). */
export default function CustomFieldsForm({ fields: allFields, values, onChange }: {
  fields: CustomField[]
  values: Record<string, string>
  onChange: (key: string, value: string) => void
}) {
  // Los archivos se adjuntan en la ficha: el registro aún no existe.
  const fields = allFields.filter((field) => field.type !== 'file')
  if (fields.length === 0) return null
  return <div className="border-t border-border-light pt-4 space-y-3">
    <p className="text-sm font-semibold text-navy-700">Campos personalizados</p>
    {fields.map((field) => <label key={field.id} className="block text-xs font-medium text-navy-500">
      {field.label}{field.required && ' *'}
      {field.type === 'select' ? <Select value={values[field.key] ?? ''} onChange={(value) => onChange(field.key, value)} className="mt-1 w-full"
        options={[{ value: '', label: 'Selecciona…' }, ...(field.options ?? []).map((option) => ({ value: option, label: option }))]} />
        : field.type === 'checkbox' ? <span className="mt-1 flex items-center gap-2 text-sm text-navy-700"><input type="checkbox" checked={values[field.key] === 'true'} onChange={(e) => onChange(field.key, String(e.target.checked))} /> Sí</span>
          : field.type === 'textarea' ? <Textarea className="mt-1" rows={2} value={values[field.key] ?? ''} onChange={(e) => onChange(field.key, e.target.value)} />
            : <Input className="mt-1" value={values[field.key] ?? ''} {...fieldInputProps(field.type, (value) => onChange(field.key, value))} />}
    </label>)}
  </div>
}

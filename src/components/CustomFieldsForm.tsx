import type { InputHTMLAttributes } from 'react'
import type { CustomField } from '../types'
import { fieldInputProps } from '../lib/customFields'
import { Input, Select, Textarea } from './ui'

/** Reglas extra de un campo de texto (patrón, longitud…), por clave del campo. */
export type FieldInputRules = Record<string, InputHTMLAttributes<HTMLInputElement> & { 'data-message'?: string }>

/** Campos personalizados en formularios de creación (contactos, empresas…). */
export default function CustomFieldsForm({ fields: allFields, values, onChange, rules = {} }: {
  fields: CustomField[]
  values: Record<string, string>
  onChange: (key: string, value: string) => void
  rules?: FieldInputRules
}) {
  // Los archivos se adjuntan en la ficha: el registro aún no existe.
  const fields = allFields.filter((field) => field.type !== 'file')
  if (fields.length === 0) return null
  return <div className="border-t border-border-light pt-4 space-y-3">
    <p className="text-sm font-semibold text-navy-700">Campos personalizados</p>
    {fields.map((field) => <label key={field.id} className="block text-xs font-medium text-navy-500">
      {field.label}{field.required && ' *'}
      {field.type === 'select' ? <Select name={field.key} required={field.required} value={values[field.key] ?? ''} onChange={(value) => onChange(field.key, value)} className="mt-1 w-full"
        options={[{ value: '', label: 'Selecciona…' }, ...(field.options ?? []).map((option) => ({ value: option, label: option }))]} />
        : field.type === 'checkbox' ? <span className="mt-1 flex items-center gap-2 text-sm text-navy-700"><input type="checkbox" name={field.key} required={field.required} checked={values[field.key] === 'true'} onChange={(e) => onChange(field.key, String(e.target.checked))} /> Sí</span>
          : field.type === 'textarea' ? <Textarea className="mt-1" rows={2} name={field.key} required={field.required} value={values[field.key] ?? ''} onChange={(e) => onChange(field.key, e.target.value)} />
            : <Input className="mt-1" name={field.key} required={field.required} value={values[field.key] ?? ''} {...rules[field.key]} {...fieldInputProps(field.type, (value) => onChange(field.key, value))} />}
    </label>)}
  </div>
}

import { Link } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { Input, Label, Select, Textarea } from './ui'
import type { ObjectType } from '../types'

export default function CustomFields({
  objectType,
  objectId,
}: {
  objectType: ObjectType
  objectId: string
}) {
  const { fieldsFor, valuesFor, setCustomValue } = useCrm()
  const fields = fieldsFor(objectType)
  const values = valuesFor(objectType, objectId)

  if (fields.length === 0) {
    return (
      <p className="text-xs text-navy-500">
        No hay campos personalizados.{' '}
        <Link to="/settings/fields" className="text-teal-500 hover:text-teal-600">
          Crear uno
        </Link>
      </p>
    )
  }

  return (
    <div className="space-y-3">
      {fields.map((f) => {
        const value = values[f.key] ?? ''
        const onChange = (v: string) => setCustomValue(objectType, objectId, f.key, v)
        return (
          <div key={f.id}>
            <Label>
              {f.label}
              {f.required && <span className="text-orange-600"> *</span>}
            </Label>
            {f.type === 'select' ? (
              <Select
                value={value}
                onChange={onChange}
                options={[
                  { value: '', label: 'Selecciona…' },
                  ...(f.options ?? []).map((o) => ({ value: o, label: o })),
                ]}
                className="w-full"
              />
            ) : f.type === 'checkbox' ? (
              <label className="flex items-center gap-2 text-sm text-navy-700">
                <input
                  type="checkbox"
                  checked={value === 'true'}
                  onChange={(e) => onChange(String(e.target.checked))}
                  className="rounded border-border"
                />
                {value === 'true' ? 'Sí' : 'No'}
              </label>
            ) : f.type === 'textarea' ? (
              <Textarea rows={2} value={value} onChange={(e) => onChange(e.target.value)} />
            ) : (
              <Input
                type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                value={value}
                onChange={(e) => onChange(e.target.value)}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

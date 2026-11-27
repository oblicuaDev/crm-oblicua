import type { ChangeEvent } from 'react'
import type { CustomField } from '../types'

/** Primer campo obligatorio sin diligenciar, o undefined si todo está completo. */
export function missingRequired(fields: CustomField[], values: Record<string, string>) {
  return fields.find((field) => field.required &&
    (!values[field.key]?.trim() || (field.type === 'checkbox' && values[field.key] !== 'true')))
}

/** Atributos de entrada por tipo de campo; «Solo dígitos» filtra todo lo que no sea 0-9. */
export function fieldInputProps(type: CustomField['type'], onValue: (value: string) => void) {
  if (type === 'digits') {
    return { type: 'text', inputMode: 'numeric' as const, pattern: '[0-9]*', onChange: (e: ChangeEvent<HTMLInputElement>) => onValue(e.target.value.replace(/\D/g, '')) }
  }
  return { type: type === 'number' ? 'number' : type === 'date' ? 'date' : 'text', onChange: (e: ChangeEvent<HTMLInputElement>) => onValue(e.target.value) }
}

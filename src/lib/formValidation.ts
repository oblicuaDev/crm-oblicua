import type { FormEvent } from 'react'

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

/**
 * Validación nativa del navegador con mensajes en español: todos los campos del
 * formulario avisan igual, con el globo junto al campo. Un patrón puede llevar su
 * propio mensaje en `data-message`. Se pone en el <form> con {...validationHandlers}.
 */
function messageFor(field: Field) {
  const { validity } = field
  if (validity.valueMissing) {
    if (field instanceof HTMLInputElement && field.type === 'checkbox') return 'Marca esta casilla.'
    return field instanceof HTMLSelectElement ? 'Selecciona una opción.' : 'Completa este campo.'
  }
  if (validity.typeMismatch && field.type === 'email') return 'Escribe un correo válido, por ejemplo nombre@dominio.com.'
  if (validity.patternMismatch) return field.dataset.message ?? 'El formato no es válido.'
  if (validity.tooShort && 'minLength' in field) return `Escribe al menos ${field.minLength} caracteres.`
  if (validity.tooLong && 'maxLength' in field) return `Escribe máximo ${field.maxLength} caracteres.`
  if (validity.badInput || validity.rangeUnderflow || validity.rangeOverflow || validity.stepMismatch) return 'Escribe un número válido.'
  return 'Revisa este campo.'
}

export const validationHandlers = {
  onInvalidCapture(event: FormEvent<HTMLFormElement>) {
    const field = event.target as Field
    // Un mensaje propio (p. ej. «ya pertenece a otro contacto») se respeta.
    if (!field.validity.customError) field.setCustomValidity(messageFor(field))
  },
  onInputCapture(event: FormEvent<HTMLFormElement>) {
    const field = event.target as Field
    // Solo espacios no cuenta como diligenciado.
    field.setCustomValidity(field.required && field.value !== '' && !field.value.trim() ? 'Completa este campo.' : '')
  },
}

/** Marca un campo con un error propio y lo muestra; se borra al escribir en él. */
export function reportFieldError(form: HTMLFormElement, name: string, message: string) {
  const field = form.elements.namedItem(name)
  if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) return false
  field.setCustomValidity(message)
  return true
}

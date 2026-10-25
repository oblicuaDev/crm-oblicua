import type { CustomField } from '../types'
import type { ContactImportRow } from './contactRepository'

/** Columnas fijas de contacto; el orden define la plantilla. */
const BASE_COLUMNS = [
  { key: 'email', label: 'Correo electrónico' },
  { key: 'firstName', label: 'Nombre' },
  { key: 'lastName', label: 'Apellido' },
  { key: 'phone', label: 'Número telefónico' },
] as const

export const MAX_IMPORT_ROWS = 5000
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const normalize = (value: string) => value.trim().toLocaleLowerCase('es-CO').normalize('NFD').replace(/[̀-ͯ]/g, '')

// exceljs pesa ~1 MB: solo se carga cuando se usa la importación.
const loadExcel = () => import('exceljs').then((module) => module.default)

function columnLabel(field: CustomField) {
  return field.required ? `${field.label} *` : field.label
}

/** Plantilla .xlsx con columnas fijas y personalizadas, listas desplegables y una hoja de instrucciones. */
export async function downloadContactTemplate(fields: CustomField[]) {
  const ExcelJS = await loadExcel()
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Contactos')
  const headers = [...BASE_COLUMNS.map((column) => `${column.label} *`), ...fields.map(columnLabel)]
  sheet.addRow(headers)
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF33475B' } }
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
  headers.forEach((header, index) => { sheet.getColumn(index + 1).width = Math.max(18, header.length + 4) })

  // Listas desplegables para campos cerrados, aplicadas a las filas de datos.
  fields.forEach((field, index) => {
    const column = BASE_COLUMNS.length + index + 1
    const choices = field.type === 'select' ? field.options ?? [] : field.type === 'checkbox' ? ['Sí', 'No'] : []
    const letter = sheet.getColumn(column).letter
    for (let row = 2; row <= 1001; row++) { // listas en las primeras 1000 filas; la importación valida todas
      const cell = sheet.getCell(`${letter}${row}`)
      if (choices.length) {
        cell.dataValidation = { type: 'list', allowBlank: !field.required, formulae: [`"${choices.join(',').replace(/"/g, '')}"`] }
      } else if (field.type === 'date') {
        cell.numFmt = 'yyyy-mm-dd'
      }
    }
  })

  const help = workbook.addWorksheet('Instrucciones')
  help.getColumn(1).width = 34
  help.getColumn(2).width = 70
  help.addRow(['Columna', 'Cómo llenarla']).font = { bold: true }
  BASE_COLUMNS.forEach((column) => help.addRow([column.label, 'Obligatorio.']))
  fields.forEach((field) => help.addRow([field.label, [
    field.required ? 'Obligatorio.' : 'Opcional.',
    field.type === 'select' ? `Una de: ${(field.options ?? []).join(', ')}.`
      : field.type === 'checkbox' ? 'Sí o No.'
        : field.type === 'number' ? 'Número, sin separador de miles.'
          : field.type === 'date' ? 'Fecha (AAAA-MM-DD).' : 'Texto.',
    field.description ?? '',
  ].join(' ').trim()]))
  help.addRow([])
  help.addRow(['Nota', `No cambies los títulos de la primera fila. Máximo ${MAX_IMPORT_ROWS} contactos por archivo. El propietario será quien importa.`])

  const buffer = await workbook.xlsx.writeBuffer()
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'plantilla-contactos.xlsx'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

type CellValue = string | number | boolean | Date | null | undefined | { text?: string; result?: unknown; richText?: { text: string }[]; hyperlink?: string }

function cellText(value: CellValue): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === 'object') {
    if (value.richText) return value.richText.map((part) => part.text).join('').trim()
    if (value.text !== undefined) return String(value.text).trim()
    if (value.result !== undefined) return cellText(value.result as CellValue)
    return ''
  }
  return String(value).trim()
}

function normalizeValue(field: CustomField, raw: string): { value?: string; error?: string } {
  if (raw === '') return field.required ? { error: `«${field.label}» es obligatorio` } : { value: '' }
  switch (field.type) {
    case 'select': {
      const match = (field.options ?? []).find((option) => normalize(option) === normalize(raw))
      return match ? { value: match } : { error: `«${field.label}» no admite «${raw}»` }
    }
    case 'checkbox': {
      const v = normalize(raw)
      if (['si', 'true', '1', 'x'].includes(v)) return { value: 'true' }
      if (['no', 'false', '0'].includes(v)) return field.required ? { error: `«${field.label}» debe ser Sí` } : { value: 'false' }
      return { error: `«${field.label}» debe ser Sí o No` }
    }
    case 'number': {
      const v = raw.replace(',', '.')
      return /^-?[0-9]+(\.[0-9]+)?$/.test(v) ? { value: v } : { error: `«${field.label}» debe ser un número` }
    }
    case 'date': {
      const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/)
      const local = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
      if (iso) return { value: `${iso[1]}-${iso[2]}-${iso[3]}` }
      if (local) return { value: `${local[3]}-${local[2].padStart(2, '0')}-${local[1].padStart(2, '0')}` }
      return { error: `«${field.label}» debe ser una fecha AAAA-MM-DD` }
    }
    default:
      return raw.length > 4000 ? { error: `«${field.label}» es demasiado largo` } : { value: raw }
  }
}

export type ParsedImport = {
  rows: ContactImportRow[]
  errors: { row: number; message: string }[]
  missingColumns: string[]
  totalRows: number
}

/** Lee el archivo en el navegador y valida cada fila con las mismas reglas de la base de datos. */
export async function parseContactsFile(file: File, fields: CustomField[]): Promise<ParsedImport> {
  const ExcelJS = await loadExcel()
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await file.arrayBuffer())
  const sheet = workbook.getWorksheet('Contactos') ?? workbook.worksheets[0]
  if (!sheet) return { rows: [], errors: [], missingColumns: ['Hoja de contactos'], totalRows: 0 }

  // Ubica cada columna por su título (sin importar mayúsculas, tildes ni el asterisco).
  const headerIndex = new Map<string, number>()
  sheet.getRow(1).eachCell((cell, column) => headerIndex.set(normalize(cellText(cell.value as CellValue).replace(/\*\s*$/, '')), column))
  const findColumn = (label: string, key?: string) => headerIndex.get(normalize(label)) ?? (key ? headerIndex.get(normalize(key)) : undefined)

  const baseColumns = BASE_COLUMNS.map((column) => ({ ...column, index: findColumn(column.label) }))
  const fieldColumns = fields.map((field) => ({ field, index: findColumn(field.label, field.key) }))
  const missingColumns = [
    ...baseColumns.filter((column) => !column.index).map((column) => column.label),
    ...fieldColumns.filter((column) => !column.index && column.field.required).map((column) => column.field.label),
  ]
  if (missingColumns.length) return { rows: [], errors: [], missingColumns, totalRows: 0 }

  const rows: ContactImportRow[] = []
  const errors: ParsedImport['errors'] = []
  let totalRows = 0
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return
    const read = (index?: number) => (index ? cellText(row.getCell(index).value as CellValue) : '')
    const base = Object.fromEntries(baseColumns.map((column) => [column.key, read(column.index)])) as Record<(typeof BASE_COLUMNS)[number]['key'], string>
    const customRaw = fieldColumns.map((column) => read(column.index))
    if (!Object.values(base).some(Boolean) && !customRaw.some(Boolean)) return // fila vacía
    totalRows++
    if (totalRows > MAX_IMPORT_ROWS) return

    const problems: string[] = []
    if (!base.firstName || base.firstName.length > 80) problems.push('Nombre obligatorio (máx. 80)')
    if (!base.lastName || base.lastName.length > 80) problems.push('Apellido obligatorio (máx. 80)')
    if (!EMAIL.test(base.email)) problems.push('Correo electrónico inválido')
    if (base.phone.length < 3 || base.phone.length > 40) problems.push('Teléfono de 3 a 40 caracteres')
    const values: Record<string, string> = {}
    fieldColumns.forEach((column, index) => {
      const result = normalizeValue(column.field, customRaw[index])
      if (result.error) problems.push(result.error)
      else values[column.field.id] = result.value ?? ''
    })

    if (problems.length) errors.push({ row: rowNumber, message: problems.join(' · ') })
    else rows.push({ ...base, values })
  })
  if (totalRows > MAX_IMPORT_ROWS) errors.unshift({ row: 0, message: `El archivo tiene ${totalRows} filas; el máximo es ${MAX_IMPORT_ROWS}.` })
  return { rows, errors, missingColumns: [], totalRows }
}

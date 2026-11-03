import { zipSync } from 'fflate'
import type { CustomField } from '../types'
import { buildXlsx, XLSX_MIME, type XlsxColumn, type XlsxSheet } from '../../supabase/functions/_shared/xlsx.ts'
import { domainError, normalizeDomain } from './domain'
import { readXlsx, type XlsxReadSheet } from './xlsxRead'

/** Columna fija (obligatoria) de un tipo de objeto en la plantilla de importación. */
export type BaseColumn = {
  key: string
  label: string
  /** Mensaje de error, o null si el valor es válido. Recibe la fila ya normalizada hasta esta columna. */
  validate: (value: string, row: Record<string, string>) => string | null
  normalize?: (value: string) => string
  help?: string
  /** No puede repetirse en el archivo ni con registros existentes. */
  unique?: boolean
  /** Columna que puede ir vacía (sin asterisco en la plantilla); su validación decide. */
  optional?: boolean
  /** Lista desplegable en la plantilla. */
  choices?: string[]
}

/** Configuración de importación por tipo de objeto (contactos, empresas…). */
export type ImportConfig = {
  sheetName: string
  fileName: string
  /** Nombre en plural para textos: «contactos», «empresas». */
  plural: string
  columns: BaseColumn[]
  /** Nota final de la hoja de instrucciones. */
  note?: string
  /** Validación que consulta la base (p. ej. contactos por correo); puede pasar filas a errores. */
  resolve?: (parsed: ParsedImport) => Promise<ParsedImport>
}

export type ImportRow = { base: Record<string, string>; values: Record<string, string>; rowNumber?: number }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const lengthRule = (label: string, min: number, max: number) => (value: string) =>
  value.length < min || value.length > max ? (min === 1 ? `${label} obligatorio (máx. ${max})` : `${label} de ${min} a ${max} caracteres`) : null

export const CONTACT_IMPORT: ImportConfig = {
  sheetName: 'Contactos',
  fileName: 'plantilla-contactos.xlsx',
  plural: 'contactos',
  columns: [
    { key: 'email', label: 'Correo electrónico', validate: (v) => (EMAIL.test(v) ? null : 'Correo electrónico inválido') },
    { key: 'firstName', label: 'Nombre', validate: lengthRule('Nombre', 1, 80) },
    { key: 'lastName', label: 'Apellido', validate: lengthRule('Apellido', 1, 80) },
    { key: 'phone', label: 'Número telefónico', validate: lengthRule('Teléfono', 3, 40) },
  ],
}

const normalizeName = (value: string) => value.trim().toLocaleLowerCase('es-CO').normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/**
 * Negocios: pipeline y etapa se escriben por nombre y se traducen al id de la
 * configuración de la cuenta; la etapa debe pertenecer al pipeline de la fila.
 */
export function dealImportConfig(pipelines: { id: string; name: string }[], stages: { id: string; pipelineId: string; name: string }[]): ImportConfig {
  const pipelineByName = new Map(pipelines.map((p) => [normalizeName(p.name), p.id]))
  return {
    sheetName: 'Negocios',
    fileName: 'plantilla-negocios.xlsx',
    plural: 'negocios',
    columns: [
      { key: 'name', label: 'Nombre del negocio', validate: lengthRule('Nombre del negocio', 1, 200) },
      { key: 'amount', label: 'Valor del negocio',
        normalize: (v) => v.replace(/[^0-9]/g, '') || '0',
        validate: (v) => (/^[$\s0-9.,]*$/.test(v) && v.replace(/[^0-9]/g, '').length <= 15 ? null : 'Valor del negocio: solo números enteros'),
        help: 'Número entero, sin decimales. Puede llevar puntos de miles o el signo $.' },
      { key: 'pipeline', label: 'Pipeline',
        normalize: (v) => pipelineByName.get(normalizeName(v)) ?? v,
        validate: (v) => (pipelineByName.has(normalizeName(v)) ? null : `Pipeline «${v}» no existe`),
        help: `Nombre exacto de un pipeline: ${pipelines.map((p) => p.name).join(', ') || '(no hay pipelines)'}.` },
      { key: 'stage', label: 'Etapa del negocio',
        normalize: (v) => v,
        validate: (v, row) => {
          const stage = stages.find((s) => s.pipelineId === row.pipeline && normalizeName(s.name) === normalizeName(v))
          if (!stage) return `Etapa «${v}» no existe en ese pipeline`
          row.stage = stage.id
          return null
        },
        help: 'Nombre de una etapa del pipeline de la misma fila.' },
    ],
  }
}

export const COMPANY_IMPORT: ImportConfig = {
  sheetName: 'Empresas',
  fileName: 'plantilla-empresas.xlsx',
  plural: 'empresas',
  columns: [
    { key: 'domain', label: 'Dominio web de la empresa', validate: domainError, normalize: normalizeDomain, unique: true,
      help: 'Obligatorio. Ej.: empresa.com. No se aceptan correos gratuitos (Gmail, Yahoo, Hotmail, Outlook, iCloud).' },
    { key: 'name', label: 'Nombre de la empresa', validate: lengthRule('Nombre de la empresa', 1, 160) },
  ],
}

export const MAX_IMPORT_ROWS = 5000
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024

const normalize = (value: string) => value.trim().toLocaleLowerCase('es-CO').normalize('NFD').replace(/[̀-ͯ]/g, '')

function columnLabel(field: CustomField) {
  return field.required ? `${field.label} *` : field.label
}

/** Ayuda de un campo personalizado en la hoja de instrucciones. */
function fieldHelp(field: CustomField) {
  return [
    field.required ? 'Obligatorio.' : 'Opcional.',
    field.type === 'select' ? `Una de: ${(field.options ?? []).join(', ')}.`
      : field.type === 'checkbox' ? 'Sí o No.'
        : field.type === 'number' ? 'Número, sin separador de miles.'
          : field.type === 'digits' ? 'Solo dígitos (0-9). Formatea la columna como Texto para conservar ceros iniciales.'
          : field.type === 'date' ? 'Fecha (AAAA-MM-DD).' : 'Texto.',
    field.description ?? '',
  ].join(' ').trim()
}

/** Hojas de la plantilla: columnas fijas y personalizadas con sus listas, e instrucciones. */
export function templateSheets(config: ImportConfig, fields: CustomField[]): XlsxSheet[] {
  const columns: XlsxColumn[] = [
    ...config.columns.map((column) => {
      const header = column.optional ? column.label : `${column.label} *`
      return { header, width: Math.max(18, header.length + 4), choices: column.choices, allowBlank: Boolean(column.optional) }
    }),
    ...fields.map((field): XlsxColumn => {
      const header = columnLabel(field)
      const choices = field.type === 'select' ? field.options ?? [] : field.type === 'checkbox' ? ['Sí', 'No'] : undefined
      return { header, width: Math.max(18, header.length + 4), choices, allowBlank: !field.required, type: field.type === 'date' ? 'date' : undefined }
    }),
  ]
  return [
    // Listas en las primeras 1000 filas; la importación valida todas.
    { name: config.sheetName, columns, rows: [], header: 'dark', inputRows: 1000 },
    {
      name: 'Instrucciones',
      columns: [{ header: 'Columna', width: 34 }, { header: 'Cómo llenarla', width: 70 }],
      rows: [
        ...config.columns.map((column) => [column.label, column.help ?? (column.optional ? 'Opcional.' : 'Obligatorio.')]),
        ...fields.map((field) => [field.label, fieldHelp(field)]),
        [],
        ['Nota', `No cambies los títulos de la primera fila. Máximo ${MAX_IMPORT_ROWS} ${config.plural} por archivo. ${config.note ?? 'El propietario será quien importa.'}`],
      ],
    },
  ]
}

/** Plantilla .xlsx con columnas fijas y personalizadas, listas desplegables y una hoja de instrucciones. */
export function downloadTemplate(config: ImportConfig, fields: CustomField[]) {
  const bytes = buildXlsx(templateSheets(config, fields), (files) => zipSync(files))
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: XLSX_MIME }))
  const link = document.createElement('a')
  link.href = url
  link.download = config.fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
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
    case 'digits': {
      // Excel suele quitar ceros iniciales o agregar espacios: se limpian los separadores.
      const v = raw.replace(/[\s.-]/g, '')
      return /^[0-9]+$/.test(v) ? { value: v } : { error: `«${field.label}» solo admite dígitos` }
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
  rows: ImportRow[]
  errors: { row: number; message: string }[]
  missingColumns: string[]
  totalRows: number
}

/** Lee el archivo en el navegador y valida cada fila con las mismas reglas de la base de datos. */
export async function parseImportFile(config: ImportConfig, file: File, fields: CustomField[], existing: Record<string, Set<string>> = {}): Promise<ParsedImport> {
  const seen: Record<string, Set<string>> = {}
  let sheets: XlsxReadSheet[]
  try { sheets = readXlsx(new Uint8Array(await file.arrayBuffer())) } catch {
    return { rows: [], errors: [{ row: 0, message: 'El archivo no es un Excel (.xlsx) válido.' }], missingColumns: [], totalRows: 0 }
  }
  const sheet = sheets.find((item) => item.name === config.sheetName) ?? sheets[0]
  if (!sheet) return { rows: [], errors: [], missingColumns: [`Hoja de ${config.plural}`], totalRows: 0 }

  // Ubica cada columna (desde 0) por su título, sin importar mayúsculas, tildes ni el asterisco.
  const headerIndex = new Map<string, number>()
  ;(sheet.rows.get(1) ?? []).forEach((title, column) => { if (title.trim()) headerIndex.set(normalize(title.trim().replace(/\*\s*$/, '')), column) })
  const findColumn = (label: string, key?: string) => headerIndex.get(normalize(label)) ?? (key ? headerIndex.get(normalize(key)) : undefined)

  const baseColumns = config.columns.map((column) => ({ ...column, index: findColumn(column.label) }))
  const fieldColumns = fields.map((field) => ({ field, index: findColumn(field.label, field.key) }))
  const missingColumns = [
    ...baseColumns.filter((column) => column.index === undefined && !column.optional).map((column) => column.label),
    ...fieldColumns.filter((column) => column.index === undefined && column.field.required).map((column) => column.field.label),
  ]
  if (missingColumns.length) return { rows: [], errors: [], missingColumns, totalRows: 0 }

  const rows: ImportRow[] = []
  const errors: ParsedImport['errors'] = []
  let totalRows = 0
  for (const [rowNumber, cells] of sheet.rows) {
    if (rowNumber === 1) continue
    const read = (index?: number) => (index === undefined ? '' : (cells[index] ?? '').trim())
    const base = Object.fromEntries(baseColumns.map((column) => [column.key, read(column.index)])) as Record<string, string>
    const customRaw = fieldColumns.map((column) => read(column.index))
    if (!Object.values(base).some(Boolean) && !customRaw.some(Boolean)) continue // fila vacía
    totalRows++
    if (totalRows > MAX_IMPORT_ROWS) continue

    const problems: string[] = []
    for (const column of config.columns) {
      const problem = column.validate(base[column.key], base)
      if (problem) problems.push(problem)
      else if (column.normalize) base[column.key] = column.normalize(base[column.key])
      if (!problem && column.unique) {
        const value = base[column.key]
        seen[column.key] ??= new Set()
        if (existing[column.key]?.has(value)) problems.push(`${column.label} «${value}» ya existe en el CRM`)
        else if (seen[column.key].has(value)) problems.push(`${column.label} «${value}» está repetido en el archivo`)
        else seen[column.key].add(value)
      }
    }
    const values: Record<string, string> = {}
    fieldColumns.forEach((column, index) => {
      const result = normalizeValue(column.field, customRaw[index])
      if (result.error) problems.push(result.error)
      else values[column.field.id] = result.value ?? ''
    })

    if (problems.length) errors.push({ row: rowNumber, message: problems.join(' · ') })
    else rows.push({ base, values, rowNumber })
  }
  if (totalRows > MAX_IMPORT_ROWS) errors.unshift({ row: 0, message: `El archivo tiene ${totalRows} filas; el máximo es ${MAX_IMPORT_ROWS}.` })
  const parsed = { rows, errors, missingColumns: [], totalRows }
  return config.resolve ? config.resolve(parsed) : parsed
}

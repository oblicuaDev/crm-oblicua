import { supabase } from './supabase'
import type { AssociableType } from './associationRepository'
import { companyFromRow, COMPANY_COLUMNS, type CompanyRow } from './companyRepository'
import { contactFromRow, CONTACT_COLUMNS, type ContactRow } from './contactRepository'
import { dealFromRow, DEAL_COLUMNS, type DealRow } from './dealRepository'
import type { Company, Contact, CustomValues, Deal } from '../types'

export type RecordOf<T extends AssociableType> = T extends 'contact' ? Contact : T extends 'company' ? Company : Deal

/** Búsqueda, filtros y orden de una vista de lista; se resuelven en la base (list_records). */
export type ListQuery = {
  search?: string
  ownerId?: string
  /** ISO: creado desde / hasta (inclusive). */
  from?: string
  to?: string
  pipelineId?: string
  stageId?: string
  /** {id de campo: valor} que deben coincidir todos. */
  all?: Record<string, string>
  /** {id de campo: valor} de los que basta uno. */
  any?: Record<string, string>
  sort?: string
  desc?: boolean
}

const TABLES = {
  contact: { table: 'contacts', values: 'contact_custom_values', fk: 'contact_id', columns: CONTACT_COLUMNS },
  company: { table: 'companies', values: 'company_custom_values', fk: 'company_id', columns: COMPANY_COLUMNS },
  deal: { table: 'deals', values: 'deal_custom_values', fk: 'deal_id', columns: DEAL_COLUMNS },
} as const

function fromRow<T extends AssociableType>(type: T, row: unknown): RecordOf<T> {
  if (type === 'contact') return contactFromRow(row as ContactRow) as RecordOf<T>
  if (type === 'company') return companyFromRow(row as CompanyRow) as RecordOf<T>
  return dealFromRow(row as DealRow) as RecordOf<T>
}

/** Ids de una página y el total de registros que cumplen la consulta. */
export async function listRecordIds(type: AssociableType, query: ListQuery, offset: number, limit: number) {
  const { data, error } = await supabase.rpc('list_records', {
    p_object: type, p_search: query.search?.trim() ?? '', p_owner: query.ownerId || null,
    p_from: query.from || null, p_to: query.to || null, p_pipeline: query.pipelineId || null, p_stage: query.stageId || null,
    p_all: query.all ?? {}, p_any: query.any ?? {}, p_sort: query.sort ?? 'createdAt', p_desc: query.desc ?? true,
    p_offset: offset, p_limit: limit,
  })
  if (error) throw error
  const rows = data as { id: string; total: number }[]
  return { ids: rows.map((row) => row.id), total: rows.length ? Number(rows[0].total) : 0 }
}

/** Cantidad y valor de los negocios por etapa con los filtros de la lista. */
export async function dealStageSummary(query: ListQuery) {
  const { data, error } = await supabase.rpc('deal_stage_summary', {
    p_pipeline: query.pipelineId || null, p_search: query.search?.trim() ?? '', p_owner: query.ownerId || null,
    p_from: query.from || null, p_to: query.to || null, p_all: query.all ?? {}, p_any: query.any ?? {},
  })
  if (error) throw error
  return new Map((data as { stage_id: string; deals: number; amount: number }[])
    .map((row) => [row.stage_id, { count: Number(row.deals), amount: Number(row.amount) }]))
}

/** Registros por id con sus valores de campos personalizados (los archivados no vuelven). */
export async function loadRecordsByIds<T extends AssociableType>(type: T, ids: string[], fieldKeys: Map<string, string>) {
  const records: RecordOf<T>[] = []
  const values: CustomValues = {}
  if (!ids.length) return { records, values }
  const { table, values: valuesTable, fk, columns } = TABLES[type]
  // Lotes para no exceder el largo de la URL.
  for (let start = 0; start < ids.length; start += 100) {
    const chunk = ids.slice(start, start + 100)
    const [rows, valueRows] = await Promise.all([
      supabase.from(table).select(columns).in('id', chunk).is('deleted_at', null),
      supabase.from(valuesTable).select(`${fk},field_id,value`).in(fk, chunk).is('deleted_at', null),
    ])
    if (rows.error) throw rows.error
    if (valueRows.error) throw valueRows.error
    records.push(...(rows.data as unknown[]).map((row) => fromRow(type, row)))
    for (const row of valueRows.data as unknown as Record<string, string>[]) {
      const key = fieldKeys.get(row.field_id)
      if (!key) continue
      const record = `${type}:${row[fk]}`
      values[record] = { ...(values[record] ?? {}), [key]: row.value }
    }
  }
  return { records, values }
}

/** Empresa activa con ese dominio, si existe (para evitar duplicados). */
export async function findCompanyByDomain(domain: string) {
  if (!domain) return undefined
  const { data, error } = await supabase.from('companies').select(COMPANY_COLUMNS).eq('domain', domain).is('deleted_at', null).maybeSingle()
  if (error) throw error
  return data ? companyFromRow(data as CompanyRow) : undefined
}

/** Dominios de todas las empresas activas, por páginas (para validar una importación). */
export async function loadCompanyDomains() {
  const domains = new Set<string>()
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.from('companies').select('domain').is('deleted_at', null).order('id').range(offset, offset + 999)
    if (error) throw error
    for (const row of data as { domain: string }[]) domains.add(row.domain)
    if (data.length < 1000) return domains
  }
}

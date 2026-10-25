import { supabase } from './supabase'
import { normalizeDomain } from './domain'
import type { Company, CustomValues } from '../types'

type CompanyRow = { id: string; name: string; domain: string; created_at: string; owner_id: string; last_activity_at: string | null }
type ValueRow = { company_id: string; field_id: string; value: string }

const COLUMNS = 'id,name,domain,created_at,owner_id,last_activity_at'

function companyFromRow(row: CompanyRow): Company {
  return { id: row.id, name: row.name, domain: row.domain, ownerId: row.owner_id, createdAt: row.created_at, lastActivityAt: row.last_activity_at ?? undefined }
}

/** Mensaje legible para errores de base de datos al guardar empresas. */
export function companyErrorMessage(cause: unknown): string {
  const error = cause as { code?: string; message?: string }
  if (error?.code === '23505') return 'Ya existe una empresa con ese dominio.'
  if (error?.message?.includes('correo gratuito')) return 'Usa el dominio web de la empresa, no un correo gratuito.'
  return 'No se pudo guardar la empresa. Revisa los datos y la conexión.'
}

export async function loadCompanies(organizationId: string, fieldKeys: Map<string, string>) {
  const [companiesResult, valuesResult] = await Promise.all([
    supabase.from('companies').select(COLUMNS)
      .eq('organization_id', organizationId).is('deleted_at', null).order('created_at', { ascending: false }),
    supabase.from('company_custom_values').select('company_id,field_id,value')
      .eq('organization_id', organizationId).is('deleted_at', null),
  ])
  if (companiesResult.error) throw companiesResult.error
  if (valuesResult.error) throw valuesResult.error
  const values: CustomValues = {}
  for (const row of valuesResult.data as ValueRow[]) {
    const key = fieldKeys.get(row.field_id)
    if (!key) continue
    const record = `company:${row.company_id}`
    values[record] = { ...(values[record] ?? {}), [key]: row.value }
  }
  return { companies: (companiesResult.data as CompanyRow[]).map(companyFromRow), values }
}

export async function createCompany(organizationId: string, userId: string, input: Pick<Company, 'name' | 'domain'>) {
  const { data, error } = await supabase.from('companies').insert({
    organization_id: organizationId, created_by: userId,
    name: input.name.trim(), domain: normalizeDomain(input.domain),
  }).select(COLUMNS).single()
  if (error) throw error
  return companyFromRow(data as CompanyRow)
}

export async function updateCompanyOwner(companyId: string, ownerId: string) {
  const { data, error } = await supabase.from('companies').update({ owner_id: ownerId })
    .eq('id', companyId).select('id').single()
  if (error || !data) throw error ?? new Error('No se pudo cambiar el propietario')
}

export type CompanyImportRow = { name: string; domain: string; values: Record<string, string> }

/** Inserta empresas y sus valores en lotes; devuelve las creadas en el orden recibido. */
export async function importCompanies(organizationId: string, userId: string, rows: CompanyImportRow[], onProgress?: (done: number) => void) {
  const created: Company[] = []
  const CHUNK = 200
  for (let start = 0; start < rows.length; start += CHUNK) {
    const chunk = rows.slice(start, start + CHUNK)
    const { data, error } = await supabase.from('companies').insert(chunk.map((row) => ({
      organization_id: organizationId, created_by: userId,
      name: row.name.trim(), domain: normalizeDomain(row.domain),
    }))).select(COLUMNS)
    if (error) throw error
    const companies = (data as CompanyRow[]).map(companyFromRow)
    const values = companies.flatMap((company, index) => Object.entries(chunk[index].values)
      .filter(([, value]) => value !== '')
      .map(([fieldId, value]) => ({ organization_id: organizationId, created_by: userId, company_id: company.id, field_id: fieldId, value })))
    if (values.length) {
      const { error: valuesError } = await supabase.from('company_custom_values').insert(values)
      if (valuesError) throw valuesError
    }
    created.push(...companies)
    onProgress?.(created.length)
  }
  return created
}

export type ContactCompanyLink = { contactId: string; companyId: string }

/** Asociaciones activas contacto ↔ empresa de la cuenta. */
export async function loadContactCompanies(organizationId: string): Promise<ContactCompanyLink[]> {
  const { data, error } = await supabase.from('contact_companies').select('contact_id,company_id')
    .eq('organization_id', organizationId).is('deleted_at', null)
  if (error) throw error
  return (data as { contact_id: string; company_id: string }[]).map((row) => ({ contactId: row.contact_id, companyId: row.company_id }))
}

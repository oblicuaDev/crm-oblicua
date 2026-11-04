import { supabase } from './supabase'
import { normalizeDomain } from './domain'
import type { Company } from '../types'

export type CompanyRow = { id: string; name: string; domain: string; created_at: string; owner_id: string; last_activity_at: string | null }

export const COMPANY_COLUMNS = 'id,name,domain,created_at,owner_id,last_activity_at'

export function companyFromRow(row: CompanyRow): Company {
  return { id: row.id, name: row.name, domain: row.domain, ownerId: row.owner_id, createdAt: row.created_at, lastActivityAt: row.last_activity_at ?? undefined }
}

/** Mensaje legible para errores de base de datos al guardar empresas. */
export function companyErrorMessage(cause: unknown): string {
  const error = cause as { code?: string; message?: string }
  if (error?.code === '23505') return 'Ya existe una empresa con ese dominio.'
  if (error?.message?.includes('correo gratuito')) return 'Usa el dominio web de la empresa, no un correo gratuito.'
  return 'No se pudo guardar la empresa. Revisa los datos y la conexión.'
}

export async function createCompany(organizationId: string, userId: string, input: Pick<Company, 'name' | 'domain'>) {
  const { data, error } = await supabase.from('companies').insert({
    organization_id: organizationId, created_by: userId,
    name: input.name.trim(), domain: normalizeDomain(input.domain),
  }).select(COMPANY_COLUMNS).single()
  if (error) throw error
  return companyFromRow(data as CompanyRow)
}

/** Nombre y dominio web (la base valida el formato, que no se repita y los permisos de edición). */
export async function updateCompanyDetails(companyId: string, patch: Pick<Company, 'name' | 'domain'>) {
  const { data, error } = await supabase.from('companies').update({ name: patch.name.trim(), domain: normalizeDomain(patch.domain) })
    .eq('id', companyId).select('id').single()
  if (error || !data) throw error ?? new Error('No se pudo guardar la empresa')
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
    }))).select(COMPANY_COLUMNS)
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


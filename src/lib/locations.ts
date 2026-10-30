import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from './supabase'

/** Datos de empresa de una sede o de un ajuste preestablecido, tal como salen en el documento. */
export type CompanyInfo = {
  companyName: string
  addressLine1: string
  addressLine2: string
  city: string
  state: string
  postalCode: string
  country: string
}

export const COMPANY_FIELDS: { key: keyof CompanyInfo; label: string; maxLength: number }[] = [
  { key: 'companyName', label: 'Nombre de la empresa', maxLength: 200 },
  { key: 'addressLine1', label: 'Dirección de facturación de la empresa', maxLength: 200 },
  { key: 'addressLine2', label: 'Dirección de facturación de la empresa 2', maxLength: 200 },
  { key: 'city', label: 'Ciudad', maxLength: 100 },
  { key: 'state', label: 'Departamento', maxLength: 100 },
  { key: 'postalCode', label: 'Código postal', maxLength: 20 },
  { key: 'country', label: 'País', maxLength: 100 },
]

/** Sede (punto de venta) de la cuenta. */
export type Location = CompanyInfo & {
  id: string
  name: string
  /** Ajuste preestablecido con que facturan sus facturas. */
  presetId: string | null
  isActive: boolean
}

type LocationRow = {
  id: string; name: string; company_name: string | null; address_line1: string | null; address_line2: string | null
  city: string | null; state: string | null; postal_code: string | null; country: string | null; preset_id: string | null; is_active: boolean
}

const COLUMNS = 'id,name,company_name,address_line1,address_line2,city,state,postal_code,country,preset_id,is_active'

function locationFromRow(row: LocationRow): Location {
  return {
    id: row.id, name: row.name, presetId: row.preset_id, isActive: row.is_active,
    companyName: row.company_name ?? '', addressLine1: row.address_line1 ?? '', addressLine2: row.address_line2 ?? '',
    city: row.city ?? '', state: row.state ?? '', postalCode: row.postal_code ?? '', country: row.country ?? '',
  }
}

/** ¿La sede tiene datos de empresa propios? Si los tiene, reemplazan los del ajuste en el documento. */
export const hasCompanyInfo = (info: CompanyInfo) => COMPANY_FIELDS.some((field) => info[field.key].trim())

export async function loadLocations() {
  const { data, error } = await supabase.from('locations').select(COLUMNS).is('deleted_at', null).order('name')
  if (error) throw error
  return (data as unknown as LocationRow[]).map(locationFromRow)
}

const text = (value: string) => value.trim() || null

/** Crea o actualiza una sede y devuelve su id (solo administradores). */
export async function saveLocation(organizationId: string, location: Omit<Location, 'id'> & { id: string | null }) {
  const row = {
    name: location.name.trim(), preset_id: location.presetId, is_active: location.isActive,
    company_name: text(location.companyName), address_line1: text(location.addressLine1), address_line2: text(location.addressLine2),
    city: text(location.city), state: text(location.state), postal_code: text(location.postalCode), country: text(location.country),
  }
  if (location.id) {
    const { error } = await supabase.from('locations').update(row).eq('id', location.id)
    if (error) throw error
    return location.id
  }
  const { data, error } = await supabase.from('locations').insert({ ...row, organization_id: organizationId }).select('id').single()
  if (error) throw error
  return (data as { id: string }).id
}

/** Elimina una sede (borrado lógico): las facturas que la usan conservan su punto de venta. */
export async function archiveLocation(id: string, userId: string) {
  const { error } = await supabase.from('locations').update({ deleted_at: new Date().toISOString(), deleted_by: userId }).eq('id', id)
  if (error) throw error
}

/** Sede de cada usuario (user_id → location_id). */
export async function loadMemberLocations() {
  const { data, error } = await supabase.from('member_locations').select('user_id,location_id')
  if (error) throw error
  return new Map((data as { user_id: string; location_id: string }[]).map((row) => [row.user_id, row.location_id]))
}

/** Asigna (o quita, con `null`) la sede de un usuario. */
export async function setMemberLocation(organizationId: string, userId: string, locationId: string | null) {
  const { error } = locationId
    ? await supabase.from('member_locations').upsert({ organization_id: organizationId, user_id: userId, location_id: locationId }, { onConflict: 'organization_id,user_id' })
    : await supabase.from('member_locations').delete().eq('user_id', userId)
  if (error) throw error
}

/** Mensaje legible para los errores de la base en sedes. */
export function locationErrorMessage(cause: unknown) {
  const error = cause as { code?: string }
  if (error?.code === '23505') return 'Ya hay una sede con ese nombre.'
  if (error?.code === '42501') return 'Solo un administrador cambia las sedes.'
  return 'Revisa los datos y la conexión.'
}

/** Sedes de la cuenta y la sede de cada usuario. Sin acceso, listas vacías (se factura sin sede). */
export function useLocations(version = 0) {
  const { organization } = useAuth()
  const organizationId = organization?.id
  const key = `${organizationId}:${version}`
  const [state, setState] = useState<{ locations: Location[]; members: Map<string, string>; key: string }>({ locations: [], members: new Map(), key: '' })
  useEffect(() => {
    if (!organizationId) return
    let cancelled = false
    Promise.all([loadLocations(), loadMemberLocations()])
      .then(([locations, members]) => { if (!cancelled) setState({ locations, members, key }) })
      .catch(() => { if (!cancelled) setState({ locations: [], members: new Map(), key }) })
    return () => { cancelled = true }
  }, [organizationId, key])
  const current = state.key === key
  return {
    locations: current ? state.locations : [],
    memberLocations: current ? state.members : new Map<string, string>(),
    loading: Boolean(organizationId) && !current,
  }
}

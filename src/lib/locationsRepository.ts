import { supabase } from './supabase'

export type Location = {
  id: string
  organization_id: string
  name: string
  address: string | null
  phone: string | null
  email: string | null
  active: boolean
  created_at: string
}

export type LocationInput = Pick<Location, 'name' | 'address' | 'phone' | 'email' | 'active'>

export async function fetchLocations(): Promise<Location[]> {
  const { data, error } = await supabase
    .from('locations')
    .select('id, organization_id, name, address, phone, email, active, created_at')
    .order('name')
  if (error) throw new Error(error.message)
  return data ?? []
}

export async function createLocation(orgId: string, input: LocationInput): Promise<Location> {
  const { data, error } = await supabase
    .from('locations')
    .insert({ ...input, organization_id: orgId })
    .select()
    .single()
  if (error) throw new Error(error.message)
  return data
}

export async function updateLocation(id: string, input: Partial<LocationInput>): Promise<void> {
  const { error } = await supabase.from('locations').update(input).eq('id', id)
  if (error) throw new Error(error.message)
}

export async function deleteLocation(id: string): Promise<void> {
  const { error } = await supabase.from('locations').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

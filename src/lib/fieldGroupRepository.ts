import { supabase } from './supabase'
import type { CustomFieldGroup, ObjectType } from '../types'

type GroupRow = { id: string; object_type: ObjectType; name: string; position: number }

const COLUMNS = 'id,object_type,name,position'
const fromRow = (row: GroupRow): CustomFieldGroup => ({ id: row.id, objectType: row.object_type, name: row.name, position: row.position })

export async function loadFieldGroups(organizationId: string) {
  const { data, error } = await supabase.from('custom_field_groups').select(COLUMNS)
    .eq('organization_id', organizationId).is('deleted_at', null).order('position').order('created_at')
  if (error) throw error
  return (data as GroupRow[]).map(fromRow)
}

export async function createFieldGroup(organizationId: string, userId: string, objectType: ObjectType, name: string, position: number) {
  const { data, error } = await supabase.from('custom_field_groups')
    .insert({ organization_id: organizationId, created_by: userId, object_type: objectType, name: name.trim(), position })
    .select(COLUMNS).single()
  if (error) throw error
  return fromRow(data as GroupRow)
}

export async function renameFieldGroup(id: string, name: string) {
  const { error } = await supabase.from('custom_field_groups').update({ name: name.trim() }).eq('id', id)
  if (error) throw error
}

/** La base devuelve sus campos a «Información clave». */
export async function archiveFieldGroup(id: string, userId: string) {
  const { error } = await supabase.from('custom_field_groups').update({ deleted_at: new Date().toISOString(), deleted_by: userId }).eq('id', id)
  if (error) throw error
}

export async function updateFieldGroupOf(fieldId: string, groupId: string | null) {
  const { error } = await supabase.from('custom_fields').update({ group_id: groupId }).eq('id', fieldId)
  if (error) throw error
}

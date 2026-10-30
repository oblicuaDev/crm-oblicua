import { supabase } from './supabase'

/** Campos agregados como filtros a una vista por el usuario en sesión (RLS). */
export async function loadViewFilters(viewKey: string): Promise<string[]> {
  const { data, error } = await supabase.from('user_view_filters').select('field_ids').eq('view_key', viewKey).maybeSingle()
  if (error) throw error
  return (data?.field_ids as string[] | undefined) ?? []
}

export async function saveViewFilters(organizationId: string, userId: string, viewKey: string, fieldIds: string[]) {
  const { error } = await supabase.from('user_view_filters').upsert(
    { user_id: userId, organization_id: organizationId, view_key: viewKey, field_ids: fieldIds },
    { onConflict: 'user_id,view_key' },
  )
  if (error) throw error
}

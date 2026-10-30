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

/** Campos agregados como columnas y orden de todas las columnas. */
export type TableColumns = { fieldIds: string[]; order: string[] }

/** Columnas agregadas a la tabla de un tipo de registro por el usuario en sesión (RLS). */
export async function loadTableColumns(objectType: string): Promise<TableColumns> {
  const { data, error } = await supabase.from('user_table_columns').select('field_ids,column_order').eq('object_type', objectType).maybeSingle()
  if (error) throw error
  return { fieldIds: (data?.field_ids as string[] | undefined) ?? [], order: (data?.column_order as string[] | undefined) ?? [] }
}

export async function saveTableColumns(organizationId: string, userId: string, objectType: string, columns: TableColumns) {
  const { error } = await supabase.from('user_table_columns').upsert(
    { user_id: userId, organization_id: organizationId, object_type: objectType, field_ids: columns.fieldIds, column_order: columns.order },
    { onConflict: 'user_id,object_type' },
  )
  if (error) throw error
}

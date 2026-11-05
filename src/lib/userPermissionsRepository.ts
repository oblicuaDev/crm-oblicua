import { supabase } from './supabase'
import type { ObjectPermission, ObjectType, PermissionSet, ScopeLevel } from '../types'

type DbRow = {
  user_id:             string
  organization_id:     string
  contact_view_scope:  ScopeLevel
  contact_can_create:  boolean
  contact_edit_scope:  ScopeLevel
  contact_delete_scope:ScopeLevel
  company_view_scope:  ScopeLevel
  company_can_create:  boolean
  company_edit_scope:  ScopeLevel
  company_delete_scope:ScopeLevel
  deal_view_scope:     ScopeLevel
  deal_can_create:     boolean
  deal_edit_scope:     ScopeLevel
  deal_delete_scope:   ScopeLevel
  can_manage_team:     boolean
  can_export:          boolean
  can_manage_invoices: boolean
}

function rowToObjectPerm(row: DbRow, prefix: ObjectType): ObjectPermission {
  return {
    viewScope:   (row as never)[`${prefix}_view_scope`]   as ScopeLevel,
    canCreate:   (row as never)[`${prefix}_can_create`]   as boolean,
    editScope:   (row as never)[`${prefix}_edit_scope`]   as ScopeLevel,
    deleteScope: (row as never)[`${prefix}_delete_scope`] as ScopeLevel,
  }
}

function rowToPermSet(row: DbRow): PermissionSet {
  return {
    contact: rowToObjectPerm(row, 'contact'),
    company: rowToObjectPerm(row, 'company'),
    deal:    rowToObjectPerm(row, 'deal'),
    canManageTeam: row.can_manage_team,
    canExport:     row.can_export,
    canManageInvoices: row.can_manage_invoices,
  }
}

/** Permisos del usuario actual (null = no tiene override, usar los del rol). */
export async function fetchMyPermissions(): Promise<PermissionSet | null> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data, error } = await supabase
    .from('user_permissions')
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle()

  if (error || !data) return null
  return rowToPermSet(data as DbRow)
}

/** Permisos personalizados de un usuario (para vista admin). null = usa permisos del rol. */
export async function fetchUserPermissions(userId: string): Promise<PermissionSet | null> {
  const { data, error } = await supabase
    .from('user_permissions')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle()

  if (error || !data) return null
  return rowToPermSet(data as DbRow)
}

/** Guarda (o crea) permisos individuales para un usuario. */
export async function saveUserPermissions(
  userId: string,
  orgId: string,
  permissions: PermissionSet,
): Promise<void> {
  const p = permissions
  const { error } = await supabase
    .from('user_permissions')
    .upsert({
      user_id:             userId,
      organization_id:     orgId,
      contact_view_scope:  p.contact.viewScope,
      contact_can_create:  p.contact.canCreate,
      contact_edit_scope:  p.contact.editScope,
      contact_delete_scope:p.contact.deleteScope,
      company_view_scope:  p.company.viewScope,
      company_can_create:  p.company.canCreate,
      company_edit_scope:  p.company.editScope,
      company_delete_scope:p.company.deleteScope,
      deal_view_scope:     p.deal.viewScope,
      deal_can_create:     p.deal.canCreate,
      deal_edit_scope:     p.deal.editScope,
      deal_delete_scope:   p.deal.deleteScope,
      can_manage_team:     p.canManageTeam,
      can_export:          p.canExport,
      can_manage_invoices: p.canManageInvoices,
    }, { onConflict: 'user_id' })

  if (error) throw new Error(error.message)
}

/** Elimina el override: el usuario vuelve a usar los permisos de su rol. */
export async function resetUserPermissions(userId: string): Promise<void> {
  const { error } = await supabase
    .from('user_permissions')
    .delete()
    .eq('user_id', userId)

  if (error) throw new Error(error.message)
}

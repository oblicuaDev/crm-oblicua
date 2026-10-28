import { supabase } from './supabase'
import type { Permission, PermissionSet, Role } from '../types'

export type RolePermissionsMap = Record<Role, PermissionSet>

export const defaultPermissions: RolePermissionsMap = {
  admin:   { contact: 'delete', company: 'delete', deal: 'delete', canManageTeam: true,  canExport: true  },
  manager: { contact: 'edit',   company: 'edit',   deal: 'delete', canManageTeam: false, canExport: true  },
  sales:   { contact: 'edit',   company: 'view',   deal: 'edit',   canManageTeam: false, canExport: false },
}

type DbRow = {
  role: string
  contact_permission: Permission
  company_permission: Permission
  deal_permission: Permission
  can_manage_team: boolean
  can_export: boolean
}

export async function fetchRolePermissions(): Promise<RolePermissionsMap> {
  const { data, error } = await supabase
    .from('role_permissions')
    .select('role, contact_permission, company_permission, deal_permission, can_manage_team, can_export')
  if (error || !data?.length) return { ...defaultPermissions }
  const result: RolePermissionsMap = { ...defaultPermissions }
  for (const row of data as DbRow[]) {
    const role = row.role as Role
    if (!['admin', 'manager', 'sales'].includes(role)) continue
    result[role] = {
      contact: row.contact_permission,
      company: row.company_permission,
      deal: row.deal_permission,
      canManageTeam: row.can_manage_team,
      canExport: row.can_export,
    }
  }
  return result
}

export async function saveRolePermissions(permissions: RolePermissionsMap): Promise<void> {
  const payload = (Object.entries(permissions) as [Role, PermissionSet][]).map(([role, p]) => ({
    role,
    contact: p.contact,
    company: p.company,
    deal: p.deal,
    canManageTeam: p.canManageTeam,
    canExport: p.canExport,
  }))
  const { error } = await supabase.rpc('save_role_permissions', { p_permissions: payload })
  if (error) throw new Error(error.message)
}

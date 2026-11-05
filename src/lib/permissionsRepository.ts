import { supabase } from './supabase'
import type { ObjectPermission, ObjectType, PermissionSet, Role, ScopeLevel } from '../types'

export type RolePermissionsMap = Record<Role, PermissionSet>

const full = (): ObjectPermission => ({
  viewScope: 'all', canCreate: true, editScope: 'all', deleteScope: 'all',
})

export const defaultPermissions: RolePermissionsMap = {
  admin: {
    contact: full(), company: full(), deal: full(),
    canManageTeam: true, canExport: true, canManageInvoices: true,
  },
  manager: {
    contact: { viewScope: 'all', canCreate: true,  editScope: 'all',  deleteScope: 'none' },
    company: { viewScope: 'all', canCreate: true,  editScope: 'all',  deleteScope: 'none' },
    deal:    { viewScope: 'all', canCreate: true,  editScope: 'all',  deleteScope: 'all'  },
    canManageTeam: false, canExport: true, canManageInvoices: true,
  },
  sales: {
    contact: { viewScope: 'all', canCreate: true,  editScope: 'own',  deleteScope: 'none' },
    company: { viewScope: 'all', canCreate: false, editScope: 'none', deleteScope: 'none' },
    deal:    { viewScope: 'all', canCreate: true,  editScope: 'own',  deleteScope: 'none' },
    canManageTeam: false, canExport: false, canManageInvoices: false,
  },
}

type DbRow = {
  role: string
  contact_view_scope:    ScopeLevel
  contact_can_create:    boolean
  contact_edit_scope:    ScopeLevel
  contact_delete_scope:  ScopeLevel
  company_view_scope:    ScopeLevel
  company_can_create:    boolean
  company_edit_scope:    ScopeLevel
  company_delete_scope:  ScopeLevel
  deal_view_scope:       ScopeLevel
  deal_can_create:       boolean
  deal_edit_scope:       ScopeLevel
  deal_delete_scope:     ScopeLevel
  can_manage_team:       boolean
  can_export:            boolean
  can_manage_invoices:   boolean
}

function rowToObjectPerm(
  row: DbRow, prefix: ObjectType
): ObjectPermission {
  const p = prefix
  return {
    viewScope:   (row as never)[`${p}_view_scope`]   as ScopeLevel,
    canCreate:   (row as never)[`${p}_can_create`]   as boolean,
    editScope:   (row as never)[`${p}_edit_scope`]   as ScopeLevel,
    deleteScope: (row as never)[`${p}_delete_scope`] as ScopeLevel,
  }
}

export async function fetchRolePermissions(): Promise<RolePermissionsMap> {
  const { data, error } = await supabase
    .from('role_permissions')
    .select([
      'role',
      'contact_view_scope', 'contact_can_create', 'contact_edit_scope', 'contact_delete_scope',
      'company_view_scope', 'company_can_create', 'company_edit_scope', 'company_delete_scope',
      'deal_view_scope',    'deal_can_create',    'deal_edit_scope',    'deal_delete_scope',
      'can_manage_team', 'can_export', 'can_manage_invoices',
    ].join(', '))

  if (error || !data?.length) return { ...defaultPermissions }

  const result: RolePermissionsMap = { ...defaultPermissions }
  // La lista de columnas se arma con join(): supabase-js no puede inferir el tipo de la fila.
  for (const row of data as unknown as DbRow[]) {
    const role = row.role as Role
    if (!['admin', 'manager', 'sales'].includes(role)) continue
    result[role] = {
      contact: rowToObjectPerm(row, 'contact'),
      company: rowToObjectPerm(row, 'company'),
      deal:    rowToObjectPerm(row, 'deal'),
      canManageTeam: row.can_manage_team,
      canExport:     row.can_export,
      canManageInvoices: row.can_manage_invoices,
    }
  }
  return result
}

export async function saveRolePermissions(permissions: RolePermissionsMap): Promise<void> {
  const payload = (Object.entries(permissions) as [Role, PermissionSet][]).map(([role, p]) => ({
    role,
    contactViewScope:   p.contact.viewScope,
    contactCanCreate:   p.contact.canCreate,
    contactEditScope:   p.contact.editScope,
    contactDeleteScope: p.contact.deleteScope,
    companyViewScope:   p.company.viewScope,
    companyCanCreate:   p.company.canCreate,
    companyEditScope:   p.company.editScope,
    companyDeleteScope: p.company.deleteScope,
    dealViewScope:      p.deal.viewScope,
    dealCanCreate:      p.deal.canCreate,
    dealEditScope:      p.deal.editScope,
    dealDeleteScope:    p.deal.deleteScope,
    canManageTeam:      p.canManageTeam,
    canExport:          p.canExport,
    canManageInvoices:  p.canManageInvoices,
  }))
  const { error } = await supabase.rpc('save_role_permissions', { p_permissions: payload })
  if (error) throw new Error(error.message)
}

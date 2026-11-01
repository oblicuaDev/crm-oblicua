import { supabase } from './supabase'

export type TeamMember = {
  id: string
  firstName: string
  lastName: string
  jobTitle: string
  role: string
  email: string
  isPending: boolean
  deletedAt: string | null
}

type DbMember = {
  id: string
  first_name: string
  last_name: string
  job_title: string
  role: string
  email: string
  is_pending: boolean
  deleted_at?: string | null
}

function mapMember(m: DbMember): TeamMember {
  return {
    id: m.id,
    firstName: m.first_name,
    lastName: m.last_name,
    jobTitle: m.job_title,
    role: m.role,
    email: m.email,
    isPending: m.is_pending,
    deletedAt: m.deleted_at ?? null,
  }
}

/** Todos los miembros de la empresa (activos + inactivos). Solo superadmin/admin. */
export async function fetchTeamMembersAdmin(): Promise<TeamMember[]> {
  const { data, error } = await supabase.rpc('organization_members_admin')
  if (error) throw new Error(error.message)
  return (data as DbMember[] ?? []).map(mapMember)
}

/** Miembros activos (para selectores de propietario). */
export async function fetchTeamMembers(): Promise<TeamMember[]> {
  const { data, error } = await supabase.rpc('organization_members')
  if (error) throw new Error(error.message)
  return (data as DbMember[] ?? []).map(mapMember)
}

/** Invita a un nuevo miembro vía Edge Function (envía correo de Supabase Auth). */
export async function inviteMember(
  email: string,
  role: string,
  firstName?: string,
  lastName?: string,
): Promise<void> {
  const { error } = await supabase.functions.invoke('invite-member', {
    body: {
      email,
      role,
      firstName: firstName || undefined,
      lastName: lastName || undefined,
      redirectTo: `${window.location.origin}/join`,
    },
  })
  if (error) {
    // Ante un 4xx/5xx, invoke solo dice «non-2xx status code»: el motivo viene en el cuerpo.
    const context = (error as { context?: Response }).context
    const body = await context?.json?.().catch(() => null) as { error?: string } | null
    throw new Error(body?.error ?? error.message)
  }
}

export async function updateMemberRole(memberId: string, role: string): Promise<void> {
  const { error } = await supabase.rpc('update_member_role', { p_member_id: memberId, p_role: role })
  if (error) throw new Error(error.message)
}

export async function deactivateMember(memberId: string): Promise<void> {
  const { error } = await supabase.rpc('deactivate_member', { p_member_id: memberId })
  if (error) throw new Error(error.message)
}

export async function reactivateMember(memberId: string): Promise<void> {
  const { error } = await supabase.rpc('reactivate_member', { p_member_id: memberId })
  if (error) throw new Error(error.message)
}

import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../context/useAuth'
import {
  type TeamMember,
  fetchTeamMembersAdmin,
  inviteMember,
  updateMemberRole,
  deactivateMember,
  reactivateMember,
} from '../../lib/teamRepository'
import { Avatar, Badge, Button, Card, Drawer, Input, Select } from '../../components/ui'
import UserPermissionsDrawer from '../../components/UserPermissionsDrawer'

const ROLE_LABELS: Record<string, string> = {
  superadmin: 'Superadministrador',
  admin:      'Administrador',
  manager:    'Gerente',
  sales:      'Ventas',
}

const ROLE_TONES: Record<string, 'info' | 'success' | 'warning' | 'neutral'> = {
  superadmin: 'info',
  admin:      'success',
  manager:    'warning',
  sales:      'neutral',
}

const EDITABLE_ROLES = [
  { value: 'admin',   label: 'Administrador' },
  { value: 'manager', label: 'Gerente' },
  { value: 'sales',   label: 'Ventas' },
]

export default function Team() {
  const { profile, currentUser } = useAuth()
  const isSuperadmin = profile?.role === 'superadmin'
  const isAdmin = isSuperadmin || profile?.role === 'admin'

  const [members,      setMembers]      = useState<TeamMember[]>([])
  const [loading,      setLoading]      = useState(true)
  const [loadError,    setLoadError]    = useState('')
  const [showInactive, setShowInactive] = useState(false)

  const [invEmail,     setInvEmail]     = useState('')
  const [invRole,      setInvRole]      = useState('sales')
  const [invFirstName, setInvFirstName] = useState('')
  const [invLastName,  setInvLastName]  = useState('')
  const [invBusy,      setInvBusy]      = useState(false)
  const [invError,     setInvError]     = useState('')
  const [invSuccess,   setInvSuccess]   = useState(false)

  const [actionBusy,  setActionBusy]  = useState<string | null>(null)
  const [actionError, setActionError] = useState('')

  const [permTarget,   setPermTarget]   = useState<TeamMember | null>(null)
  const [showInvite,   setShowInvite]   = useState(false)

  const fetchMembers = useCallback(() => fetchTeamMembersAdmin()
    .then((loaded) => { setMembers(loaded); setLoadError('') })
    .catch((e) => setLoadError(e instanceof Error ? e.message : 'No se pudo cargar el equipo.'))
    .finally(() => setLoading(false)), [])

  // Al abrir, loading ya empieza en true; después de cada acción se recarga mostrando la carga.
  useEffect(() => { void fetchMembers() }, [fetchMembers])
  function load() {
    setLoading(true)
    return fetchMembers()
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault()
    setInvError('')
    setInvSuccess(false)
    setInvBusy(true)
    try {
      await inviteMember(invEmail, invRole, invFirstName || undefined, invLastName || undefined)
      setInvSuccess(true)
      setInvEmail('')
      setInvFirstName('')
      setInvLastName('')
      await load()
    } catch (e) {
      setInvError(e instanceof Error ? e.message : 'No se pudo enviar la invitación.')
    } finally {
      setInvBusy(false)
    }
  }

  function closeInvite() {
    setShowInvite(false)
    setInvError('')
    setInvSuccess(false)
    setInvEmail('')
    setInvFirstName('')
    setInvLastName('')
  }

  async function handleRoleChange(memberId: string, newRole: string) {
    setActionBusy(memberId)
    setActionError('')
    try {
      await updateMemberRole(memberId, newRole)
      await load()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'No se pudo cambiar el rol.')
    } finally {
      setActionBusy(null)
    }
  }

  async function handleDeactivate(memberId: string) {
    setActionBusy(memberId)
    setActionError('')
    try {
      await deactivateMember(memberId)
      await load()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'No se pudo desactivar el miembro.')
    } finally {
      setActionBusy(null)
    }
  }

  async function handleReactivate(memberId: string) {
    setActionBusy(memberId)
    setActionError('')
    try {
      await reactivateMember(memberId)
      await load()
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'No se pudo reactivar el miembro.')
    } finally {
      setActionBusy(null)
    }
  }

  const activeMembers   = members.filter((m) => !m.deletedAt)
  const inactiveMembers = members.filter((m) =>  m.deletedAt)

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold text-navy-700">Equipo</h2>
          <p className="text-sm text-navy-500">Gestiona los usuarios que tienen acceso a esta empresa.</p>
        </div>
        {isAdmin && (
          <Button variant="primary" onClick={() => setShowInvite(true)}>
            + Invitar usuario
          </Button>
        )}
      </div>

      {loading ? (
        <p className="text-sm text-navy-500">Cargando equipo…</p>
      ) : loadError ? (
        <p role="alert" className="text-sm text-danger-500">{loadError}</p>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-border-light">
            {activeMembers.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-4 py-3">
                <Avatar initials={`${m.firstName[0] ?? ''}${m.lastName[0] ?? ''}`.toUpperCase()} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-navy-700 truncate">
                    {m.isPending ? m.email : `${m.firstName} ${m.lastName}`}
                  </p>
                  <p className="text-xs text-navy-500 truncate">
                    {m.isPending ? 'Invitación pendiente · aún no aceptó' : `${m.jobTitle} · ${m.email}`}
                  </p>
                </div>
                <Badge tone={ROLE_TONES[m.role] ?? 'neutral'}>
                  {ROLE_LABELS[m.role] ?? m.role}
                </Badge>

                {isSuperadmin && m.id !== currentUser?.id && !m.isPending && (
                  <div className="flex items-center gap-2 shrink-0">
                    <Select
                      aria-label={`Rol de ${m.firstName} ${m.lastName}`}
                      value={m.role}
                      disabled={actionBusy === m.id}
                      options={EDITABLE_ROLES}
                      onChange={(v) => { void handleRoleChange(m.id, v) }}
                      className="!text-xs !py-1 !px-2"
                    />
                    <button
                      type="button"
                      onClick={() => setPermTarget(m)}
                      className="text-xs text-link-500 hover:text-link-700 whitespace-nowrap border-0 bg-transparent focus:outline-none"
                    >
                      Editar permisos
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy === m.id}
                      onClick={() => { void handleDeactivate(m.id) }}
                      className="text-xs text-danger-500 hover:text-danger-700 disabled:opacity-40 whitespace-nowrap"
                    >
                      Desactivar
                    </button>
                  </div>
                )}

                {m.id === currentUser?.id && (
                  <span className="text-xs text-navy-500 shrink-0">Tú</span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {actionError && <p role="alert" className="text-sm text-danger-500">{actionError}</p>}

      {isSuperadmin && inactiveMembers.length > 0 && (
        <div>
          <button
            type="button"
            className="text-sm text-link-500 hover:text-link-600 mb-2"
            onClick={() => setShowInactive((v) => !v)}
          >
            {showInactive ? 'Ocultar' : 'Ver'} miembros desactivados ({inactiveMembers.length})
          </button>
          {showInactive && (
            <Card className="overflow-hidden">
              <ul className="divide-y divide-border-light">
                {inactiveMembers.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 px-4 py-3 opacity-60">
                    <Avatar initials={`${m.firstName[0] ?? ''}${m.lastName[0] ?? ''}`.toUpperCase()} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-navy-700 truncate line-through">
                        {m.firstName} {m.lastName}
                      </p>
                      <p className="text-xs text-navy-500 truncate">{m.email}</p>
                    </div>
                    <Badge tone="neutral">Desactivado</Badge>
                    <button
                      type="button"
                      disabled={actionBusy === m.id}
                      onClick={() => { void handleReactivate(m.id) }}
                      className="text-xs text-link-500 hover:text-link-600 disabled:opacity-40 shrink-0"
                    >
                      Reactivar
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      {/* Drawer para invitar usuario */}
      <Drawer
        open={showInvite}
        title="Invitar nuevo miembro"
        onClose={closeInvite}
        footer={
          <div className="flex items-center justify-between gap-3">
            <Button variant="secondary" onClick={closeInvite}>Cancelar</Button>
            <Button variant="primary" form="invite-form" type="submit" disabled={invBusy}>
              {invBusy ? 'Enviando…' : 'Enviar invitación'}
            </Button>
          </div>
        }
      >
        <form id="invite-form" onSubmit={(e) => { void handleInvite(e) }} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm text-navy-700">
              Nombre (opcional)
              <Input className="mt-1" maxLength={80} value={invFirstName} onChange={(e) => setInvFirstName(e.target.value)} />
            </label>
            <label className="block text-sm text-navy-700">
              Apellidos (opcional)
              <Input className="mt-1" maxLength={80} value={invLastName} onChange={(e) => setInvLastName(e.target.value)} />
            </label>
          </div>
          <label className="block text-sm text-navy-700">
            Correo electrónico
            <Input className="mt-1" type="email" required value={invEmail} onChange={(e) => setInvEmail(e.target.value)} />
          </label>
          <label className="block text-sm text-navy-700">
            Rol
            <Select className="mt-1" value={invRole} options={EDITABLE_ROLES} onChange={setInvRole} />
          </label>
          {invError   && <p role="alert"  className="text-sm text-danger-500">{invError}</p>}
          {invSuccess && <p role="status" className="text-sm text-success-600">Invitación enviada. El usuario recibirá un correo para completar su registro.</p>}
        </form>
      </Drawer>

      <UserPermissionsDrawer
        member={permTarget}
        open={permTarget !== null}
        onClose={() => setPermTarget(null)}
        onSaved={() => { setPermTarget(null); void load() }}
      />
    </div>
  )
}

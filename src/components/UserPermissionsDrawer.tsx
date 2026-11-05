import { useEffect, useState } from 'react'
import { Button, Drawer, Select } from './ui'
import type { ObjectPermission, ObjectType, PermissionSet, Role, ScopeLevel } from '../types'
import { useAuth } from '../context/useAuth'
import { useCrm } from '../context/CrmContext'
import {
  fetchUserPermissions,
  saveUserPermissions,
  resetUserPermissions,
} from '../lib/userPermissionsRepository'
import type { TeamMember } from '../lib/teamRepository'

const objectLabels: Record<ObjectType, string> = {
  contact: 'Contactos',
  company: 'Empresas',
  deal:    'Negocios',
}

// Etiquetas cortas para la tabla compacta del drawer
const scopeShort: Record<ScopeLevel, string> = {
  none: 'Ninguno',
  own:  'Propios',
  all:  'Todos',
}

const scopeOptionsShort: { value: ScopeLevel; label: string }[] = [
  { value: 'none', label: 'Ninguno' },
  { value: 'own',  label: 'Propios' },
  { value: 'all',  label: 'Todos' },
]

function ObjectRow({
  label,
  perm,
  onChange,
}: {
  label: string
  perm: ObjectPermission
  onChange: (patch: Partial<ObjectPermission>) => void
}) {
  return (
    <tr className="border-b border-border-light last:border-0">
      <td className="py-2 px-2 text-sm font-medium text-navy-700 w-24">{label}</td>
      <td className="py-2 px-1">
        <Select
          value={perm.viewScope}
          onChange={(v) => onChange({ viewScope: v as ScopeLevel })}
          options={scopeOptionsShort}
        />
      </td>
      <td className="py-2 px-1 text-center">
        <input
          type="checkbox"
          checked={perm.canCreate}
          onChange={(e) => onChange({ canCreate: e.target.checked })}
          className="h-4 w-4 rounded border-border-light accent-link-500 cursor-pointer"
        />
      </td>
      <td className="py-2 px-1">
        <Select
          value={perm.editScope}
          onChange={(v) => onChange({ editScope: v as ScopeLevel })}
          options={scopeOptionsShort}
        />
      </td>
      <td className="py-2 px-1">
        <Select
          value={perm.deleteScope}
          onChange={(v) => onChange({ deleteScope: v as ScopeLevel })}
          options={scopeOptionsShort}
        />
      </td>
    </tr>
  )
}

export default function UserPermissionsDrawer({
  member,
  open,
  onClose,
  onSaved,
}: {
  member: TeamMember | null
  open: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const { organization } = useAuth()
  const { rolePermissions } = useCrm()

  const [mode,    setMode]    = useState<'role' | 'custom'>('role')
  const [perms,   setPerms]   = useState<PermissionSet | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState('')

  const memberRole = (member?.role as Role | undefined) ?? 'sales'
  const roleDefault: PermissionSet = rolePermissions[memberRole in rolePermissions
    ? memberRole as Role
    : 'sales']

  useEffect(() => {
    if (!open || !member) return
    let cancelled = false
    setLoading(true)
    setError('')
    fetchUserPermissions(member.id).then((override) => {
      if (cancelled) return
      if (override) {
        setMode('custom')
        setPerms(override)
      } else {
        setMode('role')
        setPerms(structuredClone(roleDefault))
      }
      setLoading(false)
    }).catch(() => {
      if (!cancelled) { setError('No se pudieron cargar los permisos.'); setLoading(false) }
    })
    return () => { cancelled = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, member?.id])

  function updateObj(obj: ObjectType, patch: Partial<ObjectPermission>) {
    if (!perms) return
    setPerms({ ...perms, [obj]: { ...perms[obj], ...patch } })
  }

  async function handleSave() {
    if (!member || !organization || !perms) return
    setSaving(true)
    setError('')
    try {
      if (mode === 'role') {
        await resetUserPermissions(member.id)
      } else {
        await saveUserPermissions(member.id, organization.id, perms)
      }
      onSaved()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron guardar los permisos.')
    } finally {
      setSaving(false)
    }
  }

  const displayPerms = mode === 'role' ? roleDefault : (perms ?? roleDefault)

  return (
    <Drawer
      open={open}
      size="lg"
      title={`Permisos de ${member ? `${member.firstName} ${member.lastName}` : '…'}`}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between gap-3">
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancelar</Button>
          <Button variant="primary" disabled={saving || loading} onClick={() => { void handleSave() }}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </div>
      }
    >
      {loading ? (
        <p className="text-sm text-navy-500 py-4">Cargando permisos…</p>
      ) : (
        <div className="space-y-5">
          {/* Modo: rol o personalizado */}
          <div className="space-y-2">
            <p className="text-xs font-medium text-navy-500 uppercase tracking-wide">Tipo de acceso</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => { setMode('role'); setPerms(structuredClone(roleDefault)) }}
                className={`flex-1 px-3 py-2.5 rounded-lg border text-sm transition-colors text-left ${
                  mode === 'role'
                    ? 'border-link-500 bg-link-500/10 text-navy-700 font-medium'
                    : 'border-border-light text-navy-500 hover:border-border hover:text-navy-700'
                }`}
              >
                <p className="font-medium">Permisos del rol</p>
                <p className="text-xs mt-0.5 font-normal opacity-70">Hereda los permisos configurados para su rol</p>
              </button>
              <button
                type="button"
                onClick={() => { setMode('custom'); setPerms(perms ?? structuredClone(roleDefault)) }}
                className={`flex-1 px-3 py-2.5 rounded-lg border text-sm transition-colors text-left ${
                  mode === 'custom'
                    ? 'border-link-500 bg-link-500/10 text-navy-700 font-medium'
                    : 'border-border-light text-navy-500 hover:border-border hover:text-navy-700'
                }`}
              >
                <p className="font-medium">Personalizado</p>
                <p className="text-xs mt-0.5 font-normal opacity-70">Define accesos específicos para este usuario</p>
              </button>
            </div>
          </div>

          {/* Tabla de permisos */}
          <div>
            <p className="text-xs font-medium text-navy-500 uppercase tracking-wide mb-2">
              {mode === 'role' ? 'Vista previa (solo lectura)' : 'Permisos personalizados'}
            </p>
            <div className="border border-border-light rounded-lg overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-canvas border-b border-border-light text-xs text-navy-500">
                    <th className="py-2 px-2 text-left font-medium w-24">Módulo</th>
                    <th className="py-2 px-2 text-left font-medium">Ver</th>
                    <th className="py-2 px-2 text-center font-medium">Crear</th>
                    <th className="py-2 px-2 text-left font-medium">Editar</th>
                    <th className="py-2 px-2 text-left font-medium">Elim.</th>
                  </tr>
                </thead>
                <tbody>
                  {(Object.keys(objectLabels) as ObjectType[]).map((obj) => (
                    mode === 'role'
                      ? (
                        <tr key={obj} className="border-b border-border-light last:border-0">
                          <td className="py-2 px-2 text-sm font-medium text-navy-700">{objectLabels[obj]}</td>
                          <td className="py-2 px-2 text-sm text-navy-500">{scopeShort[displayPerms[obj].viewScope]}</td>
                          <td className="py-2 px-2 text-center text-sm text-navy-500">{displayPerms[obj].canCreate ? '✓' : '—'}</td>
                          <td className="py-2 px-2 text-sm text-navy-500">{scopeShort[displayPerms[obj].editScope]}</td>
                          <td className="py-2 px-2 text-sm text-navy-500">{scopeShort[displayPerms[obj].deleteScope]}</td>
                        </tr>
                      )
                      : (
                        <ObjectRow
                          key={obj}
                          label={objectLabels[obj]}
                          perm={displayPerms[obj]}
                          onChange={(patch) => updateObj(obj, patch)}
                        />
                      )
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Opciones generales (solo en modo custom) */}
          {mode === 'custom' && perms && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-navy-500 uppercase tracking-wide">General</p>
              <label className="flex items-center gap-2 text-sm text-navy-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={perms.canManageTeam}
                  onChange={(e) => setPerms({ ...perms, canManageTeam: e.target.checked })}
                  className="h-4 w-4 rounded accent-link-500"
                />
                Administrar equipo
              </label>
              <label className="flex items-center gap-2 text-sm text-navy-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={perms.canExport}
                  onChange={(e) => setPerms({ ...perms, canExport: e.target.checked })}
                  className="h-4 w-4 rounded accent-link-500"
                />
                Exportar datos
              </label>
              <label className="flex items-start gap-2 text-sm text-navy-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={perms.canManageInvoices}
                  onChange={(e) => setPerms({ ...perms, canManageInvoices: e.target.checked })}
                  className="h-4 w-4 mt-0.5 rounded accent-link-500"
                />
                <span>Gestionar facturas<span className="block text-xs text-navy-500">Editar, anular y registrar o revertir el pago de facturas ya creadas</span></span>
              </label>
            </div>
          )}

          {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
        </div>
      )}
    </Drawer>
  )
}

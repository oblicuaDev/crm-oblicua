import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { Button, Card, Select } from '../../components/ui'
import type { ObjectPermission, ObjectType, PermissionSet, Role, ScopeLevel } from '../../types'
import {
  type RolePermissionsMap,
  fetchRolePermissions,
  saveRolePermissions,
  defaultPermissions,
} from '../../lib/permissionsRepository'

const roleLabels: Record<Role, string> = {
  admin:   'Administrador',
  manager: 'Gerente',
  sales:   'Ventas',
}

const objectLabels: Record<ObjectType, string> = {
  contact: 'Contactos',
  company: 'Empresas',
  deal:    'Negocios',
}

const scopeOptions: { value: ScopeLevel; label: string }[] = [
  { value: 'none', label: 'Sin acceso' },
  { value: 'own',  label: 'Solo los propios' },
  { value: 'all',  label: 'Todos' },
]

function ObjectRow({
  label,
  perm,
  disabled,
  onChange,
}: {
  label: string
  perm: ObjectPermission
  disabled: boolean
  onChange: (patch: Partial<ObjectPermission>) => void
}) {
  return (
    <tr className="border-b border-border-light last:border-0">
      <td className="py-2.5 px-3 text-navy-700 font-medium text-sm w-28">{label}</td>
      <td className="py-2.5 px-3">
        <Select
          aria-label={`${label}: ver`}
          value={perm.viewScope}
          onChange={(v) => onChange({ viewScope: v as ScopeLevel })}
          options={scopeOptions}
          disabled={disabled}
        />
      </td>
      <td className="py-2.5 px-3 text-center">
        <input
          type="checkbox"
          disabled={disabled}
          aria-label={`${label}: crear`}
          checked={perm.canCreate}
          onChange={(e) => onChange({ canCreate: e.target.checked })}
          className="h-4 w-4 rounded border-border-light accent-link-500 cursor-pointer disabled:cursor-default"
        />
      </td>
      <td className="py-2.5 px-3">
        <Select
          aria-label={`${label}: editar`}
          value={perm.editScope}
          onChange={(v) => onChange({ editScope: v as ScopeLevel })}
          options={scopeOptions}
          disabled={disabled}
        />
      </td>
      <td className="py-2.5 px-3">
        <Select
          aria-label={`${label}: eliminar`}
          value={perm.deleteScope}
          onChange={(v) => onChange({ deleteScope: v as ScopeLevel })}
          options={scopeOptions}
          disabled={disabled}
        />
      </td>
    </tr>
  )
}

function RoleCard({
  role,
  perm,
  disabled,
  onChange,
}: {
  role: Role
  perm: PermissionSet
  disabled: boolean
  onChange: (patch: Partial<PermissionSet>) => void
}) {
  const objects = Object.keys(objectLabels) as ObjectType[]

  return (
    <Card className="overflow-hidden">
      <div className="px-4 py-3 border-b border-border-light bg-gray-50 flex items-center justify-between">
        <h3 className="font-semibold text-navy-700">{roleLabels[role]}</h3>
        <div className="flex items-center gap-4 text-sm text-navy-500">
          <label className="flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              disabled={disabled}
              checked={perm.canManageTeam}
              onChange={(e) => onChange({ canManageTeam: e.target.checked })}
              className="h-4 w-4 rounded border-border-light accent-link-500 cursor-pointer disabled:cursor-default"
            />
            Administrar equipo
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              disabled={disabled}
              checked={perm.canExport}
              onChange={(e) => onChange({ canExport: e.target.checked })}
              className="h-4 w-4 rounded border-border-light accent-link-500 cursor-pointer disabled:cursor-default"
            />
            Exportar datos
          </label>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border-light text-left text-navy-500 text-xs">
              <th className="py-2 px-3 font-medium w-28">Módulo</th>
              <th className="py-2 px-3 font-medium">Ver</th>
              <th className="py-2 px-3 font-medium text-center">Crear</th>
              <th className="py-2 px-3 font-medium">Editar</th>
              <th className="py-2 px-3 font-medium">Eliminar</th>
            </tr>
          </thead>
          <tbody>
            {objects.map((obj) => (
              <ObjectRow
                key={obj}
                label={objectLabels[obj]}
                perm={perm[obj]}
                disabled={disabled}
                onChange={(patch) =>
                  onChange({ [obj]: { ...perm[obj], ...patch } } as Partial<PermissionSet>)
                }
              />
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function Permissions() {
  const { profile } = useAuth()
  const isSuperadmin = profile?.role === 'superadmin'

  const [perms,   setPerms]   = useState<RolePermissionsMap>(defaultPermissions)
  const [loading, setLoading] = useState(true)
  const [dirty,   setDirty]   = useState(false)
  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState('')
  const [success, setSuccess] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setPerms(await fetchRolePermissions())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar los permisos.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  function update(role: Role, patch: Partial<PermissionSet>) {
    setPerms((prev) => ({ ...prev, [role]: { ...prev[role], ...patch } }))
    setDirty(true)
    setSuccess(false)
  }

  async function handleSave() {
    setSaving(true)
    setError('')
    setSuccess(false)
    try {
      await saveRolePermissions(perms)
      setDirty(false)
      setSuccess(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron guardar los permisos.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p className="text-sm text-navy-500">Cargando permisos…</p>

  return (
    <div className="space-y-5 max-w-2xl">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold text-navy-700">Permisos por rol</h2>
          <p className="text-sm text-navy-500 mt-0.5">
            Define qué puede hacer cada rol: qué ve, si puede crear, editar (todos o solo los propios) y eliminar.
            {!isSuperadmin && ' Solo el superadministrador puede editarlos.'}
          </p>
        </div>
        {isSuperadmin && (
          <div className="flex items-center gap-3 shrink-0">
            {success && <span className="text-sm text-success-600">Guardado</span>}
            <Button
              variant="primary"
              disabled={!dirty || saving}
              onClick={() => { void handleSave() }}
            >
              {saving ? 'Guardando…' : 'Guardar cambios'}
            </Button>
          </div>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}

      <div className="text-xs text-navy-500 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 px-1">
        <span><strong className="text-navy-500">Ver:</strong> quién puede ver los registros</span>
        <span><strong className="text-navy-500">Crear:</strong> si puede agregar nuevos</span>
        <span><strong className="text-navy-500">Editar:</strong> todos los registros o solo los propios</span>
        <span><strong className="text-navy-500">Eliminar:</strong> todos los registros o solo los propios</span>
      </div>

      {(Object.keys(roleLabels) as Role[]).map((role) => (
        <RoleCard
          key={role}
          role={role}
          perm={perms[role]}
          disabled={!isSuperadmin}
          onChange={(patch) => update(role, patch)}
        />
      ))}
    </div>
  )
}

export default Permissions

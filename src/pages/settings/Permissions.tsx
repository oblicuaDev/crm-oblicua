import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { Badge, Button, Card, Select } from '../../components/ui'
import type { ObjectType, Permission, PermissionSet, Role } from '../../types'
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

const permissionOptions: { value: Permission; label: string }[] = [
  { value: 'none',   label: 'Sin acceso' },
  { value: 'view',   label: 'Ver' },
  { value: 'edit',   label: 'Ver y editar' },
  { value: 'delete', label: 'Ver, editar y eliminar' },
]

function Permissions() {
  const { profile } = useAuth()
  const isSuperadmin = profile?.role === 'superadmin'

  const [perms,    setPerms]    = useState<RolePermissionsMap>(defaultPermissions)
  const [loading,  setLoading]  = useState(true)
  const [dirty,    setDirty]    = useState(false)
  const [saving,   setSaving]   = useState(false)
  const [error,    setError]    = useState('')
  const [success,  setSuccess]  = useState(false)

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

  function set(role: Role, key: keyof PermissionSet, value: never) {
    setPerms((prev) => ({ ...prev, [role]: { ...prev[role], [key]: value } }))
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

  const roles = Object.keys(roleLabels) as Role[]

  if (loading) return <p className="text-sm text-navy-500">Cargando permisos…</p>

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold text-navy-700">Permisos por rol</h2>
          <p className="text-sm text-navy-500">
            Define qué puede hacer cada rol sobre cada tipo de objeto.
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

      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border-light text-left text-navy-500">
              <th className="py-2.5 px-3 font-medium">Rol</th>
              {(Object.keys(objectLabels) as ObjectType[]).map((o) => (
                <th key={o} className="py-2.5 px-3 font-medium">{objectLabels[o]}</th>
              ))}
              <th className="py-2.5 px-3 font-medium">Administrar equipo</th>
              <th className="py-2.5 px-3 font-medium">Exportar</th>
            </tr>
          </thead>
          <tbody>
            {roles.map((role) => (
              <tr key={role} className="border-b border-border-light last:border-0">
                <td className="py-2.5 px-3">
                  <p className="font-medium text-navy-700">{roleLabels[role]}</p>
                </td>
                {(Object.keys(objectLabels) as ObjectType[]).map((obj) => (
                  <td key={obj} className="py-2.5 px-3">
                    <Select
                      aria-label={`${roleLabels[role]}: ${objectLabels[obj]}`}
                      value={perms[role][obj as ObjectType]}
                      onChange={(v) => set(role, obj as keyof PermissionSet, v as never)}
                      options={permissionOptions}
                      disabled={!isSuperadmin}
                    />
                  </td>
                ))}
                <td className="py-2.5 px-3">
                  <button
                    type="button"
                    disabled={!isSuperadmin}
                    onClick={() => set(role, 'canManageTeam', !perms[role].canManageTeam as never)}
                  >
                    <Badge tone={perms[role].canManageTeam ? 'success' : 'neutral'}>
                      {perms[role].canManageTeam ? 'Permitido' : 'Bloqueado'}
                    </Badge>
                  </button>
                </td>
                <td className="py-2.5 px-3">
                  <button
                    type="button"
                    disabled={!isSuperadmin}
                    onClick={() => set(role, 'canExport', !perms[role].canExport as never)}
                  >
                    <Badge tone={perms[role].canExport ? 'success' : 'neutral'}>
                      {perms[role].canExport ? 'Permitido' : 'Bloqueado'}
                    </Badge>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  )
}

export default Permissions

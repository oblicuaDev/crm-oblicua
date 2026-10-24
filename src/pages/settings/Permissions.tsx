import { useCrm } from '../../context/CrmContext'
import { Badge, Card, Select } from '../../components/ui'
import type { ObjectType, Permission, PermissionSet, Role } from '../../types'

const roleLabels: Record<Role, string> = {
  admin: 'Administrador',
  manager: 'Gerente',
  sales: 'Ventas',
}

const objectLabels: Record<ObjectType, string> = {
  contact: 'Contactos',
  company: 'Empresas',
  deal: 'Negocios',
}

const permissionOptions: { value: Permission; label: string }[] = [
  { value: 'none', label: 'Sin acceso' },
  { value: 'view', label: 'Ver' },
  { value: 'edit', label: 'Ver y editar' },
  { value: 'delete', label: 'Ver, editar y eliminar' },
]

function Permissions() {
  const { rolePermissions, setRolePermission, users } = useCrm()
  const roles = Object.keys(roleLabels) as Role[]

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-semibold text-navy-700">Permisos por rol</h2>
        <p className="text-sm text-navy-500">
          Define qué puede hacer cada rol sobre cada tipo de objeto.
        </p>
      </div>

      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border-light text-left text-navy-500">
              <th className="py-2.5 px-3 font-medium">Rol</th>
              {(Object.keys(objectLabels) as ObjectType[]).map((o) => (
                <th key={o} className="py-2.5 px-3 font-medium">
                  {objectLabels[o]}
                </th>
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
                  <p className="text-xs text-navy-500">
                    {users.filter((u) => u.role === role).length} usuarios
                  </p>
                </td>
                {(Object.keys(objectLabels) as ObjectType[]).map((obj) => (
                  <td key={obj} className="py-2.5 px-3">
                    <Select
                      value={rolePermissions[role][obj]}
                      onChange={(v) =>
                        setRolePermission(role, obj as keyof PermissionSet, v as never)
                      }
                      options={permissionOptions}
                    />
                  </td>
                ))}
                <td className="py-2.5 px-3">
                  <button
                    onClick={() =>
                      setRolePermission(
                        role,
                        'canManageTeam',
                        !rolePermissions[role].canManageTeam as never,
                      )
                    }
                  >
                    <Badge tone={rolePermissions[role].canManageTeam ? 'success' : 'neutral'}>
                      {rolePermissions[role].canManageTeam ? 'Permitido' : 'Bloqueado'}
                    </Badge>
                  </button>
                </td>
                <td className="py-2.5 px-3">
                  <button
                    onClick={() =>
                      setRolePermission(role, 'canExport', !rolePermissions[role].canExport as never)
                    }
                  >
                    <Badge tone={rolePermissions[role].canExport ? 'success' : 'neutral'}>
                      {rolePermissions[role].canExport ? 'Permitido' : 'Bloqueado'}
                    </Badge>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card className="p-4">
        <p className="font-semibold text-navy-700 mb-3">Permisos por usuario</p>
        <div className="space-y-2">
          {users.map((u) => (
            <div
              key={u.id}
              className="flex items-center gap-3 border border-border-light rounded-md p-2.5 text-sm"
            >
              <span className="font-medium text-navy-700 w-40">{u.name}</span>
              <span className="text-navy-500">{roleLabels[u.role]}</span>
              <div className="ml-auto flex gap-1.5">
                {(Object.keys(objectLabels) as ObjectType[]).map((obj) => (
                  <Badge
                    key={obj}
                    tone={rolePermissions[u.role][obj] === 'none' ? 'neutral' : 'info'}
                  >
                    {objectLabels[obj]}:{' '}
                    {permissionOptions.find((p) => p.value === rolePermissions[u.role][obj])?.label}
                  </Badge>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

export default Permissions

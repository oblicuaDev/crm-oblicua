import { useEffect, useState } from 'react'
import { useAuth } from '../../context/useAuth'
import { Button, Card, Select, Skeleton } from '../../components/ui'
import { useToast } from '../../context/ToastContext'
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
      <th scope="row" className="py-2.5 px-3 text-left text-navy-700 font-medium text-sm">{label}</th>
      <td className="py-2.5 px-3">
        <Select
          aria-label={`${label}: ver`}
          value={perm.viewScope}
          onChange={(v) => onChange({ viewScope: v as ScopeLevel })}
          options={scopeOptions}
          disabled={disabled}
          className="w-full"
        />
      </td>
      <td className="py-2.5 px-3 text-center">
        <input
          type="checkbox"
          disabled={disabled}
          aria-label={`${label}: crear`}
          checked={perm.canCreate}
          onChange={(e) => onChange({ canCreate: e.target.checked })}
          className="h-4 w-4 pointer-coarse:h-5 pointer-coarse:w-5 accent-link-500"
        />
      </td>
      <td className="py-2.5 px-3">
        <Select
          aria-label={`${label}: editar`}
          value={perm.editScope}
          onChange={(v) => onChange({ editScope: v as ScopeLevel })}
          options={scopeOptions}
          disabled={disabled}
          className="w-full"
        />
      </td>
      <td className="py-2.5 px-3">
        <Select
          aria-label={`${label}: eliminar`}
          value={perm.deleteScope}
          onChange={(v) => onChange({ deleteScope: v as ScopeLevel })}
          options={scopeOptions}
          disabled={disabled}
          className="w-full"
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
      <div className="px-4 py-3 border-b border-border-light bg-canvas flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 className="font-semibold text-navy-700">{roleLabels[role]}</h3>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-navy-700">
          <label className="flex items-center gap-1.5 select-none">
            <input
              type="checkbox"
              disabled={disabled}
              checked={perm.canManageTeam}
              onChange={(e) => onChange({ canManageTeam: e.target.checked })}
              className="h-4 w-4 pointer-coarse:h-5 pointer-coarse:w-5 accent-link-500"
            />
            Administrar equipo
          </label>
          <label className="flex items-center gap-1.5 select-none">
            <input
              type="checkbox"
              disabled={disabled}
              checked={perm.canExport}
              onChange={(e) => onChange({ canExport: e.target.checked })}
              className="h-4 w-4 pointer-coarse:h-5 pointer-coarse:w-5 accent-link-500"
            />
            Exportar datos
          </label>
          <label className="flex items-center gap-1.5 select-none" title="Editar, anular y registrar o revertir el pago de facturas ya creadas">
            <input
              type="checkbox"
              disabled={disabled}
              checked={perm.canManageInvoices}
              onChange={(e) => onChange({ canManageInvoices: e.target.checked })}
              className="h-4 w-4 pointer-coarse:h-5 pointer-coarse:w-5 accent-link-500"
            />
            Gestionar facturas
          </label>
        </div>
      </div>
      {/* Solo se desplaza en pantallas angostas; en escritorio la tabla cabe completa. */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] table-fixed text-sm">
          <colgroup><col className="w-28" /><col /><col className="w-16" /><col /><col /></colgroup>
          <thead>
            <tr className="border-b border-border-light text-left text-navy-500 text-xs">
              <th scope="col" className="py-2 px-3 font-medium">Módulo</th>
              <th scope="col" className="py-2 px-3 font-medium">Ver</th>
              <th scope="col" className="py-2 px-3 font-medium text-center">Crear</th>
              <th scope="col" className="py-2 px-3 font-medium">Editar</th>
              <th scope="col" className="py-2 px-3 font-medium">Eliminar</th>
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
  const toast = useToast()

  // Solo se carga al abrir la pantalla: loading ya empieza en true.
  useEffect(() => {
    let cancelled = false
    fetchRolePermissions()
      .then((loaded) => { if (!cancelled) setPerms(loaded) })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : 'No se pudieron cargar los permisos.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  function update(role: Role, patch: Partial<PermissionSet>) {
    setPerms((prev) => ({ ...prev, [role]: { ...prev[role], ...patch } }))
    setDirty(true)
  }

  async function handleSave() {
    setSaving(true)
    setError('')
    try {
      await saveRolePermissions(perms)
      setDirty(false)
      toast.success('Permisos guardados')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron guardar los permisos.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div role="status" aria-label="Cargando permisos" className="space-y-5 max-w-4xl">
    <Skeleton className="h-5 w-48" />
    {[0, 1, 2].map((i) => <Skeleton key={i} className="h-52 w-full rounded-lg" />)}
  </div>

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold text-navy-700">Permisos por rol</h2>
          <p className="text-sm text-navy-500 mt-0.5">
            Define qué puede hacer cada rol: qué ve, si puede crear, editar (todos o solo los propios) y eliminar.
            {!isSuperadmin && ' Solo el superadministrador puede editarlos.'}
          </p>
        </div>
        {isSuperadmin && (
          <div className="flex items-center gap-3 shrink-0">
            {dirty && <span className="text-sm text-navy-500">Cambios sin guardar</span>}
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
        <span><strong className="font-semibold text-navy-700">Ver:</strong> quién puede ver los registros</span>
        <span><strong className="font-semibold text-navy-700">Crear:</strong> si puede agregar nuevos</span>
        <span><strong className="font-semibold text-navy-700">Editar:</strong> todos los registros o solo los propios</span>
        <span><strong className="font-semibold text-navy-700">Eliminar:</strong> todos los registros o solo los propios</span>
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

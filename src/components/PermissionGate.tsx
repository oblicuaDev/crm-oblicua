import { Navigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { useAuth } from '../context/AuthContext'
import type { ObjectType } from '../types'

/**
 * Protege una ruta según el permiso del rol del usuario.
 * Si el usuario no tiene acceso (permiso 'none'), lo redirige al inicio.
 * Superadmin y admin siempre tienen acceso.
 */
export default function PermissionGate({
  object,
  children,
}: {
  object: ObjectType
  children: React.ReactNode
}) {
  const { rolePermissions } = useCrm()
  const { profile } = useAuth()

  const role = profile?.role
  if (!role || role === 'superadmin' || role === 'admin') return <>{children}</>

  const perm = rolePermissions[role as 'manager' | 'sales']?.[object]
  if (!perm || perm.viewScope === 'none') return <Navigate to="/" replace />

  return <>{children}</>
}

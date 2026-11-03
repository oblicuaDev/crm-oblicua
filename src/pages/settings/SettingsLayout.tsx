import { Suspense } from 'react'
import { NavLink, Outlet, Navigate } from 'react-router-dom'
import { PageLoading } from '../../layouts/AppLayout'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/useAuth'
import { useCrm } from '../../context/CrmContext'

// adminOnly: solo admin/superadmin  |  teamOnly: admin o canManageTeam
const allTabs = [
  { to: '/settings/profile',      label: 'Perfil personal',     adminOnly: false, teamOnly: false },
  { to: '/settings/team',         label: 'Equipo',              adminOnly: false, teamOnly: true  },
  { to: '/settings/permissions',  label: 'Permisos',            adminOnly: false, teamOnly: true  },
  { to: '/settings/fields',       label: 'Campos',              adminOnly: true,  teamOnly: false },
  { to: '/settings/pipelines',    label: 'Pipelines',           adminOnly: true,  teamOnly: false },
  { to: '/settings/products',     label: 'Productos',           adminOnly: true,  teamOnly: false },
  { to: '/settings/objects',      label: 'Objetos',             adminOnly: true,  teamOnly: false },
  { to: '/settings/locations',    label: 'Sedes',               adminOnly: true,  teamOnly: false },
  { to: '/settings/general',      label: 'Información general', adminOnly: true,  teamOnly: false },
  { to: '/settings/branding',     label: 'Marca',               adminOnly: true,  teamOnly: false },
  { to: '/settings/integrations', label: 'Integraciones',       adminOnly: false, teamOnly: false },
  { to: '/settings/webhooks',     label: 'Webhooks y API',      adminOnly: true,  teamOnly: false },
  { to: '/settings/audit',        label: 'Auditoría',           adminOnly: true,  teamOnly: false },
]

function SettingsLayout() {
  const { profile } = useAuth()
  const { effectivePermissions } = useCrm()
  const isAdmin = profile?.role === 'superadmin' || profile?.role === 'admin'
  const canManageTeam = isAdmin || effectivePermissions.canManageTeam
  const tabs = allTabs.filter((t) => {
    if (!t.adminOnly && !t.teamOnly) return true
    if (t.teamOnly) return canManageTeam
    return isAdmin
  })

  return (
    <div className="p-4 sm:p-6 max-w-[1500px] mx-auto">
      <Link to="/" className="text-sm text-link-500 hover:text-link-600 mb-3 inline-block">
        ← Volver al CRM
      </Link>
      <h1 className="text-xl font-semibold text-navy-700 mb-4">Configuración</h1>

      <div className="grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-4 md:gap-6 items-start">
        {/* En pantallas pequeñas las secciones van en una fila que se desplaza. */}
        <nav className="flex md:block gap-1 md:space-y-1 overflow-x-auto -mx-4 px-4 sm:-mx-6 sm:px-6 md:mx-0 md:px-0">
          {tabs.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              className={({ isActive }) =>
                `block shrink-0 whitespace-nowrap rounded-md px-3 py-2 text-sm transition-colors ${
                  isActive
                    ? 'bg-card border border-border-light text-navy-700 font-medium'
                    : 'border border-transparent text-navy-500 hover:text-navy-700'
                }`
              }
            >
              {t.label}
            </NavLink>
          ))}
        </nav>
        <div className="min-w-0">
          <Suspense fallback={<PageLoading />}>
            <Outlet />
          </Suspense>
        </div>
      </div>
    </div>
  )
}

/** Protege rutas de configuración que solo pueden ver admins. */
export function AdminOnlyRoute({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'superadmin' || profile?.role === 'admin'
  if (!isAdmin) return <Navigate to="/settings/profile" replace />
  return <>{children}</>
}

/** Protege las rutas Equipo y Permisos: accesibles a admin o a quien tenga canManageTeam. */
export function ManageTeamRoute({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth()
  const { effectivePermissions } = useCrm()
  const isAdmin = profile?.role === 'superadmin' || profile?.role === 'admin'
  if (!isAdmin && !effectivePermissions.canManageTeam) return <Navigate to="/settings/profile" replace />
  return <>{children}</>
}

export default SettingsLayout

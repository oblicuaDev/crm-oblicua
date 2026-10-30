import { NavLink, Outlet, Navigate } from 'react-router-dom'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'

const allTabs = [
  { to: '/settings/profile',      label: 'Perfil personal', adminOnly: false },
  { to: '/settings/team',         label: 'Equipo',          adminOnly: true  },
  { to: '/settings/permissions',  label: 'Permisos',        adminOnly: true  },
  { to: '/settings/fields',       label: 'Campos',          adminOnly: true  },
  { to: '/settings/pipelines',    label: 'Pipelines',       adminOnly: true  },
  { to: '/settings/products',     label: 'Productos',       adminOnly: true  },
  { to: '/settings/branding',     label: 'Marca',           adminOnly: true  },
  { to: '/settings/integrations', label: 'Integraciones',   adminOnly: false },
  { to: '/settings/webhooks',     label: 'Webhooks y API',  adminOnly: true  },
  { to: '/settings/audit',        label: 'Auditoría',       adminOnly: true  },
]

function SettingsLayout() {
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'superadmin' || profile?.role === 'admin'
  const tabs = allTabs.filter((t) => !t.adminOnly || isAdmin)

  return (
    <div className="p-6">
      <Link to="/" className="text-sm text-link-500 hover:text-link-600 mb-3 inline-block">
        ← Volver al CRM
      </Link>
      <h1 className="text-xl font-semibold text-navy-700 mb-4">Configuración</h1>

      <div className="grid grid-cols-[220px_minmax(0,1fr)] gap-6 items-start">
        <nav className="space-y-1">
          {tabs.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              className={({ isActive }) =>
                `block rounded-md px-3 py-2 text-sm transition-colors ${
                  isActive
                    ? 'bg-white border border-border-light text-navy-700 font-medium'
                    : 'text-navy-500 hover:text-navy-700'
                }`
              }
            >
              {t.label}
            </NavLink>
          ))}
        </nav>
        <div>
          <Outlet />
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

export default SettingsLayout

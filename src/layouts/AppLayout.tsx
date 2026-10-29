import { useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { Avatar } from '../components/ui'
import GlobalSearch from '../components/GlobalSearch'
import QuickCreate from '../components/QuickCreate'
import { useAuth } from '../context/AuthContext'

const allNavItems = [
  { to: '/', label: 'Inicio', end: true, icon: HomeIcon, permission: null },
  { to: '/contacts', label: 'Contactos', icon: ContactsIcon, permission: 'contact' as const },
  { to: '/companies', label: 'Empresas', icon: CompaniesIcon, permission: 'company' as const },
  { to: '/deals', label: 'Negocios', icon: DealsIcon, permission: 'deal' as const },
  { to: '/quotes', label: 'Cotizaciones', icon: QuotesIcon, permission: null },
  { to: '/invoices', label: 'Facturas', icon: InvoicesIcon, permission: null },
  { to: '/tasks', label: 'Tareas', icon: TasksIcon, permission: null },
  { to: '/reports', label: 'Informes', icon: ReportsIcon, permission: null },
]

function AppLayout() {
  const { currentUser, logout, rolePermissions } = useCrm()
  const { organization, profile } = useAuth()

  // Superadmin y admin ven todo. Los demás solo ven lo que su rol permite.
  const role = profile?.role
  const navItems = allNavItems.filter((item) => {
    if (!item.permission) return true
    if (!role || role === 'superadmin' || role === 'admin') return true
    const perm = rolePermissions[role as 'manager' | 'sales']?.[item.permission]
    return perm && perm !== 'none'
  })
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  // Preferencia por navegador: el menú arranca desplegado.
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('crm-sidebar-collapsed') === '1' } catch { return false }
  })
  function toggleCollapsed() {
    setCollapsed((value) => {
      try { localStorage.setItem('crm-sidebar-collapsed', value ? '0' : '1') } catch { /* sin almacenamiento */ }
      return !value
    })
  }

  return (
    <div className="flex h-screen bg-white text-navy-700 font-sans">
      <aside
        className={`shrink-0 bg-chrome text-white border-r border-chrome-dark flex flex-col py-4 gap-1 transition-[width] duration-200 ease-out motion-reduce:transition-none ${collapsed ? 'w-16' : 'w-56'}`}
      >
        <Link
          to="/"
          className={`flex items-center gap-2.5 mb-4 h-8 ${collapsed ? 'justify-center' : 'px-4'}`}
        >
          <img src="/oblicua-isotipo.png" alt="Oblicua" className="w-8 h-8 shrink-0 object-contain" />
        </Link>
        <nav className={`flex-1 flex flex-col gap-1 ${collapsed ? 'items-center' : 'px-3'}`}>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex items-center h-11 rounded-md transition-colors ${
                  collapsed ? 'justify-center w-11' : 'gap-3 px-3 w-full'
                } ${
                  isActive
                    ? 'bg-chrome-dark text-white'
                    : 'text-white/80 hover:bg-chrome-dark hover:text-white'
                }`
              }
              title={collapsed ? item.label : undefined}
            >
              <item.icon className="w-5 h-5 shrink-0" />
              {!collapsed && <span className="text-sm font-medium truncate">{item.label}</span>}
            </NavLink>
          ))}
        </nav>
        <div className={collapsed ? 'flex justify-center' : 'px-3'}>
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expandir menú' : 'Replegar menú'}
            title={collapsed ? 'Expandir menú' : 'Replegar menú'}
            className={`flex items-center h-10 rounded-full text-white/80 hover:bg-chrome-dark hover:text-white transition-colors ${collapsed ? 'justify-center w-10' : 'gap-3 px-3 w-full'}`}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={`w-5 h-5 shrink-0 transition-transform ${collapsed ? 'rotate-180' : ''}`}>
              <path d="m15 6-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {!collapsed && <span className="text-sm">Replegar menú</span>}
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-14 border-b border-chrome-dark bg-chrome text-white flex items-center gap-4 px-5 shrink-0">
          <GlobalSearch />
          <QuickCreate />

          <div className="ml-auto flex items-center gap-2">
            <NavLink
              to="/settings/profile"
              className={({ isActive }) =>
                `w-9 h-9 rounded-md flex items-center justify-center transition-colors ${
                  isActive ? 'bg-chrome-dark text-white' : 'text-white/85 hover:bg-chrome-dark hover:text-white'
                }`
              }
              title="Configuración"
            >
              <GearIcon className="w-5 h-5" />
            </NavLink>

            <div className="relative min-w-0">
              <button onClick={() => setMenuOpen((v) => !v)} aria-haspopup="menu" aria-expanded={menuOpen} title={organization?.name}
                className="flex items-center gap-2 min-w-0 rounded-full pl-1 pr-3 py-1 hover:bg-chrome-dark transition-colors">
                <Avatar initials={currentUser.initials} size="md" />
                <span className="text-sm font-medium text-white truncate max-w-40">{organization?.name}</span>
                <span aria-hidden="true" className={`text-xs text-white/80 transition-transform ${menuOpen ? 'rotate-180' : ''}`}>▾</span>
              </button>
              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                  <div role="menu" className="absolute right-0 top-11 z-20 w-56 bg-white border border-border-light rounded-lg shadow-lg py-1">
                    <div className="px-3 py-2 border-b border-border-light">
                      <p className="text-sm font-medium text-navy-700 truncate">{currentUser.name}</p>
                      <p className="text-xs text-navy-500 truncate">{currentUser.email}</p>
                    </div>
                    <button
                      role="menuitem"
                      onClick={async () => {
                        try {
                          await logout()
                          navigate('/login')
                        } catch {
                          setLogoutError('No se pudo cerrar sesión. Inténtalo de nuevo.')
                        }
                      }}
                      className="w-full text-left px-3 py-2 text-sm text-danger-500 hover:bg-canvas"
                    >
                      Cerrar sesión
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>
        {logoutError && <p role="alert" className="px-5 py-2 text-sm text-danger-500">{logoutError}</p>}

        <main className="flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

function HomeIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...props}>
      <path d="M3 11.5 12 4l9 7.5" strokeLinecap="round" strokeLinejoin="round" />
      <path
        d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ContactsIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...props}>
      <circle cx="12" cy="8" r="3.2" />
      <path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" strokeLinecap="round" />
    </svg>
  )
}

function CompaniesIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...props}>
      <rect x="4" y="9" width="7" height="11" rx="1" />
      <rect x="13" y="4" width="7" height="16" rx="1" />
      <path d="M7 12h1M7 15h1M16 8h1M16 11h1M16 14h1" strokeLinecap="round" />
    </svg>
  )
}

function DealsIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...props}>
      <path d="M4 6h16l-6 7v6l-4-2v-4L4 6Z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function QuotesIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...props}>
      <path d="M6 3h9l4 4v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" strokeLinejoin="round" />
      <path d="M14 3v5h5M9 13h6M9 17h4" strokeLinecap="round" />
    </svg>
  )
}

function InvoicesIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...props}>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" strokeLinejoin="round" />
      <path d="M9 8h6M9 12h6M9 16h3" strokeLinecap="round" />
    </svg>
  )
}

function ReportsIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...props}>
      <path d="M4 20h16" strokeLinecap="round" />
      <path d="M7 16v-5M12 16V6M17 16v-8" strokeLinecap="round" />
    </svg>
  )
}

function TasksIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...props}>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="m8 12 2.5 2.5L16 9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function GearIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z" />
    </svg>
  )
}

export default AppLayout

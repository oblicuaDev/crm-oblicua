import { useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { Avatar } from '../components/ui'
import GlobalSearch from '../components/GlobalSearch'
import QuickCreate from '../components/QuickCreate'
import { useAuth } from '../context/AuthContext'
import OrganizationLogo from '../components/OrganizationLogo'

const navItems = [
  { to: '/', label: 'Inicio', end: true, icon: HomeIcon },
  { to: '/contacts', label: 'Contactos', icon: ContactsIcon },
  { to: '/companies', label: 'Empresas', icon: CompaniesIcon },
  { to: '/deals', label: 'Negocios', icon: DealsIcon },
  { to: '/quotes', label: 'Cotizaciones', icon: QuotesIcon },
  { to: '/tasks', label: 'Tareas', icon: TasksIcon },
]

function AppLayout() {
  const { currentUser, logout } = useCrm()
  const { organization, profile } = useAuth()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [logoutError, setLogoutError] = useState('')

  return (
    <div className="flex h-screen bg-canvas text-navy-700 font-sans">
      <aside className="w-16 shrink-0 bg-navy-900 flex flex-col items-center py-4 gap-1">
        <Link
          to="/"
          className="w-8 h-8 rounded bg-orange-500 flex items-center justify-center text-white font-bold text-sm mb-4"
        >
          O
        </Link>
        <nav className="flex-1 flex flex-col items-center gap-1 w-full">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex items-center justify-center w-11 h-11 rounded-md transition-colors ${
                  isActive
                    ? 'bg-navy-800 text-orange-500'
                    : 'text-navy-300 hover:bg-navy-800 hover:text-white'
                }`
              }
              title={item.label}
            >
              <item.icon className="w-5 h-5" />
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-14 border-b border-border-light bg-white flex items-center gap-4 px-5 shrink-0">
          <OrganizationLogo />
          <span className="text-sm font-medium text-navy-700 truncate max-w-44" title={organization?.name}>{organization?.name}</span>
          <GlobalSearch />
          <QuickCreate />

          <div className="ml-auto flex items-center gap-2">
            <NavLink
              to="/settings/profile"
              className={({ isActive }) =>
                `w-9 h-9 rounded-md flex items-center justify-center transition-colors ${
                  isActive ? 'bg-canvas text-navy-700' : 'text-navy-500 hover:bg-canvas'
                }`
              }
              title="Configuración"
            >
              <GearIcon className="w-5 h-5" />
            </NavLink>

            <div className="relative">
              <button onClick={() => setMenuOpen((v) => !v)} className="flex items-center gap-2">
                <Avatar initials={currentUser.initials} size="md" />
              </button>
              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 top-10 z-20 w-52 bg-white border border-border-light rounded-lg shadow-lg py-1">
                    <div className="px-3 py-2 border-b border-border-light">
                      <p className="text-sm font-medium text-navy-700">{currentUser.name}</p>
                      <p className="text-xs text-navy-500">{currentUser.email}</p>
                      <p className="text-xs text-navy-500">{profile?.role === 'superadmin' ? 'Superadministrador' : profile?.role}</p>
                    </div>
                    <Link
                      to="/settings/profile"
                      onClick={() => setMenuOpen(false)}
                      className="block px-3 py-2 text-sm text-navy-700 hover:bg-canvas"
                    >
                      Perfil personal
                    </Link>
                    <Link
                      to="/settings/team"
                      onClick={() => setMenuOpen(false)}
                      className="block px-3 py-2 text-sm text-navy-700 hover:bg-canvas"
                    >
                      Administrar equipo
                    </Link>
                    <button
                      onClick={async () => {
                        try {
                          await logout()
                          navigate('/login')
                        } catch {
                          setLogoutError('No se pudo cerrar sesión. Inténtalo de nuevo.')
                        }
                      }}
                      className="w-full text-left px-3 py-2 text-sm text-orange-600 hover:bg-canvas"
                    >
                      Cerrar sesión
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>
        {logoutError && <p role="alert" className="px-5 py-2 text-sm text-orange-600">{logoutError}</p>}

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

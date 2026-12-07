import { Suspense, useEffect, useState, useSyncExternalStore } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { readCookie, writeCookie } from '../lib/cookies'
import { Avatar, Menu, MenuItem } from '../components/ui'
import GlobalSearch from '../components/GlobalSearch'
import NotificationBell from '../components/NotificationBell'
import QuickCreate from '../components/QuickCreate'
import { useAuth } from '../context/useAuth'
import { useInstallPrompt } from '../lib/pwa'
import { LOGO_MENU, brand } from '../lib/brand'
import { setTheme, useTheme } from '../lib/theme'

// Desde md (768px) la barra lateral queda fija; por debajo es un panel que se abre con ☰.
const desktopQuery = '(min-width: 768px)'
function useIsDesktop() {
  return useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia(desktopQuery)
      media.addEventListener('change', listener)
      return () => media.removeEventListener('change', listener)
    },
    () => window.matchMedia(desktopQuery).matches,
  )
}

const SIDEBAR_COOKIE = 'crm-sidebar-collapsed'

/** Preferencia guardada en la cookie; adopta la que ya estaba en este navegador. */
function readSidebarCollapsed() {
  const saved = readCookie(SIDEBAR_COOKIE)
  if (saved) return saved === '1'
  try {
    const previous = localStorage.getItem(SIDEBAR_COOKIE) === '1'
    writeCookie(SIDEBAR_COOKIE, previous ? '1' : '0')
    return previous
  } catch { return false }
}

const allNavItems = [
  { to: '/', label: 'Inicio', end: true, icon: HomeIcon, permission: null },
  { to: '/contacts', label: 'Contactos', icon: ContactsIcon, permission: 'contact' as const },
  { to: '/companies', label: 'Empresas', icon: CompaniesIcon, permission: 'company' as const },
  { to: '/deals', label: 'Negocios', icon: DealsIcon, permission: 'deal' as const },
  { to: '/quotes', label: 'Cotizaciones', icon: QuotesIcon, permission: null },
  { to: '/invoices', label: 'Facturas', icon: InvoicesIcon, permission: null },
  { to: '/egresos', label: 'Egresos', icon: OutflowsIcon, permission: null },
  { to: '/tasks', label: 'Tareas', icon: TasksIcon, permission: null },
  { to: '/reports', label: 'Informes', icon: ReportsIcon, permission: null },
]

function AppLayout() {
  const { currentUser, logout, effectivePermissions } = useCrm()
  const { organization, profile } = useAuth()

  const role = profile?.role
  const navItems = allNavItems.filter((item) => {
    if (!item.permission) return true
    if (!role || role === 'superadmin' || role === 'admin') return true
    const perm = effectivePermissions[item.permission]
    return perm && perm.viewScope !== 'none'
  })
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const install = useInstallPrompt()
  const theme = useTheme()
  const isDesktop = useIsDesktop()
  const [menuOpen, setMenuOpen] = useState(false)
  // Panel de navegación en pantallas pequeñas: se cierra al cambiar de página.
  const [navOpen, setNavOpen] = useState(false)
  const [navPath, setNavPath] = useState(pathname)
  if (navPath !== pathname) { setNavPath(pathname); setNavOpen(false) }
  useEffect(() => {
    if (!navOpen) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setNavOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navOpen])
  const [logoutError, setLogoutError] = useState('')
  // Preferencia por navegador: el menú arranca desplegado.
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed)
  function toggleCollapsed() {
    const next = !collapsed
    setCollapsed(next)
    writeCookie(SIDEBAR_COOKIE, next ? '1' : '0')
  }

  // El menú replegado solo aplica a la barra fija; el panel móvil siempre muestra los nombres.
  const compact = collapsed && isDesktop

  return (
    <div className="flex h-dvh bg-surface text-navy-700 font-sans print:block print:h-auto print:bg-white">
      {navOpen && <div className="fixed inset-0 z-40 bg-navy-900/40 md:hidden" onClick={() => setNavOpen(false)} />}
      <aside
        id="app-nav"
        className={`print:hidden fixed inset-y-0 left-0 z-50 w-64 md:static md:z-auto md:shrink-0 bg-sidebar text-sidebar-text border-r border-sidebar-hover flex flex-col pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] gap-1 transition-[translate,width] duration-200 ease-out motion-reduce:transition-none md:translate-x-0 ${navOpen ? 'translate-x-0' : '-translate-x-full'} ${collapsed ? 'md:w-16' : 'md:w-56'}`}
      >
        <Link
          to="/"
          className={`flex items-center gap-2.5 mb-4 h-8 ${compact ? 'justify-center' : 'px-4'}`}
        >
          <img src={LOGO_MENU} alt={brand.company} width={32} height={32} className="w-8 h-8 shrink-0 object-contain" />
        </Link>
        <nav className={`flex-1 flex flex-col gap-1 ${compact ? 'items-center' : 'px-3'}`}>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex items-center h-11 rounded-md transition-colors ${
                  compact ? 'justify-center w-11' : 'gap-3 px-3 w-full'
                } ${
                  isActive
                    ? 'bg-sidebar-active text-sidebar-active-text'
                    : 'text-sidebar-text/80 hover:bg-sidebar-hover hover:text-sidebar-text'
                }`
              }
              title={compact ? item.label : undefined}
            >
              <item.icon className="w-5 h-5 shrink-0" />
              {!compact && <span className="text-sm font-medium truncate">{item.label}</span>}
            </NavLink>
          ))}
        </nav>
        <div className={collapsed ? 'hidden md:flex justify-center' : 'hidden md:block px-3'}>
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expandir menú' : 'Replegar menú'}
            title={collapsed ? 'Expandir menú' : 'Replegar menú'}
            className={`flex items-center h-10 rounded-full text-sidebar-text/80 hover:bg-sidebar-hover hover:text-sidebar-text transition-colors ${collapsed ? 'justify-center w-10' : 'gap-3 px-3 w-full'}`}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={`w-5 h-5 shrink-0 transition-transform ${collapsed ? 'rotate-180' : ''}`}>
              <path d="m15 6-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {!collapsed && <span className="text-sm">Replegar menú</span>}
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col overflow-hidden print:block print:overflow-visible">
        <header className="print:hidden h-[calc(3.5rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] border-b border-header-border bg-header text-header-text flex items-center gap-2 sm:gap-4 px-3 sm:px-5 shrink-0">
          <button
            type="button"
            onClick={() => setNavOpen(true)}
            aria-label="Abrir menú"
            aria-controls="app-nav"
            aria-expanded={navOpen}
            className="md:hidden w-9 h-9 shrink-0 rounded-md flex items-center justify-center text-header-text/80 hover:bg-header-hover hover:text-header-text"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5">
              <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
            </svg>
          </button>
          <GlobalSearch />
          <QuickCreate />

          <div className="ml-auto flex items-center gap-1 sm:gap-2 shrink-0">
            <NotificationBell />
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? 'Usar modo claro' : 'Usar modo oscuro'}
              title={theme === 'dark' ? 'Usar modo claro' : 'Usar modo oscuro'}
              className="w-9 h-9 rounded-md flex items-center justify-center text-header-text/80 hover:bg-header-hover hover:text-header-text transition-colors"
            >
              {theme === 'dark' ? <SunIcon className="w-5 h-5" /> : <MoonIcon className="w-5 h-5" />}
            </button>
            <NavLink
              to="/settings/profile"
              className={({ isActive }) =>
                `w-9 h-9 rounded-md flex items-center justify-center transition-colors ${
                  isActive ? 'bg-header-hover text-header-text' : 'text-header-text/80 hover:bg-header-hover hover:text-header-text'
                }`
              }
              title="Configuración"
              aria-label="Configuración"
            >
              <GearIcon className="w-5 h-5" />
            </NavLink>

            <div className="relative min-w-0">
              <button type="button" onClick={() => setMenuOpen((v) => !v)} aria-haspopup="menu" aria-expanded={menuOpen} title={organization?.name} aria-label={`Menú de ${currentUser.name}`}
                className="flex items-center gap-2 min-w-0 rounded-full p-1 sm:pr-3 hover:bg-header-hover transition-colors">
                <Avatar initials={currentUser.initials} size="md" />
                <span className="hidden sm:inline text-sm font-medium text-header-text truncate max-w-40">{organization?.name}</span>
                <span aria-hidden="true" className={`hidden sm:inline text-xs text-header-text/70 transition-transform ${menuOpen ? 'rotate-180' : ''}`}>▾</span>
              </button>
              <Menu open={menuOpen} onClose={() => setMenuOpen(false)} className="right-0 top-11 w-56">
                <div className="px-3 py-2 border-b border-border-light">
                  <p className="text-sm font-medium text-navy-700 truncate">{currentUser.name}</p>
                  <p className="text-xs text-navy-500 truncate">{currentUser.email}</p>
                  <p className="sm:hidden text-xs text-navy-500 truncate mt-1">{organization?.name}</p>
                </div>
                <MenuItem onClick={() => { setMenuOpen(false); navigate('/settings/profile') }}>Perfil y configuración</MenuItem>
                {install && <MenuItem onClick={() => { setMenuOpen(false); void install() }}>Instalar aplicación</MenuItem>}
                <MenuItem
                  tone="danger"
                  onClick={async () => {
                    try {
                      await logout()
                      navigate('/login')
                    } catch {
                      setLogoutError('No se pudo cerrar sesión. Inténtalo de nuevo.')
                    }
                  }}
                >
                  Cerrar sesión
                </MenuItem>
              </Menu>
            </div>
          </div>
        </header>
        {logoutError && <p role="alert" className="px-5 py-2 text-sm text-danger-500">{logoutError}</p>}

        <main className="flex-1 overflow-y-auto print:overflow-visible pb-[env(safe-area-inset-bottom)]">
          {/* Cada pantalla se descarga aparte (ProtectedApp): menú y barra quedan fijos mientras llega. */}
          <Suspense fallback={<PageLoading />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}

/** Aviso mientras se descarga una pantalla; aparece con retraso para no parpadear en cargas rápidas. */
export function PageLoading() {
  return <p role="status" className="p-6 text-sm text-navy-500 animate-[fade-in_0.2s_ease-out_0.3s_both]">Cargando…</p>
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

function OutflowsIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...props}>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M12 9v6m0 0-2.5-2.5M12 15l2.5-2.5" strokeLinecap="round" strokeLinejoin="round" />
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

function SunIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" strokeLinecap="round" />
    </svg>
  )
}

function MoonIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...props}>
      <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" strokeLinejoin="round" />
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

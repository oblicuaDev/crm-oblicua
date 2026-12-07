import { Suspense, lazy, useEffect, type ComponentType } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { CrmProvider } from '../context/CrmContext'
import { useAuth } from '../context/useAuth'
import AccountGate from '../components/AccountGate'
import PermissionGate from '../components/PermissionGate'
import AppLayout from './AppLayout'
import SettingsLayout, { AdminOnlyRoute, ManageTeamRoute } from '../pages/settings/SettingsLayout'

/*
 * Todo lo que requiere sesión vive en este módulo, que App carga aparte: el
 * inicio de sesión no descarga el CRM. Cada pantalla es además un archivo
 * propio; tras entrar se precargan en segundo plano para que navegar sea
 * inmediato (menos Informes, que trae la librería de gráficas).
 */
type Loader = () => Promise<{ default: ComponentType }>
const preloads: Loader[] = []
function page(load: Loader, { preload = true } = {}) {
  if (preload) preloads.push(load)
  return lazy(load)
}

const Dashboard = page(() => import('../pages/Dashboard'))
const Contacts = page(() => import('../pages/Contacts'))
const Companies = page(() => import('../pages/Companies'))
const Deals = page(() => import('../pages/Deals'))
const Tasks = page(() => import('../pages/Tasks'))
const ContactDetail = page(() => import('../pages/records/ContactDetail'))
const CompanyDetail = page(() => import('../pages/records/CompanyDetail'))
const DealDetail = page(() => import('../pages/records/DealDetail'))
const Quotes = page(() => import('../pages/quotes/Quotes'))
const QuoteEditor = page(() => import('../pages/quotes/QuoteEditor'))
const QuoteDetail = page(() => import('../pages/quotes/QuoteDetail'))
const Invoices = page(() => import('../pages/invoices/Invoices'))
const InvoiceEditor = page(() => import('../pages/invoices/InvoiceEditor'))
const InvoiceDetail = page(() => import('../pages/invoices/InvoiceDetail'))
const InvoiceDocumentPage = page(() => import('../pages/invoices/InvoiceDocumentPage'))
const Reports = page(() => import('../pages/reports/Reports'), { preload: false })
const CashReport = page(() => import('../pages/reports/CashReport'))
const CashOutflows = page(() => import('../pages/cash/CashOutflows'))
const Profile = page(() => import('../pages/settings/Profile'))
const Team = page(() => import('../pages/settings/Team'))
const Permissions = page(() => import('../pages/settings/Permissions'))
const Fields = page(() => import('../pages/settings/Fields'))
const Pipelines = page(() => import('../pages/settings/Pipelines'))
const Products = page(() => import('../pages/settings/Products'))
const Webhooks = page(() => import('../pages/settings/Webhooks'))
const Integrations = page(() => import('../pages/settings/Integrations'))
const Locations = page(() => import('../pages/settings/Locations'))
const Branding = page(() => import('../pages/settings/Branding'))
const Objects = page(() => import('../pages/settings/Objects'))
const GeneralInfo = page(() => import('../pages/settings/GeneralInfo'))
const Audit = page(() => import('../pages/settings/Audit'))

export default function ProtectedApp() {
  const { profile } = useAuth()

  useEffect(() => {
    // Precarga cuando el navegador está libre (Safari no tiene requestIdleCallback).
    const idle = window.requestIdleCallback ?? ((callback: () => void) => window.setTimeout(callback, 1500))
    const handle = idle(() => { for (const load of preloads) void load().catch(() => undefined) })
    return () => (window.cancelIdleCallback ?? window.clearTimeout)(handle)
  }, [])

  // Usuarios invitados que aún no completaron su perfil van a /join.
  if (profile?.is_pending) return <Navigate to="/join" replace />
  return <AccountGate><CrmProvider key={profile?.id}><Routes>
    {/* Sin el menú ni la barra de la app, para imprimirlo limpio. */}
    <Route path="/invoices/:id/document" element={<Suspense fallback={null}><InvoiceDocumentPage /></Suspense>} />
    <Route element={<AppLayout />}>
      <Route path="/" element={<Dashboard />} />
      <Route path="/contacts" element={<PermissionGate object="contact"><Contacts /></PermissionGate>} />
      <Route path="/contacts/:id" element={<PermissionGate object="contact"><ContactDetail /></PermissionGate>} />
      <Route path="/companies" element={<PermissionGate object="company"><Companies /></PermissionGate>} />
      <Route path="/companies/:id" element={<PermissionGate object="company"><CompanyDetail /></PermissionGate>} />
      <Route path="/deals" element={<PermissionGate object="deal"><Deals /></PermissionGate>} />
      <Route path="/deals/:id" element={<PermissionGate object="deal"><DealDetail /></PermissionGate>} />
      <Route path="/quotes" element={<Quotes />} />
      <Route path="/quotes/new" element={<QuoteEditor />} />
      <Route path="/quotes/:id" element={<QuoteDetail />} />
      <Route path="/quotes/:id/edit" element={<QuoteEditor />} />
      <Route path="/invoices" element={<Invoices />} />
      <Route path="/invoices/new" element={<InvoiceEditor />} />
      <Route path="/invoices/:id" element={<InvoiceDetail />} />
      <Route path="/invoices/:id/edit" element={<InvoiceEditor />} />
      <Route path="/tasks" element={<Tasks />} />
      <Route path="/reports" element={<Reports />} />
      <Route path="/reports/caja" element={<CashReport />} />
      <Route path="/egresos" element={<CashOutflows />} />
      <Route path="/settings" element={<SettingsLayout />}>
        <Route index element={<Navigate to="/settings/profile" replace />} />
        <Route path="profile" element={<Profile />} />
        <Route path="team" element={<ManageTeamRoute><Team /></ManageTeamRoute>} />
        <Route path="permissions" element={<ManageTeamRoute><Permissions /></ManageTeamRoute>} />
        <Route path="fields" element={<AdminOnlyRoute><Fields /></AdminOnlyRoute>} />
        <Route path="pipelines" element={<AdminOnlyRoute><Pipelines /></AdminOnlyRoute>} />
        <Route path="products" element={<AdminOnlyRoute><Products /></AdminOnlyRoute>} />
        <Route path="objects" element={<AdminOnlyRoute><Objects /></AdminOnlyRoute>} />
        <Route path="locations" element={<AdminOnlyRoute><Locations /></AdminOnlyRoute>} />
        <Route path="webhooks" element={<AdminOnlyRoute><Webhooks /></AdminOnlyRoute>} />
        <Route path="integrations" element={<Integrations />} />
        <Route path="branding" element={<AdminOnlyRoute><Branding /></AdminOnlyRoute>} />
        <Route path="general" element={<AdminOnlyRoute><GeneralInfo /></AdminOnlyRoute>} />
        <Route path="audit" element={<AdminOnlyRoute><Audit /></AdminOnlyRoute>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Route>
  </Routes></CrmProvider></AccountGate>
}

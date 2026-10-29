import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { CrmProvider } from './context/CrmContext'
import { AuthProvider, useAuth } from './context/AuthContext'
import { ToastProvider } from './context/ToastContext'
import AccountGate from './components/AccountGate'
import PageTitle from './components/PageTitle'
import Register from './pages/Register'
import Welcome from './pages/Welcome'
import ResetPassword from './pages/ResetPassword'
import AppLayout from './layouts/AppLayout'
import Login from './pages/Login'
import ForgotPassword from './pages/ForgotPassword'
import Dashboard from './pages/Dashboard'
import Contacts from './pages/Contacts'
import Companies from './pages/Companies'
import Deals from './pages/Deals'
import Tasks from './pages/Tasks'
import ContactDetail from './pages/records/ContactDetail'
import CompanyDetail from './pages/records/CompanyDetail'
import DealDetail from './pages/records/DealDetail'
import Quotes from './pages/quotes/Quotes'
import QuoteEditor from './pages/quotes/QuoteEditor'
import QuoteDetail from './pages/quotes/QuoteDetail'
import Invoices from './pages/invoices/Invoices'
import InvoiceEditor from './pages/invoices/InvoiceEditor'
import InvoiceDetail from './pages/invoices/InvoiceDetail'
import SettingsLayout, { AdminOnlyRoute } from './pages/settings/SettingsLayout'
import Team from './pages/settings/Team'
import Permissions from './pages/settings/Permissions'
import Fields from './pages/settings/Fields'
import Pipelines from './pages/settings/Pipelines'
import Products from './pages/settings/Products'
import Webhooks from './pages/settings/Webhooks'
import Profile from './pages/settings/Profile'
import Integrations from './pages/settings/Integrations'
import Join from './pages/Join'
import PermissionGate from './components/PermissionGate'

// Informes trae la librería de gráficas: se descarga solo al abrirlos.
const Reports = lazy(() => import('./pages/reports/Reports'))

function ProtectedRoutes() {
  const { profile } = useAuth()
  // Usuarios invitados que aún no completaron su perfil van a /join.
  if (profile?.is_pending) return <Navigate to="/join" replace />
  return <AccountGate><CrmProvider key={profile?.id}><AppLayout /></CrmProvider></AccountGate>
}

function App() {
  return (
    <AuthProvider>
      <ToastProvider>
      <PageTitle />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/welcome" element={<AccountGate><Welcome /></AccountGate>} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/join" element={<Join />} />

        <Route element={<ProtectedRoutes />}>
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
          <Route path="/reports" element={<Suspense fallback={<p className="p-6 text-sm text-navy-500">Cargando informes…</p>}><Reports /></Suspense>} />
          <Route path="/settings" element={<SettingsLayout />}>
            <Route index element={<Navigate to="/settings/profile" replace />} />
            <Route path="profile" element={<Profile />} />
            <Route path="team"        element={<AdminOnlyRoute><Team /></AdminOnlyRoute>} />
            <Route path="permissions" element={<AdminOnlyRoute><Permissions /></AdminOnlyRoute>} />
            <Route path="fields"      element={<AdminOnlyRoute><Fields /></AdminOnlyRoute>} />
            <Route path="pipelines"   element={<AdminOnlyRoute><Pipelines /></AdminOnlyRoute>} />
            <Route path="products"    element={<AdminOnlyRoute><Products /></AdminOnlyRoute>} />
            <Route path="webhooks"    element={<AdminOnlyRoute><Webhooks /></AdminOnlyRoute>} />
            <Route path="integrations" element={<Integrations />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </ToastProvider>
    </AuthProvider>
  )
}

export default App

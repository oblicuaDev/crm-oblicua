import { Navigate, Route, Routes } from 'react-router-dom'
import { CrmProvider, useCrm } from './context/CrmContext'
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
import SettingsLayout from './pages/settings/SettingsLayout'
import Team from './pages/settings/Team'
import Permissions from './pages/settings/Permissions'
import Fields from './pages/settings/Fields'
import Profile from './pages/settings/Profile'

function ProtectedRoutes() {
  const { isAuthenticated } = useCrm()
  if (!isAuthenticated) return <Navigate to="/login" replace />
  return <AppLayout />
}

function App() {
  return (
    <CrmProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />

        <Route element={<ProtectedRoutes />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/contacts" element={<Contacts />} />
          <Route path="/contacts/:id" element={<ContactDetail />} />
          <Route path="/companies" element={<Companies />} />
          <Route path="/companies/:id" element={<CompanyDetail />} />
          <Route path="/deals" element={<Deals />} />
          <Route path="/deals/:id" element={<DealDetail />} />
          <Route path="/quotes" element={<Quotes />} />
          <Route path="/quotes/new" element={<QuoteEditor />} />
          <Route path="/quotes/:id" element={<QuoteDetail />} />
          <Route path="/quotes/:id/edit" element={<QuoteEditor />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/settings" element={<SettingsLayout />}>
            <Route index element={<Navigate to="/settings/profile" replace />} />
            <Route path="profile" element={<Profile />} />
            <Route path="team" element={<Team />} />
            <Route path="permissions" element={<Permissions />} />
            <Route path="fields" element={<Fields />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </CrmProvider>
  )
}

export default App

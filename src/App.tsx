import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { ToastProvider } from './context/ToastContext'
import AccountGate from './components/AccountGate'
import PageTitle from './components/PageTitle'
import Login from './pages/Login'

// El inicio de sesión va en el paquete principal (es lo primero que se pinta);
// el resto se descarga al abrirlo. El CRM completo está en ProtectedApp.
const Welcome = lazy(() => import('./pages/Welcome'))
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'))
const ResetPassword = lazy(() => import('./pages/ResetPassword'))
const Join = lazy(() => import('./pages/Join'))
const ProtectedApp = lazy(() => import('./layouts/ProtectedApp'))

function App() {
  return (
    <AuthProvider>
      <ToastProvider>
      <PageTitle />
      <Suspense fallback={null}>
        <Routes>
          <Route path="/login" element={<Login />} />
          {/* Registro cerrado: solo se entra por invitación (README, «Cuentas»). */}
          <Route path="/register" element={<Navigate to="/login" replace />} />
          <Route path="/welcome" element={<AccountGate><Welcome /></AccountGate>} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/join" element={<Join />} />
          <Route path="*" element={<ProtectedApp />} />
        </Routes>
      </Suspense>
      </ToastProvider>
    </AuthProvider>
  )
}

export default App

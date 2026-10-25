import { useState } from 'react'
import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import AuthLayout from './AuthLayout'
import { Button } from './ui'

export default function AccountGate({ children }: { children: ReactNode }) {
  const { session, profile, organization, loading, error, logout, refresh } = useAuth()
  const [signOutError, setSignOutError] = useState('')
  if (loading && (!profile || !organization)) return <AuthLayout title="Cargando tu cuenta"><p className="text-sm text-navy-500" role="status">Comprobando tu sesión y tu empresa…</p></AuthLayout>
  if (!session) return <Navigate to="/login" replace />
  if (!profile || !organization || error) return (
    <AuthLayout title="No pudimos abrir tu cuenta">
      <p role="alert" className="text-sm text-danger-500 mb-4">{error || 'Tu usuario debe pertenecer a una empresa activa.'}</p>
      {signOutError && <p role="alert" className="text-sm text-danger-500">{signOutError}</p>}
      <div className="flex gap-3"><Button onClick={refresh}>Reintentar</Button><Button onClick={async () => { try { await logout() } catch { setSignOutError('No se pudo cerrar sesión. Inténtalo de nuevo.') } }}>Cerrar sesión</Button></div>
    </AuthLayout>
  )
  return children
}

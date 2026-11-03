import { createContext, useContext } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { User } from '../types'

// Contexto y hook de la sesión; el proveedor está en AuthContext.tsx. Separados
// para que ese archivo solo exporte componentes (recarga en caliente de Vite).

export type AccountProfile = {
  id: string
  organization_id: string
  first_name: string
  last_name: string
  job_title: string
  role: 'superadmin' | 'admin' | 'manager' | 'sales'
  is_pending: boolean
  deleted_at: string | null
}

export type Organization = {
  id: string
  name: string
  nit: string
  logo_path: string | null
  brand_color: string | null
  address: string | null
  phone: string | null
  contact_email: string | null
  website: string | null
}

export type AuthState = {
  session: Session | null
  profile: AccountProfile | null
  organization: Organization | null
  currentUser: User | null
  loading: boolean
  error: string
  refresh: () => void
  logout: () => Promise<void>
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return value
}

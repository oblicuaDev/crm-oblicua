import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { browserSessionDeadline, clearBrowserSessionWindow } from '../lib/sessionWindow'
import { applyBrandColor } from '../lib/theme'
import type { User } from '../types'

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

type AuthState = {
  session: Session | null
  profile: AccountProfile | null
  organization: Organization | null
  currentUser: User | null
  loading: boolean
  error: string
  refresh: () => void
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<AccountProfile | null>(null)
  const [organization, setOrganization] = useState<Organization | null>(null)
  const [initialized, setInitialized] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [sessionDeadline, setSessionDeadline] = useState<number | null>(null)
  const identity = useRef<string | null>(null)
  const userId = session?.user.id

  useEffect(() => {
    // No ejecutar consultas asíncronas dentro del callback de Auth.
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      const deadline = next ? browserSessionDeadline(localStorage, next.access_token) : null
      if (deadline !== null && deadline <= Date.now()) {
        // Supabase Auth no permite llamadas asíncronas dentro de este callback.
        queueMicrotask(() => { void supabase.auth.signOut({ scope: 'local' }) })
        next = null
      }
      if (!next) clearBrowserSessionWindow(localStorage)
      setSessionDeadline(next ? deadline : null)
      if (identity.current !== (next?.user.id ?? null)) {
        identity.current = next?.user.id ?? null
        setProfile(null)
        setOrganization(null)
        setLoading(Boolean(next))
        setError('')
      }
      setSession(next)
      setInitialized(true)
      if (!next) setLoading(false)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (sessionDeadline === null) return
    let timer: number | undefined
    function checkDeadline() {
      const remaining = sessionDeadline! - Date.now()
      if (remaining <= 0) {
        void supabase.auth.signOut({ scope: 'local' })
        return
      }
      // Los navegadores limitan setTimeout a unos 24 días; revisar a diario.
      timer = window.setTimeout(checkDeadline, Math.min(remaining, 24 * 60 * 60 * 1000))
    }
    checkDeadline()
    return () => window.clearTimeout(timer)
  }, [sessionDeadline])

  useEffect(() => {
    if (!initialized) return
    let cancelled = false
    if (!userId) return
    async function loadAccount() {
      try {
        const { data: account, error: profileError } = await supabase.from('profiles')
          .select('id, organization_id, first_name, last_name, job_title, role, is_pending, deleted_at')
          .eq('id', userId).is('deleted_at', null).abortSignal(AbortSignal.timeout(15000)).single()
        if (profileError || !account) throw new Error('Tu cuenta no tiene un perfil activo. Contacta al administrador.')
        const { data: company, error: companyError } = await supabase.from('organizations')
          .select('id, name, nit, logo_path, brand_color, address, phone, contact_email, website').eq('id', account.organization_id)
          .is('deleted_at', null).abortSignal(AbortSignal.timeout(15000)).single()
        if (companyError || !company) throw new Error('Tu empresa no está disponible. Contacta al administrador.')
        if (!cancelled) {
          setProfile(account as AccountProfile)
          setOrganization(company)
        }
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'No se pudo cargar tu cuenta.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void loadAccount()
    return () => { cancelled = true }
  }, [userId, initialized, revision])

  // Color de marca de la cuenta en toda la app; sin sesión, el de fábrica (brand.json).
  useEffect(() => {
    if (organization) applyBrandColor(organization.brand_color)
    else if (initialized && !userId) applyBrandColor(null)
  }, [organization, initialized, userId])

  async function logout() {
    const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
    if (signOutError) throw new Error('No se pudo cerrar la sesión. Inténtalo de nuevo.')
    setSession(null)
    setProfile(null)
    setOrganization(null)
  }

  const currentUser: User | null = profile && organization && session ? {
    id: profile.id,
    name: `${profile.first_name} ${profile.last_name}`,
    initials: `${profile.first_name[0] ?? ''}${profile.last_name[0] ?? ''}`.toUpperCase(),
    email: session.user.email ?? '',
    jobTitle: profile.job_title,
    role: profile.role === 'superadmin' ? 'admin' : profile.role,
    active: true,
  } : null

  return <AuthContext.Provider value={{ session, profile, organization, currentUser, loading, error, refresh: () => { setLoading(true); setError(''); setRevision((r) => r + 1) }, logout }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return value
}

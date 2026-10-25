import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { authErrorMessage } from '../lib/registration'
import { pendingLogo } from '../lib/pendingLogo'
import AuthLayout from '../components/AuthLayout'
import { Button, Input } from '../components/ui'

export default function Login() {
  const { session, loading } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (authError) throw authError
      const logo = await pendingLogo('read', data.user.id).catch(() => undefined)
      navigate(logo ? '/welcome' : '/', { replace: true })
    } catch (cause) {
      setError(authErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  if (!loading && session && !busy) return <Navigate to="/" replace />
  return (
    <AuthLayout title="Iniciar sesión" subtitle="Ingresa a la cuenta de tu empresa.">
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm text-navy-700">Correo
          <Input className="mt-1" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="block text-sm text-navy-700">Contraseña
          <Input className="mt-1" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p role="alert" className="text-sm text-orange-600">{error}</p>}
        <Button type="submit" variant="primary" className="w-full" disabled={busy || loading}>{busy ? 'Ingresando…' : 'Iniciar sesión'}</Button>
      </form>
      <div className="mt-5 text-sm space-y-3">
        <Link to="/forgot-password" className="block text-teal-600">¿Olvidaste tu contraseña?</Link>
        <p className="text-navy-500">¿Tu empresa aún no tiene cuenta? <Link to="/register" className="text-teal-600">Crear cuenta</Link></p>
      </div>
    </AuthLayout>
  )
}

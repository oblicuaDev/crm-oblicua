import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { authErrorMessage } from '../lib/registration'
import AuthLayout from '../components/AuthLayout'
import { Button, Input } from '../components/ui'

export default function ResetPassword() {
  const { session, loading } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (password !== confirmation) { setError('Las contraseñas no coinciden.'); return }
    setBusy(true)
    setError('')
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password })
      if (updateError) throw updateError
      navigate('/welcome', { replace: true })
    } catch (cause) { setError(authErrorMessage(cause)) }
    finally { setBusy(false) }
  }
  return <AuthLayout title="Nueva contraseña">
    {loading ? <p role="status">Comprobando enlace…</p> : !session ? <><p className="text-sm text-navy-500">El enlace no es válido o venció.</p><Link className="text-link-600" to="/forgot-password">Solicitar otro enlace</Link></> : <form onSubmit={submit} className="space-y-4">
      <label className="block text-sm text-navy-700">Nueva contraseña<Input autoComplete="new-password" className="mt-1" type="password" required minLength={8} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      <label className="block text-sm text-navy-700">Confirmar contraseña<Input autoComplete="new-password" className="mt-1" type="password" required minLength={8} maxLength={128} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} /></label>
      {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
      <Button variant="primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar contraseña'}</Button>
    </form>}
  </AuthLayout>
}

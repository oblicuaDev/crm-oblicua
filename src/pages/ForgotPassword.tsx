import { useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { authErrorMessage } from '../lib/registration'
import AuthLayout from '../components/AuthLayout'
import { Button, Input } from '../components/ui'

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${location.origin}/reset-password` })
      if (resetError) throw resetError
      setSent(true)
    } catch (cause) { setError(authErrorMessage(cause)) }
    finally { setBusy(false) }
  }
  return (
    <AuthLayout title={sent ? 'Revisa tu correo' : 'Recupera tu contraseña'} subtitle={sent ? 'Si existe una cuenta con ese correo, recibirás un enlace para restablecer la contraseña.' : 'Te enviaremos un enlace para recuperar tu acceso.'}>
      {!sent && <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm text-navy-700">Correo<Input type="email" autoComplete="email" className="mt-1" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        {error && <p role="alert" className="text-sm text-orange-600">{error}</p>}
        <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Enviando…' : 'Enviar enlace'}</Button>
      </form>}
      <Link to="/login" className="block mt-5 text-sm text-teal-600">Volver a iniciar sesión</Link>
    </AuthLayout>
  )
}

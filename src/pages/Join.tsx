import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/useAuth'
import AuthLayout from '../components/AuthLayout'
import { Button, Input } from '../components/ui'

/**
 * Pantalla de bienvenida para usuarios invitados.
 * Supabase Auth ya los autenticó al hacer clic en el correo de invitación;
 * aquí completan su nombre, cargo y contraseña para dejar el perfil activo.
 */
export default function Join() {
  const navigate = useNavigate()
  const { profile, refresh, session } = useAuth()

  const [firstName, setFirstName] = useState('')
  const [lastName,  setLastName]  = useState('')
  const [jobTitle,  setJobTitle]  = useState('')
  const [password,  setPassword]  = useState('')
  const [confirm,   setConfirm]   = useState('')
  const [busy,      setBusy]      = useState(false)
  const [error,     setError]     = useState('')

  // Si el perfil ya está completo, redirigir al CRM.
  useEffect(() => {
    if (profile && !profile.is_pending) navigate('/', { replace: true })
  }, [profile, navigate])

  // Pre-rellenar con los datos que el admin pudo haber ingresado al invitar (cuando llega el perfil).
  const [prefilledFrom, setPrefilledFrom] = useState(profile)
  if (profile !== prefilledFrom) {
    setPrefilledFrom(profile)
    if (profile?.first_name && profile.first_name !== '-') setFirstName(profile.first_name)
    if (profile?.last_name  && profile.last_name  !== '-') setLastName(profile.last_name)
    if (profile?.job_title  && profile.job_title  !== '-') setJobTitle(profile.job_title)
  }

  if (!session) {
    return (
      <AuthLayout title="Enlace inválido">
        <p className="text-sm text-navy-500">
          Este enlace de invitación ha vencido o ya fue utilizado. Pide a tu administrador que te invite de nuevo.
        </p>
      </AuthLayout>
    )
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.')
      return
    }
    if (password !== confirm) {
      setError('Las contraseñas no coinciden.')
      return
    }
    setBusy(true)
    try {
      const { error: pwErr } = await supabase.auth.updateUser({ password })
      if (pwErr) throw new Error(pwErr.message)

      const userId = session?.user.id
      if (!userId) throw new Error('Sesión no disponible.')

      const { error: profileErr } = await supabase
        .from('profiles')
        .update({
          first_name: firstName.trim(),
          last_name:  lastName.trim(),
          job_title:  jobTitle.trim(),
          is_pending: false,
        })
        .eq('id', userId)
      if (profileErr) throw new Error(profileErr.message)

      refresh()
      navigate('/', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar el registro.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title="Completa tu perfil"
      subtitle="Te han invitado al CRM de tu empresa. Completa tus datos para empezar."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block text-sm text-navy-700">
          Nombre
          <Input
            className="mt-1"
            required
            maxLength={80}
            autoComplete="given-name"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
          />
        </label>
        <label className="block text-sm text-navy-700">
          Apellidos
          <Input
            className="mt-1"
            required
            maxLength={80}
            autoComplete="family-name"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
          />
        </label>
        <label className="block text-sm text-navy-700">
          Cargo
          <Input
            className="mt-1"
            required
            maxLength={120}
            autoComplete="organization-title"
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
          />
        </label>
        <label className="block text-sm text-navy-700">
          Contraseña
          <Input
            className="mt-1"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <label className="block text-sm text-navy-700">
          Confirmar contraseña
          <Input
            className="mt-1"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </label>
        {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
        <Button type="submit" variant="primary" disabled={busy} className="w-full">
          {busy ? 'Guardando…' : 'Empezar a usar el CRM'}
        </Button>
      </form>
    </AuthLayout>
  )
}

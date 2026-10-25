import { useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import { Avatar, Badge, Button, Card, Input } from '../../components/ui'
import { Link } from 'react-router-dom'

export default function Profile() {
  const { profile, organization, currentUser, refresh } = useAuth()
  const [firstName, setFirstName] = useState(profile?.first_name ?? '')
  const [lastName, setLastName] = useState(profile?.last_name ?? '')
  const [jobTitle, setJobTitle] = useState(profile?.job_title ?? '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!profile) return
    setBusy(true)
    setMessage('')
    try {
      const { data, error } = await supabase.from('profiles').update({ first_name: firstName.trim(), last_name: lastName.trim(), job_title: jobTitle.trim() }).eq('id', profile.id).select('id').single()
      if (error || !data) throw new Error('No se pudieron guardar los cambios.')
      refresh()
    } catch { setMessage('No se pudieron guardar los cambios. Revisa los datos e inténtalo de nuevo.') }
    finally { setBusy(false) }
  }
  if (!currentUser || !profile) return null
  return (
    <div className="space-y-5 max-w-xl">
      <h2 className="font-semibold text-navy-700">Perfil personal</h2>
      <Card className="p-5">
        <div className="flex gap-3 items-center mb-5"><Avatar initials={currentUser.initials} size="lg" /><div><p className="font-semibold text-navy-700">{currentUser.name}</p><Badge tone="info">{profile.role === 'superadmin' ? 'Superadministrador' : profile.role}</Badge></div></div>
        <p className="text-sm text-navy-500 mb-5">{organization?.name} · NIT {organization?.nit}</p>
        <form onSubmit={save} className="space-y-4">
          <label className="block text-sm text-navy-700">Nombre<Input className="mt-1" required maxLength={80} value={firstName} onChange={(e) => setFirstName(e.target.value)} /></label>
          <label className="block text-sm text-navy-700">Apellidos<Input className="mt-1" required maxLength={80} value={lastName} onChange={(e) => setLastName(e.target.value)} /></label>
          <label className="block text-sm text-navy-700">Correo<Input className="mt-1" type="email" readOnly value={currentUser.email} /></label>
          <label className="block text-sm text-navy-700">Cargo<Input className="mt-1" required maxLength={120} value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} /></label>
          {message && <p role="alert" className="text-sm text-orange-600">{message}</p>}
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</Button>
        </form>
      </Card>
      <Link className="text-sm text-teal-600" to="/forgot-password">Restablecer contraseña por correo</Link>
    </div>
  )
}

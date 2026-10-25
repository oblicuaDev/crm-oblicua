import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { pendingLogo } from '../lib/pendingLogo'
import { validateLogo } from '../lib/registration'
import AuthLayout from '../components/AuthLayout'
import LogoPreview from '../components/LogoPreview'
import { Button, Input } from '../components/ui'

export default function Welcome() {
  const { profile, organization, refresh } = useAuth()
  const navigate = useNavigate()
  const [logo, setLogo] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [uploadedPath, setUploadedPath] = useState('')
  const userId = profile?.id

  useEffect(() => {
    let cancelled = false
    if (!userId) return
    void pendingLogo('read', userId)
      .then((file) => { if (!cancelled && file) setLogo(file) })
      .catch(() => { /* El logo es opcional; puede seleccionarse de nuevo. */ })
      .finally(() => { if (!cancelled) setReady(true) })
    return () => { cancelled = true }
  }, [userId])

  async function finish() {
    if (!profile || !organization || busy) return
    setBusy(true)
    setError('')
    try {
      if (logo) {
        await validateLogo(logo)
        let path = uploadedPath
        if (!path) {
          path = `${organization.id}/${crypto.randomUUID()}.${logo.type === 'image/png' ? 'png' : 'jpg'}`
          const { error: uploadError } = await supabase.storage.from('organization-logos').upload(path, logo, { contentType: logo.type, upsert: false })
          if (uploadError) throw new Error('No se pudo subir el logo. Comprueba el formato, tamaño y tu conexión.')
          setUploadedPath(path)
        }
        const { data, error: saveError } = await supabase.from('organizations').update({ logo_path: path }).eq('id', organization.id).select('id').single()
        if (saveError || !data) throw new Error('El logo se subió, pero no se pudo asociar a la empresa. Vuelve a intentarlo.')
      }
      await pendingLogo('remove', profile.id).catch(() => undefined)
      if (logo) refresh()
      navigate('/', { replace: true })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar el logo.')
    } finally {
      setBusy(false)
    }
  }

  if (!profile || !organization) return null
  if (!ready) return <AuthLayout title="Preparando tu cuenta"><p role="status">Cargando…</p></AuthLayout>
  if (!logo && organization.logo_path) return <Navigate to="/" replace />
  return (
    <AuthLayout title={`Bienvenido, ${profile.first_name}`} subtitle={`${organization.name} · NIT ${organization.nit}`}>
      <p className="text-sm text-navy-500 mb-5">Tu cuenta está activa. {profile.role === 'superadmin' ? 'Eres el superadministrador de tu empresa.' : 'Ya puedes acceder a tu empresa.'}</p>
      {profile.role === 'superadmin' && <>
        <label className="block text-sm text-navy-700 mb-4">Logo de la empresa (opcional)
          <Input type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" className="mt-1" disabled={busy} onChange={(e) => { setLogo(e.target.files?.[0] ?? null); setUploadedPath(''); setError('') }} />
          <span className="text-xs text-navy-500">JPG o PNG. Máximo 200 KB.</span>
        </label>
        {logo && <div className="mb-4"><LogoPreview file={logo} /></div>}
      </>}
      {error && <p role="alert" className="text-sm text-danger-500 mb-4">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" disabled={busy} onClick={finish}>{busy ? 'Guardando…' : logo ? 'Guardar logo y entrar' : 'Entrar al CRM'}</Button>
        {logo && <Button disabled={busy} onClick={() => { setLogo(null); setError('') }}>Continuar sin logo</Button>}
      </div>
    </AuthLayout>
  )
}

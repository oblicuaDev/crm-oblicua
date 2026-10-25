import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AuthLayout from '../components/AuthLayout'
import LogoPreview from '../components/LogoPreview'
import { Button, Input } from '../components/ui'
import { supabase } from '../lib/supabase'
import { authErrorMessage, isValidNit, normalizeNit, validateLogo } from '../lib/registration'
import { pendingLogo } from '../lib/pendingLogo'

export default function Register() {
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [jobTitle, setJobTitle] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [company, setCompany] = useState('')
  const [nit, setNit] = useState('')
  const [logo, setLogo] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [logoBusy, setLogoBusy] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [notice, setNotice] = useState('')
  const selection = useRef(0)

  async function chooseLogo(file?: File) {
    const version = ++selection.current
    setError('')
    setLogo(null)
    if (!file) return
    setLogoBusy(true)
    try {
      await validateLogo(file)
      if (version === selection.current) setLogo(file)
    } catch (cause) {
      if (version === selection.current) setError((cause as Error).message)
    } finally {
      if (version === selection.current) setLogoBusy(false)
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy || logoBusy) return
    setError('')
    if (step === 0) {
      if (!firstName.trim() || !lastName.trim() || !jobTitle.trim()) { setError('Completa tu nombre, apellidos y cargo.'); return }
      if (password !== confirmation) { setError('Las contraseñas no coinciden.'); return }
      setStep(1)
      return
    }
    if (company.trim().length < 2 || !isValidNit(nit)) {
      setError('Ingresa el nombre de la empresa y un NIT válido (ejemplo: 900123456-7).')
      return
    }
    setBusy(true)
    try {
      if (logo) await validateLogo(logo)
      const { data, error: signupError } = await supabase.auth.signUp({
        email: email.trim(), password,
        options: {
          emailRedirectTo: `${window.location.origin}/welcome`,
          data: { first_name: firstName.trim(), last_name: lastName.trim(), job_title: jobTitle.trim(), organization_name: company.trim(), organization_nit: normalizeNit(nit) },
        },
      })
      if (signupError) throw signupError
      // Supabase puede ocultar correos ya registrados devolviendo un usuario ficticio.
      if (data.user?.identities?.length === 0) {
        setNotice('Si el correo ya tiene una cuenta, inicia sesión o recupera tu contraseña.')
      } else if (logo && data.user) {
        try { await pendingLogo('save', data.user.id, logo) }
        catch { setNotice('No pudimos conservar el logo en este navegador. Podrás seleccionarlo de nuevo al ingresar.') }
      }
      setPassword('')
      setConfirmation('')
      if (data.session) navigate('/welcome', { replace: true })
      else setSubmitted(true)
    } catch (cause) {
      setError(authErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  if (submitted) return (
    <AuthLayout title="Revisa tu correo" subtitle="Te enviaremos un enlace para confirmar tu cuenta, si el correo puede registrarse.">
      <p className="text-sm text-navy-700 mb-4">Confirma <strong>{email}</strong> y luego inicia sesión. Si seleccionaste un logo, lo podrás terminar de guardar al ingresar desde este navegador.</p>
      {notice && <p className="text-sm text-navy-500 mb-4" role="status">{notice}</p>}
      <Link to="/login" className="text-link-600 text-sm">Ir a iniciar sesión</Link>
    </AuthLayout>
  )

  return (
    <AuthLayout title="Crea la cuenta de tu empresa" subtitle="Organiza tu equipo y tus relaciones comerciales en un solo lugar.">
      <ol aria-label="Pasos del registro" className="flex gap-3 mb-6 text-sm">
        {['Tus datos', 'Tu empresa'].map((label, index) => <li key={label} aria-current={step === index ? 'step' : undefined} className={`flex-1 rounded-md px-3 py-2 ${step === index ? 'bg-link-500/10 text-link-600 font-medium' : 'bg-canvas text-navy-500'}`}>{index + 1}. {label}</li>)}
      </ol>
      <form onSubmit={submit} className="space-y-4" aria-busy={busy}>
        <fieldset disabled={busy} className="space-y-4">
          {step === 0 ? <>
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block text-sm text-navy-700">Nombre<Input autoComplete="given-name" className="mt-1" required maxLength={80} value={firstName} onChange={(e) => setFirstName(e.target.value)} /></label>
              <label className="block text-sm text-navy-700">Apellidos<Input autoComplete="family-name" className="mt-1" required maxLength={80} value={lastName} onChange={(e) => setLastName(e.target.value)} /></label>
            </div>
            <label className="block text-sm text-navy-700">Correo<Input autoComplete="email" className="mt-1" type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <label className="block text-sm text-navy-700">Cargo en la empresa<Input autoComplete="organization-title" className="mt-1" required maxLength={120} value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} /></label>
            <label className="block text-sm text-navy-700">Contraseña<Input autoComplete="new-password" className="mt-1" type="password" required minLength={8} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} /><span className="text-xs text-navy-500">Mínimo 8 caracteres.</span></label>
            <label className="block text-sm text-navy-700">Confirmar contraseña<Input autoComplete="new-password" className="mt-1" type="password" required minLength={8} maxLength={128} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} /></label>
          </> : <>
            <label className="block text-sm text-navy-700">Nombre de la empresa<Input autoComplete="organization" className="mt-1" required minLength={2} maxLength={160} value={company} onChange={(e) => setCompany(e.target.value)} /></label>
            <label className="block text-sm text-navy-700">NIT<Input className="mt-1" required maxLength={25} placeholder="900123456-7" value={nit} onChange={(e) => setNit(e.target.value)} /><span className="text-xs text-navy-500">Puedes incluir puntos y el dígito de verificación.</span></label>
            <label className="block text-sm text-navy-700">Logo de la empresa <span className="text-navy-500">(opcional)</span><Input className="mt-1" type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" onChange={(e) => { void chooseLogo(e.target.files?.[0]) }} /><span className="text-xs text-navy-500">JPG o PNG. Máximo 200 KB.</span></label>
            {logo && <div className="flex items-center gap-3"><LogoPreview file={logo} /><Button type="button" onClick={() => { selection.current++; setLogo(null); setLogoBusy(false) }}>Quitar logo</Button></div>}
            <p className="rounded-md bg-canvas p-3 text-sm text-navy-500">Serás el <strong>superadministrador</strong> de esta empresa. Tus datos estarán separados de los de otras empresas.</p>
          </>}
        </fieldset>
        {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
        <div className="flex gap-3">
          {step === 1 && <Button type="button" disabled={busy} onClick={() => { setStep(0); setError('') }}>Atrás</Button>}
          <Button type="submit" variant="primary" className="flex-1" disabled={busy || logoBusy}>{busy ? 'Creando cuenta…' : logoBusy ? 'Validando logo…' : step === 0 ? 'Continuar' : 'Crear cuenta'}</Button>
        </div>
      </form>
      <p className="mt-5 text-sm text-navy-500">¿Ya tienes una cuenta? <Link to="/login" className="text-link-600">Iniciar sesión</Link></p>
    </AuthLayout>
  )
}

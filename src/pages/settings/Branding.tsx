import { useRef, useState } from 'react'
import { useAuth } from '../../context/useAuth'
import { supabase } from '../../lib/supabase'
import { Button, Card, Input } from '../../components/ui'
import { useToast } from '../../context/ToastContext'
import LogoPreview from '../../components/LogoPreview'
import OrganizationLogo from '../../components/OrganizationLogo'
import { cssColor } from '../../lib/theme'

/** Sin color propio, se parte del color principal de la marca blanca (brand.json). */
const defaultColor = () => cssColor('primary') || '#4824e4'

const PRESET_COLORS = [
  '#2563EB', '#16A34A', '#DC2626', '#9333EA',
  '#EA580C', '#0891B2', '#BE185D', '#475569',
]

export default function Branding() {
  const { organization, profile, refresh } = useAuth()
  const isSuperadmin = profile?.role === 'superadmin'
  const isAdmin      = profile?.role === 'admin' || isSuperadmin

  const [address,      setAddress]      = useState(organization?.address       ?? '')
  const [phone,        setPhone]        = useState(organization?.phone         ?? '')
  const [contactEmail, setContactEmail] = useState(organization?.contact_email ?? '')
  const [website,      setWebsite]      = useState(organization?.website       ?? '')
  const [brandColor,   setBrandColor]   = useState(organization?.brand_color   ?? defaultColor())
  const [logoFile,     setLogoFile]     = useState<File | null>(null)
  const [busy,         setBusy]         = useState(false)
  const [message,      setMessage]      = useState<{ text: string; ok: boolean } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const toast = useToast()

  // Si la empresa cambia (se guardó o se recargó), el formulario toma sus datos.
  const [syncedOrganization, setSyncedOrganization] = useState(organization)
  if (organization !== syncedOrganization) {
    setSyncedOrganization(organization)
    if (organization) {
      setAddress(organization.address       ?? '')
      setPhone(organization.phone           ?? '')
      setContactEmail(organization.contact_email ?? '')
      setWebsite(organization.website       ?? '')
      setBrandColor(organization.brand_color ?? defaultColor())
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!organization || !isAdmin) return
    setBusy(true)
    setMessage(null)
    try {
      let logoPath = organization.logo_path

      if (logoFile) {
        const ext  = logoFile.name.split('.').pop() ?? 'jpg'
        const path = `${organization.id}/${Date.now()}.${ext}`
        const { error: uploadError } = await supabase.storage
          .from('organization-logos')
          .upload(path, logoFile, { upsert: false })
        if (uploadError) throw new Error('Error al subir el logo: ' + uploadError.message)
        logoPath = path
      }

      const { error } = await supabase
        .from('organizations')
        .update({
          logo_path:     logoPath,
          brand_color:   brandColor || null,
          address:       address.trim()      || null,
          phone:         phone.trim()        || null,
          contact_email: contactEmail.trim() || null,
          website:       website.trim()      || null,
        })
        .eq('id', organization.id)

      if (error) throw new Error(error.message)
      setLogoFile(null)
      refresh()
      toast.success('Cambios guardados')
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'Error al guardar.', ok: false })
    } finally {
      setBusy(false)
    }
  }

  if (!organization) return null

  return (
    <div className="space-y-5 max-w-xl">
      <div>
        <h2 className="font-semibold text-navy-700">Marca</h2>
        <p className="text-sm text-navy-500 mt-0.5">Logo, color y datos de contacto de tu empresa.</p>
      </div>

      <form onSubmit={save} className="space-y-5">

        {/* Logo */}
        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-medium text-navy-700">Logo de la empresa</h3>
          <div className="flex items-center gap-4">
            <div className="w-20 h-20 shrink-0 rounded-lg border border-border-light flex items-center justify-center bg-canvas">
              {logoFile
                ? <LogoPreview file={logoFile} />
                : <OrganizationLogo />
              }
            </div>
            {isAdmin && (
              <div className="space-y-1">
                <Button type="button" variant="secondary" onClick={() => fileRef.current?.click()}>
                  Cambiar logo
                </Button>
                <p className="text-xs text-navy-500">JPG o PNG · máx. 200 KB</p>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null
                    if (f && f.size > 200_000) {
                      setMessage({ text: 'El logo no puede superar 200 KB.', ok: false })
                      return
                    }
                    setLogoFile(f)
                    setMessage(null)
                    e.target.value = ''
                  }}
                />
              </div>
            )}
          </div>
        </Card>

        {/* Color de marca */}
        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-medium text-navy-700">Color principal</h3>
          <div className="flex items-center gap-3 flex-wrap">
            {PRESET_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                disabled={!isAdmin}
                onClick={() => setBrandColor(c)}
                aria-label={`Color ${c}`}
                aria-pressed={brandColor === c}
                className={`w-8 h-8 pointer-coarse:w-10 pointer-coarse:h-10 rounded-full ring-offset-2 ring-offset-card transition-transform motion-reduce:transition-none disabled:opacity-60 ${
                  brandColor === c ? 'ring-2 ring-navy-700' : 'hover:scale-105'
                }`}
                style={{ background: c }}
                title={c}
              />
            ))}
            <input
              type="color"
              disabled={!isAdmin}
              value={brandColor}
              onChange={(e) => setBrandColor(e.target.value)}
              className="w-8 h-8 pointer-coarse:w-10 pointer-coarse:h-10 rounded-full cursor-pointer border border-border bg-card"
              title="Color personalizado"
              aria-label="Color personalizado"
            />
            <span className="text-xs text-navy-500 font-mono">{brandColor}</span>
          </div>
        </Card>

        {/* Información de la organización */}
        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-medium text-navy-700">Información de la empresa</h3>
          <div className="grid grid-cols-1 gap-4">
            <label className="block text-sm text-navy-700">
              Nombre
              <Input className="mt-1 !bg-canvas !text-navy-500" readOnly value={organization.name} />
            </label>
            <label className="block text-sm text-navy-700">
              NIT
              <Input className="mt-1 !bg-canvas !text-navy-500" readOnly value={organization.nit} />
            </label>
            <label className="block text-sm text-navy-700">
              Dirección
              <Input
                className="mt-1"
                maxLength={300}
                readOnly={!isAdmin}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Calle 123 # 45-67, Bogotá"
              />
            </label>
            <label className="block text-sm text-navy-700">
              Teléfono
              <Input
                className="mt-1"
                maxLength={30}
                readOnly={!isAdmin}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+57 601 000 0000"
              />
            </label>
            <label className="block text-sm text-navy-700">
              Correo de contacto
              <Input
                className="mt-1"
                type="email"
                maxLength={200}
                readOnly={!isAdmin}
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="contacto@empresa.com"
              />
            </label>
            <label className="block text-sm text-navy-700">
              Sitio web
              <Input
                className="mt-1"
                maxLength={200}
                readOnly={!isAdmin}
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="empresa.com"
              />
            </label>
          </div>
        </Card>

        {message && (
          <p role="alert" className={`text-sm ${message.ok ? 'text-success-600' : 'text-danger-500'}`}>
            {message.text}
          </p>
        )}

        {isAdmin && (
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Guardando…' : 'Guardar cambios'}
          </Button>
        )}
      </form>
    </div>
  )
}

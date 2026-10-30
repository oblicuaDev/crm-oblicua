import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import { Button, Card, Input } from '../../components/ui'
import LogoPreview from '../../components/LogoPreview'
import OrganizationLogo from '../../components/OrganizationLogo'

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
  const [brandColor,   setBrandColor]   = useState(organization?.brand_color   ?? '#2563EB')
  const [logoFile,     setLogoFile]     = useState<File | null>(null)
  const [busy,         setBusy]         = useState(false)
  const [message,      setMessage]      = useState<{ text: string; ok: boolean } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (organization) {
      setAddress(organization.address       ?? '')
      setPhone(organization.phone           ?? '')
      setContactEmail(organization.contact_email ?? '')
      setWebsite(organization.website       ?? '')
      setBrandColor(organization.brand_color ?? '#2563EB')
    }
  }, [organization])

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
      setMessage({ text: 'Cambios guardados correctamente.', ok: true })
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'Error al guardar.', ok: false })
    } finally {
      setBusy(false)
    }
  }

  if (!organization) return null

  return (
    <div className="space-y-5 max-w-xl">
      <h2 className="font-semibold text-navy-700">Personalización</h2>

      <form onSubmit={save} className="space-y-5">

        {/* Logo */}
        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-medium text-navy-700">Logo de la empresa</h3>
          <div className="flex items-center gap-4">
            <div className="w-20 h-20 rounded border border-border-light flex items-center justify-center bg-gray-50">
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
                <p className="text-xs text-navy-400">JPG o PNG · máx. 200 KB</p>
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
                className={`w-8 h-8 rounded-full border-2 transition-all ${
                  brandColor === c ? 'border-navy-700 scale-110' : 'border-transparent hover:scale-105'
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
              className="w-8 h-8 rounded cursor-pointer border border-border-light"
              title="Color personalizado"
            />
            <span className="text-xs text-navy-400 font-mono">{brandColor}</span>
          </div>
        </Card>

        {/* Información de la organización */}
        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-medium text-navy-700">Información de la empresa</h3>
          <div className="grid grid-cols-1 gap-4">
            <label className="block text-sm text-navy-700">
              Nombre
              <Input className="mt-1" readOnly value={organization.name} />
            </label>
            <label className="block text-sm text-navy-700">
              NIT
              <Input className="mt-1" readOnly value={organization.nit} />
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

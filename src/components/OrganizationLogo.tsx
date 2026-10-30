import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'

export default function OrganizationLogo({ className = 'w-8 h-8 rounded object-contain shrink-0' }: { className?: string }) {
  const { organization } = useAuth()
  const path = organization?.logo_path
  const [image, setImage] = useState<{ path: string; url: string } | null>(null)
  useEffect(() => {
    if (!path) return
    let cancelled = false
    void supabase.storage.from('organization-logos').createSignedUrl(path, 60).then(({ data }) => {
      if (!cancelled && data) setImage({ path, url: data.signedUrl })
    })
    return () => { cancelled = true }
  }, [path])
  if (!path || image?.path !== path) return null
  return <img src={image.url} alt={`Logo de ${organization?.name}`} className={className} />
}

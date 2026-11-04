import { useEffect, useRef, useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { contactPhotoUrl, PHOTO_ACCEPT, photoError } from '../lib/contactPhotos'
import type { Contact } from '../types'
import { CameraIcon, TrashIcon } from './icons'

/** Muestra la foto del contacto o sus iniciales. */
export function ContactAvatar({ contact, className = 'w-14 h-14 text-base' }: { contact: Contact; className?: string }) {
  const [url, setUrl] = useState<{ path: string; src: string } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const path = contact.photoPath
  useEffect(() => {
    if (!path) return
    let cancelled = false
    contactPhotoUrl(path).then((src) => { if (!cancelled) setUrl({ path, src }) }).catch(() => { if (!cancelled) setFailed(path) })
    return () => { cancelled = true }
  }, [path])
  const initials = `${contact.firstName[0] ?? ''}${contact.lastName[0] ?? ''}`.toUpperCase()
  const src = path && url?.path === path && failed !== path ? url.src : null
  return (
    <div className={`${className} shrink-0 rounded-full bg-navy-300 text-white flex items-center justify-center font-semibold overflow-hidden`}>
      {src ? <img src={src} alt={`Foto de ${contact.firstName} ${contact.lastName}`} className="w-full h-full object-cover" onError={() => setFailed(path ?? null)} /> : initials}
    </div>
  )
}

/**
 * Avatar de la ficha del contacto con la opción de subir, cambiar o quitar la
 * foto. Sin foto, un clic abre el selector de archivos; con foto, un menú.
 */
export default function ContactPhoto({ contact }: { contact: Contact }) {
  const { updateContactPhoto } = useCrm()
  const toast = useToast()
  const inputRef = useRef<HTMLInputElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!menu) return
    function close(event: MouseEvent) { if (!menuRef.current?.contains(event.target as Node)) setMenu(false) }
    function escape(event: KeyboardEvent) { if (event.key === 'Escape') setMenu(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape) }
  }, [menu])

  async function apply(file: File | null) {
    setMenu(false)
    if (file) {
      const error = photoError(file)
      if (error) { toast.error('No se pudo usar esa imagen', { description: error }); return }
    }
    setBusy(true)
    try {
      await updateContactPhoto(contact.id, file)
      toast.success(file ? 'Foto actualizada' : 'Foto quitada')
    } catch {
      toast.error(file ? 'No se pudo subir la foto' : 'No se pudo quitar la foto', { description: 'Puede que no tengas permiso para editar este contacto, o falló la conexión.' })
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const label = contact.photoPath ? 'Cambiar o quitar la foto' : 'Agregar foto'
  return (
    <div ref={menuRef} className="relative shrink-0">
      <button type="button" disabled={busy} aria-label={label} title={label} aria-haspopup={contact.photoPath ? 'menu' : undefined} aria-expanded={contact.photoPath ? menu : undefined}
        onClick={() => (contact.photoPath ? setMenu((open) => !open) : inputRef.current?.click())}
        className="group relative block rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-link-500 disabled:cursor-wait">
        <ContactAvatar contact={contact} />
        <span className={`absolute inset-0 rounded-full flex items-center justify-center bg-black/45 text-white transition-opacity ${busy ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'}`}>
          {busy ? <span className="w-5 h-5 rounded-full border-2 border-white/40 border-t-white animate-spin" aria-hidden /> : <CameraIcon className="w-5 h-5" />}
        </span>
      </button>
      <input ref={inputRef} type="file" accept={PHOTO_ACCEPT} className="sr-only" tabIndex={-1}
        onChange={(event) => { const file = event.target.files?.[0]; if (file) void apply(file) }} />
      {menu && (
        <div role="menu" className="absolute left-0 top-full mt-2 z-20 w-44 bg-card border border-border-light rounded-lg shadow-lg py-1">
          <button type="button" role="menuitem" onClick={() => { setMenu(false); inputRef.current?.click() }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-navy-700 hover:bg-canvas"><CameraIcon className="w-4 h-4 text-navy-500" /> Cambiar foto</button>
          <button type="button" role="menuitem" onClick={() => { void apply(null) }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-danger-500 hover:bg-canvas"><TrashIcon className="w-4 h-4" /> Quitar foto</button>
        </div>
      )}
    </div>
  )
}

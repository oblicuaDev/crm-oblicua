import { supabase } from './supabase'

/** Debe coincidir con el bucket `contact-photos` (migración 20261127090000_contact_photos). */
const BUCKET = 'contact-photos'
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp']
export const PHOTO_ACCEPT = ACCEPTED.join(',')
/** Lo que se acepta del usuario antes de reducirla; la imagen subida pesa mucho menos. */
const MAX_INPUT_BYTES = 15 * 1024 * 1024
/** Lado del cuadrado guardado: alcanza para la ficha en pantallas de alta densidad. */
const SIZE = 512

export function photoError(file: File): string | null {
  if (!ACCEPTED.includes(file.type)) return 'La foto debe ser JPG, PNG o WebP.'
  if (file.size > MAX_INPUT_BYTES) return 'La foto no puede pasar de 15 MB.'
  return null
}

/** Recorta al centro en cuadrado y reduce a 512 px; sale en JPEG (fondo blanco si había transparencia). */
async function squareJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  try {
    const side = Math.min(bitmap.width, bitmap.height)
    const out = Math.min(SIZE, side)
    const canvas = document.createElement('canvas')
    canvas.width = out
    canvas.height = out
    const context = canvas.getContext('2d')
    if (!context) throw new Error('El navegador no pudo procesar la imagen.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, out, out)
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, out, out)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!blob) throw new Error('El navegador no pudo procesar la imagen.')
    return blob
  } finally {
    bitmap.close()
  }
}

/** URLs firmadas por ruta: cada foto se pide una vez por hora y no en cada render. */
const urlCache = new Map<string, { url: string; expires: number }>()
const URL_SECONDS = 3600

export async function contactPhotoUrl(path: string): Promise<string> {
  const cached = urlCache.get(path)
  if (cached && cached.expires > Date.now() + 60_000) return cached.url
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, URL_SECONDS)
  if (error || !data) throw error ?? new Error('No se pudo cargar la foto')
  urlCache.set(path, { url: data.signedUrl, expires: Date.now() + URL_SECONDS * 1000 })
  return data.signedUrl
}

/**
 * Sube la nueva foto, la deja como foto del contacto y borra la anterior. Con
 * `file` en null solo quita la foto. Devuelve la ruta nueva (o null).
 */
export async function setContactPhoto(organizationId: string, contactId: string, file: File | null, previousPath?: string): Promise<string | null> {
  let path: string | null = null
  if (file) {
    const blob = await squareJpeg(file)
    path = `${organizationId}/${contactId}/${crypto.randomUUID()}.jpg`
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false })
    if (uploadError) throw uploadError
  }
  const { data, error } = await supabase.from('contacts').update({ photo_path: path }).eq('id', contactId).select('id').single()
  if (error || !data) {
    // Sin permiso o sin conexión: no dejar la imagen nueva huérfana.
    if (path) await supabase.storage.from(BUCKET).remove([path])
    throw error ?? new Error('No se pudo guardar la foto')
  }
  // La anterior ya no la usa nadie; si no se puede borrar, solo queda huérfana.
  if (previousPath && previousPath !== path) {
    urlCache.delete(previousPath)
    await supabase.storage.from(BUCKET).remove([previousPath]).catch(() => undefined)
  }
  return path
}

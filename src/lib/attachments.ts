import { supabase } from './supabase'
import type { AssociableType } from './associationRepository'

/** Debe coincidir con el bucket `record-attachments` y la tabla `attachments`. */
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024
const BUCKET = 'record-attachments'

/** Extensión → tipo de contenido. El navegador a veces no informa el tipo (p. ej. .zip en Windows). */
const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  pdf: 'application/pdf',
  zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

export const ACCEPTED_EXTENSIONS = Object.keys(MIME_BY_EXTENSION)
export const ACCEPT_ATTRIBUTE = ACCEPTED_EXTENSIONS.map((ext) => `.${ext}`).join(',')

/**
 * Audios: solo como adjunto de una nota (evidencia de conversaciones con el cliente).
 * Deben coincidir con 20261204090000_note_audio_attachments.sql. .opus es la nota
 * de voz de WhatsApp.
 */
const AUDIO_MIME_BY_EXTENSION: Record<string, string> = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', webm: 'audio/webm', aac: 'audio/aac',
}
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024
export const MAX_AUDIO_SECONDS = 30 * 60
export const NOTE_ACCEPT_ATTRIBUTE = [...ACCEPTED_EXTENSIONS, ...Object.keys(AUDIO_MIME_BY_EXTENSION)].map((ext) => `.${ext}`).join(',')

export type Attachment = {
  id: string
  objectType: AssociableType
  objectId: string
  fileName: string
  mimeType: string
  sizeBytes: number
  storagePath: string
  createdAt: string
  createdBy: string
  /** Nota de la que viene el adjunto, si se adjuntó al escribirla. */
  activityId?: string
  /** Campo de tipo «Archivos» al que pertenece. */
  customFieldId?: string
}

type AttachmentRow = {
  id: string; contact_id: string | null; company_id: string | null; deal_id: string | null
  file_name: string; mime_type: string; size_bytes: number; storage_path: string; created_at: string; created_by: string
  activity_id: string | null; custom_field_id: string | null
}
const COLUMNS = 'id,contact_id,company_id,deal_id,file_name,mime_type,size_bytes,storage_path,created_at,created_by,activity_id,custom_field_id'

function fromRow(row: AttachmentRow): Attachment {
  return {
    id: row.id,
    objectType: row.deal_id ? 'deal' : row.company_id ? 'company' : 'contact',
    objectId: (row.deal_id ?? row.company_id ?? row.contact_id)!,
    fileName: row.file_name, mimeType: row.mime_type, sizeBytes: Number(row.size_bytes),
    storagePath: row.storage_path, createdAt: row.created_at, createdBy: row.created_by,
    activityId: row.activity_id ?? undefined, customFieldId: row.custom_field_id ?? undefined,
  }
}

const extensionOf = (name: string) => name.toLowerCase().split('.').pop() ?? ''

/** Mensaje de error si el archivo no se puede adjuntar, o null si es válido. */
export function attachmentError(file: File): string | null {
  if (!MIME_BY_EXTENSION[extensionOf(file.name)]) return 'Tipo no permitido. Usa imágenes, PDF, Word, Excel, PowerPoint o ZIP.'
  if (file.size === 0) return 'El archivo está vacío.'
  if (file.size > MAX_ATTACHMENT_BYTES) return 'Supera el máximo de 20 MB.'
  if (file.name.length > 255) return 'El nombre del archivo es demasiado largo.'
  return null
}

/** Como attachmentError, pero para una nota: también acepta audios de hasta 25 MB y 30 minutos. */
export async function noteAttachmentError(file: File): Promise<string | null> {
  if (!AUDIO_MIME_BY_EXTENSION[extensionOf(file.name)]) {
    return MIME_BY_EXTENSION[extensionOf(file.name)] ? attachmentError(file) : 'Tipo no permitido. Usa imágenes, PDF, Word, Excel, PowerPoint, ZIP o audio.'
  }
  if (file.size === 0) return 'El archivo está vacío.'
  if (file.size > MAX_AUDIO_BYTES) return 'Supera el máximo de 25 MB para audios.'
  if (file.name.length > 255) return 'El nombre del archivo es demasiado largo.'
  const seconds = await audioDuration(file)
  if (seconds === null) return 'No se pudo leer la duración del audio. Prueba con otro formato (mp3 o m4a).'
  if (seconds > MAX_AUDIO_SECONDS) return 'Supera el máximo de 30 minutos para audios.'
  return null
}

/** Duración en segundos que informa el navegador, o null si no puede leer el audio. */
function audioDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const audio = document.createElement('audio')
    const url = URL.createObjectURL(file)
    const done = (seconds: number | null) => { URL.revokeObjectURL(url); audio.removeAttribute('src'); resolve(seconds) }
    const timer = window.setTimeout(() => done(null), 10000)
    const finish = (seconds: number | null) => { window.clearTimeout(timer); done(seconds) }
    audio.preload = 'metadata'
    audio.onerror = () => finish(null)
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration)) { finish(audio.duration); return }
      // Las grabaciones .webm a veces no traen la duración: se obtiene saltando al final.
      audio.ondurationchange = () => { if (Number.isFinite(audio.duration)) finish(audio.duration) }
      audio.currentTime = Number.MAX_SAFE_INTEGER
    }
    audio.src = url
  })
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.0', '')} MB`
}

/** Adjuntos activos de un registro (incluye los que vienen de sus notas). */
export async function loadRecordAttachments(objectType: AssociableType, objectId: string) {
  const { data, error } = await supabase.from('attachments').select(COLUMNS)
    .eq(`${objectType}_id`, objectId).is('deleted_at', null).order('created_at', { ascending: false })
  if (error) throw error
  return (data as AttachmentRow[]).map(fromRow)
}

/** Adjuntos de unas notas o con ciertos ids (para pintar una página de la cronología). */
export async function loadAttachmentsFor(activityIds: string[], attachmentIds: string[]) {
  if (!activityIds.length && !attachmentIds.length) return []
  const filters = [
    activityIds.length ? `activity_id.in.(${activityIds.join(',')})` : '',
    attachmentIds.length ? `id.in.(${attachmentIds.join(',')})` : '',
  ].filter(Boolean).join(',')
  // Incluye archivados para mostrar «ya no disponible» en lugar de nada.
  const { data, error } = await supabase.from('attachments').select(`${COLUMNS},deleted_at`).or(filters)
  if (error) throw error
  return (data as (AttachmentRow & { deleted_at: string | null })[]).filter((row) => !row.deleted_at).map(fromRow)
}

/** Sube el archivo al bucket privado y registra la fila que lo asocia al registro. */
export async function uploadAttachment(organizationId: string, userId: string, objectType: AssociableType, objectId: string, file: File, activityId?: string, customFieldId?: string) {
  const contentType = MIME_BY_EXTENSION[extensionOf(file.name)] ?? AUDIO_MIME_BY_EXTENSION[extensionOf(file.name)]
  // El nombre del objeto no lleva caracteres que Storage rechace; el nombre original queda en la tabla.
  const safeName = file.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(-120)
  const path = `${organizationId}/${objectType}/${objectId}/${crypto.randomUUID()}-${safeName}`
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file, { contentType, upsert: false })
  if (uploadError) throw uploadError
  const { data, error } = await supabase.from('attachments').insert({
    organization_id: organizationId, created_by: userId, [`${objectType}_id`]: objectId,
    storage_path: path, file_name: file.name, mime_type: contentType, size_bytes: file.size,
    activity_id: activityId ?? null, custom_field_id: customFieldId ?? null,
  }).select(COLUMNS).single()
  if (error) throw error
  return fromRow(data as AttachmentRow)
}

/** URL temporal (1 minuto) para ver o descargar un adjunto del bucket privado. */
export async function attachmentUrl(attachment: Attachment, download = false) {
  const { data, error } = await supabase.storage.from(BUCKET)
    .createSignedUrl(attachment.storagePath, 60, download ? { download: attachment.fileName } : undefined)
  if (error || !data) throw error ?? new Error('No se pudo abrir el archivo')
  return data.signedUrl
}

/** Imagen que el navegador muestra (capturas pegadas en una nota, fotos…). */
export function isImageAttachment(attachment: Pick<Attachment, 'fileName'>) {
  return ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(extensionOf(attachment.fileName))
}

/** Word que se puede ver dentro del CRM. El .doc antiguo (binario) no: se descarga. */
export function isWordPreviewable(attachment: Pick<Attachment, 'fileName'>) {
  return extensionOf(attachment.fileName) === 'docx'
}

/** URLs firmadas de varios adjuntos a la vez (para mostrar imágenes), por ruta. */
export async function attachmentUrls(paths: string[], seconds = 3600) {
  if (!paths.length) return {}
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, seconds)
  if (error) throw error
  const urls: Record<string, string> = {}
  for (const item of data ?? []) if (item.path && item.signedUrl) urls[item.path] = item.signedUrl
  return urls
}

export async function archiveAttachment(attachmentId: string, userId: string) {
  const { error, count } = await supabase.from('attachments')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId }, { count: 'exact' }).eq('id', attachmentId)
  if (error) throw error
  if (!count) throw new Error('Solo quien lo subió o el superadministrador puede quitarlo')
}

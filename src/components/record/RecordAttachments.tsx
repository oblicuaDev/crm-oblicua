import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../context/useAuth'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import type { AssociableType } from '../../lib/associationRepository'
import { ACCEPT_ATTRIBUTE, attachmentError, attachmentUrls, formatBytes, isImageAttachment, type Attachment } from '../../lib/attachments'
import { useAttachmentOpener } from '../../hooks/useAttachmentOpener'
import { Button, Card, ConfirmDialog, Drawer } from '../ui'
import { formatDate } from '../../lib/format'
import type { CustomField } from '../../types'
import { useRecordAttachments } from '../../hooks/useRecordData'
import { ArchiveIcon, FileIcon, ImageIcon, PaperclipIcon, SheetIcon, SlidesIcon } from '../icons'

function FileTypeIcon({ name, className = 'w-4 h-4 shrink-0 text-navy-500' }: { name: string; className?: string }) {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  const Icon = ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext) ? ImageIcon
    : ext === 'zip' ? ArchiveIcon
      : ext.startsWith('xls') ? SheetIcon
        : ext.startsWith('ppt') ? SlidesIcon
          : FileIcon
  return <Icon className={className} />
}

/** Adjuntos de una nota: las imágenes se ven dentro de la nota; el resto, como chips. Clic para abrir o ampliar. */
export function NoteAttachments({ attachments }: { attachments: Attachment[] }) {
  const { open, viewer } = useAttachmentOpener()
  const images = attachments.filter(isImageAttachment)
  const files = attachments.filter((attachment) => !isImageAttachment(attachment))
  const [urls, setUrls] = useState<Record<string, string>>({})
  const paths = images.map((image) => image.storagePath).join('|')
  useEffect(() => {
    if (!paths) return
    let cancelled = false
    attachmentUrls(paths.split('|')).then((map) => { if (!cancelled) setUrls(map) }).catch(() => undefined)
    return () => { cancelled = true }
  }, [paths])
  return <>
    {images.length > 0 && <div className="mt-3 flex flex-wrap gap-2" aria-label="Imágenes de la nota">
      {images.map((image) => <button key={image.id} type="button" onClick={() => { void open(image) }} title={`Ampliar ${image.fileName}`}
        className="block overflow-hidden rounded-md border border-border-light bg-canvas hover:border-link-500 focus-visible:border-link-500">
        {urls[image.storagePath]
          ? <img src={urls[image.storagePath]} alt={image.fileName} loading="lazy" className="block max-h-72 max-w-full sm:max-w-md object-contain" />
          : <span className="flex h-24 w-40 items-center justify-center text-xs text-navy-500"><ImageIcon className="w-5 h-5" /></span>}
      </button>)}
    </div>}
    {files.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Adjuntos de la nota">
      {files.map((attachment) => <button key={attachment.id} type="button" title={`Abrir ${attachment.fileName}`} onClick={() => { void open(attachment) }}
        className="inline-flex items-center gap-1 rounded-full border border-border-light bg-card px-3 py-1 text-xs text-link-600 hover:bg-canvas hover:underline">
        <FileTypeIcon name={attachment.fileName} className="w-3.5 h-3.5 shrink-0 text-navy-500" />
        <span className="max-w-56 truncate">{attachment.fileName}</span>
        <span className="text-navy-500">{formatBytes(attachment.sizeBytes)}</span>
      </button>)}
    </div>}
    {viewer}
  </>
}

function AttachmentRow({ item, onOpen, onRemove }: { item: Attachment; onOpen: (download: boolean) => void; onRemove?: () => void }) {
  return <div className="group/item relative flex items-start gap-2 rounded-md border border-border-light p-2.5 pr-14 hover:bg-canvas">
    <FileTypeIcon name={item.fileName} className="w-5 h-5 shrink-0 text-navy-500" />
    <div className="min-w-0">
      <button type="button" onClick={() => onOpen(false)} className="block text-left text-sm font-medium text-link-500 hover:underline break-all">{item.fileName}</button>
      <p className="text-xs text-navy-500">{formatBytes(item.sizeBytes)} · {formatDate(item.createdAt)}{item.activityId && ' · desde una nota'}</p>
    </div>
    <div className="absolute right-2 top-2 flex gap-2 opacity-0 group-hover/item:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
      <button type="button" onClick={() => onOpen(true)} aria-label={`Descargar ${item.fileName}`} title="Descargar" className="text-navy-500 hover:text-navy-700">↓</button>
      {onRemove && <button type="button" onClick={onRemove} aria-label={`Quitar ${item.fileName}`} title="Quitar adjunto" className="text-navy-500 hover:text-danger-500">×</button>}
    </div>
  </div>
}

type Upload = { key: string; name: string; size: number; status: 'uploading' | 'done' | 'error'; message?: string }

/** Caja «Archivos adjuntos» de una ficha: listar, abrir, descargar, adjuntar y quitar. */
export default function RecordAttachments({ objectType, objectId }: { objectType: AssociableType; objectId: string }) {
  const { removeAttachment, currentUser } = useCrm()
  const { profile } = useAuth()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [removing, setRemoving] = useState<Attachment | null>(null)
  const [busy, setBusy] = useState(false)
  // Solo los adjuntos de este registro, consultados al abrir la ficha.
  const { items, loading } = useRecordAttachments(objectType, objectId)

  const { open: openFile, viewer } = useAttachmentOpener()

  async function confirmRemove() {
    if (!removing) return
    setBusy(true)
    try {
      await removeAttachment(removing)
      toast.success('Adjunto quitado', { description: removing.fileName })
      setRemoving(null)
    } catch {
      toast.error('No se pudo quitar el adjunto', { description: 'Solo quien lo subió o el superadministrador puede quitarlo.' })
    } finally { setBusy(false) }
  }

  return <Card className="overflow-hidden"><details open className="group card-collapse">
    <summary className="cursor-pointer list-none flex items-center gap-2 px-4 py-3 text-base font-semibold text-navy-700">
      <span aria-hidden="true" className="text-navy-500 text-xs -rotate-90 group-open:rotate-0">▾</span>
      <span className="whitespace-nowrap">Archivos adjuntos <span className="font-normal text-navy-500">({items.length})</span></span>
      <button type="button" onClick={(event) => { event.preventDefault(); setOpen(true) }}
        className="ml-auto flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-link-600 hover:bg-canvas">
        <span className="text-base leading-none">+</span> Agregar
      </button>
    </summary>
    <div className="card-collapse-body"><div className="px-3 pb-3 space-y-2">
      {loading && items.length === 0 && <p className="text-xs text-navy-500 px-1">Cargando…</p>}
      {!loading && items.length === 0 && <p className="text-xs text-navy-500 px-1">Sin archivos adjuntos.</p>}
      {items.map((item) => {
        const canRemove = item.createdBy === currentUser.id || profile?.role === 'superadmin'
        return <AttachmentRow key={item.id} item={item} onOpen={(download) => { void openFile(item, download) }} onRemove={canRemove ? () => setRemoving(item) : undefined} />
      })}
    </div></div>
    {open && <AttachDrawer objectType={objectType} objectId={objectId} onClose={() => setOpen(false)} />}
    {viewer}
    <ConfirmDialog open={Boolean(removing)} busy={busy} title="Quitar adjunto" confirmLabel="Quitar"
      message={<>¿Quitar <strong>{removing?.fileName}</strong> de este registro?</>}
      onCancel={() => setRemoving(null)} onConfirm={() => { void confirmRemove() }} />
  </details></Card>
}

/** Campos de tipo «Archivos» de un registro: cada uno adjunta y lista sus documentos. */
export function FileFields({ objectType, objectId, fields }: { objectType: AssociableType; objectId: string; fields: CustomField[] }) {
  const { addAttachment, removeAttachment, currentUser } = useCrm()
  const { profile } = useAuth()
  const toast = useToast()
  const { items, loading } = useRecordAttachments(objectType, objectId)
  const [uploadingField, setUploadingField] = useState<string | null>(null)
  const [removing, setRemoving] = useState<Attachment | null>(null)
  const [busy, setBusy] = useState(false)

  async function upload(field: CustomField, input: HTMLInputElement) {
    const files = [...(input.files ?? [])]
    input.value = ''
    setUploadingField(field.id)
    let done = 0
    // De a uno para no saturar la conexión con archivos grandes.
    for (const file of files) {
      const error = attachmentError(file)
      if (error) { toast.error(`No se adjuntó ${file.name}`, { description: error }); continue }
      try {
        await addAttachment(objectType, objectId, file, field.id)
        done++
      } catch {
        toast.error(`No se pudo subir ${file.name}`, { description: 'Revisa la conexión e inténtalo de nuevo.' })
      }
    }
    setUploadingField(null)
    if (done) toast.success(done === 1 ? 'Archivo adjuntado' : `${done} archivos adjuntados`, { description: field.label })
  }

  const { open, viewer } = useAttachmentOpener()

  async function confirmRemove() {
    if (!removing) return
    setBusy(true)
    try {
      await removeAttachment(removing)
      toast.success('Adjunto quitado', { description: removing.fileName })
      setRemoving(null)
    } catch {
      toast.error('No se pudo quitar el adjunto', { description: 'Solo quien lo subió o el superadministrador puede quitarlo.' })
    } finally { setBusy(false) }
  }

  return <>
    {fields.map((field) => {
      const files = items.filter((item) => item.customFieldId === field.id)
      const uploading = uploadingField === field.id
      return <div key={field.id}>
        <div className="flex items-center gap-2 mb-1">
          <p className="text-xs text-navy-500">{field.label}</p>
          <label className={`ml-auto text-xs font-medium text-link-600 ${uploading ? 'opacity-60' : 'cursor-pointer hover:underline'}`}>
            {uploading ? 'Subiendo…' : '+ Agregar'}
            <input type="file" multiple disabled={uploading} accept={ACCEPT_ATTRIBUTE} aria-label={`Adjuntar a ${field.label}`} className="sr-only"
              onChange={(event) => { void upload(field, event.target) }} />
          </label>
        </div>
        {files.length === 0
          ? <p className="text-sm text-navy-500">{loading ? 'Cargando…' : '—'}</p>
          : <div className="space-y-1.5">{files.map((item) => <AttachmentRow key={item.id} item={item} onOpen={(download) => { void open(item, download) }}
            onRemove={item.createdBy === currentUser.id || profile?.role === 'superadmin' ? () => setRemoving(item) : undefined} />)}</div>}
      </div>
    })}
    <ConfirmDialog open={Boolean(removing)} busy={busy} title="Quitar adjunto" confirmLabel="Quitar"
      message={<>¿Quitar <strong>{removing?.fileName}</strong> de este registro?</>}
      onCancel={() => setRemoving(null)} onConfirm={() => { void confirmRemove() }} />
    {viewer}
  </>
}

/** Panel derecho para adjuntar: arrastrar y soltar o buscar en la computadora. */
function AttachDrawer({ objectType, objectId, onClose }: { objectType: AssociableType; objectId: string; onClose: () => void }) {
  const { addAttachment } = useCrm()
  const toast = useToast()
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const [uploads, setUploads] = useState<Upload[]>([])
  const uploading = uploads.some((u) => u.status === 'uploading')

  function patch(key: string, change: Partial<Upload>) {
    setUploads((prev) => prev.map((u) => (u.key === key ? { ...u, ...change } : u)))
  }

  async function handle(files: FileList | File[]) {
    const list = [...files]
    if (!list.length) return
    const queued = list.map((file) => ({ file, key: `${file.name}-${file.size}-${crypto.randomUUID()}`, error: attachmentError(file) }))
    setUploads((prev) => [...queued.map(({ file, key, error }) => ({
      key, name: file.name, size: file.size, status: error ? 'error' as const : 'uploading' as const, message: error ?? undefined,
    })), ...prev])
    let done = 0
    // De a uno para no saturar la conexión con archivos grandes.
    for (const item of queued.filter((q) => !q.error)) {
      try {
        await addAttachment(objectType, objectId, item.file)
        patch(item.key, { status: 'done' })
        done++
      } catch {
        patch(item.key, { status: 'error', message: 'No se pudo subir. Revisa la conexión e inténtalo de nuevo.' })
      }
    }
    if (done) toast.success(done === 1 ? 'Archivo adjuntado' : `${done} archivos adjuntados`)
    if (inputRef.current) inputRef.current.value = ''
  }

  return <Drawer open title="Adjuntar archivos" onClose={() => { if (!uploading) onClose() }}
    footer={<div className="flex justify-end"><Button variant="primary" disabled={uploading} onClick={onClose}>{uploading ? 'Subiendo…' : 'Listo'}</Button></div>}>
    <div className="space-y-4">
      <label
        onDragOver={(event) => { event.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event) => { event.preventDefault(); setDragOver(false); void handle(event.dataTransfer.files) }}
        className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-10 text-center transition-colors ${dragOver ? 'border-link-500 bg-link-500/5' : 'border-border hover:border-link-500'}`}
      >
        <PaperclipIcon className="w-7 h-7 mx-auto text-navy-500" />
        <span className="text-sm font-medium text-navy-700">Arrastra los archivos aquí</span>
        <span className="text-sm text-link-600 underline">o búscalos en tu computadora</span>
        <span className="text-xs text-navy-500">Imágenes, PDF, Word, Excel, PowerPoint o ZIP · máximo 20 MB por archivo</span>
        <input ref={inputRef} type="file" multiple accept={ACCEPT_ATTRIBUTE} className="sr-only" onChange={(event) => { if (event.target.files) void handle(event.target.files) }} />
      </label>

      {uploads.length > 0 && <ul className="space-y-2">
        {uploads.map((u) => <li key={u.key} className="flex items-start gap-2 rounded-md border border-border-light px-3 py-2">
          <FileTypeIcon name={u.name} className="w-5 h-5 shrink-0 text-navy-500" />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-navy-700 break-all">{u.name}</p>
            <p className={`text-xs ${u.status === 'error' ? 'text-danger-500' : 'text-navy-500'}`}>
              {formatBytes(u.size)} · {u.status === 'uploading' ? 'Subiendo…' : u.status === 'done' ? 'Adjuntado ✓' : u.message}
            </p>
          </div>
        </li>)}
      </ul>}
    </div>
  </Drawer>
}

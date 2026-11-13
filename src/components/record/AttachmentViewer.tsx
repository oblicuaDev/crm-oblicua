import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { attachmentUrl, isWordPreviewable, type Attachment } from '../../lib/attachments'
import { closeOnEscape, useDialogFocus } from '../../hooks/useDialog'

/** Visor a pantalla casi completa de una imagen o un documento de Word. */
export default function AttachmentViewer({ attachment, onClose, onDownload }: { attachment: Attachment; onClose: () => void; onDownload: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [imageUrl, setImageUrl] = useState('')
  const word = isWordPreviewable(attachment)
  useDialogFocus(true, ref)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const url = await attachmentUrl(attachment)
        if (!word) {
          if (!cancelled) { setImageUrl(url); setState('ready') }
          return
        }
        // La librería solo se descarga la primera vez que alguien abre un Word.
        const [{ renderAsync }, response] = await Promise.all([import('docx-preview'), fetch(url)])
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const blob = await response.blob()
        if (cancelled || !bodyRef.current) return
        bodyRef.current.replaceChildren()
        await renderAsync(blob, bodyRef.current, undefined, {
          className: 'docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true,
          renderHeaders: true, renderFooters: true, renderFootnotes: true, renderEndnotes: true,
          // Sin URLs blob: las imágenes del documento quedan dentro del HTML y se liberan al cerrar.
          useBase64URL: true,
        })
        if (!cancelled) setState('ready')
      } catch {
        if (!cancelled) setState('error')
      }
    })()
    return () => { cancelled = true }
  }, [attachment, word])

  return createPortal(
    <div className="fixed inset-0 z-[80] flex flex-col bg-navy-900/70 animate-[fade-in_0.15s_ease-out]" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={`Vista previa de ${attachment.fileName}`} tabIndex={-1} onKeyDown={closeOnEscape(onClose)}
        className="m-2 sm:m-6 flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg bg-card shadow-2xl focus:outline-none">
        <div className="flex items-center gap-3 border-b border-border-light px-4 py-2.5">
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-navy-700" title={attachment.fileName}>{attachment.fileName}</h2>
          <button type="button" onClick={onDownload} className="rounded-full border border-border-light px-3 py-1 text-xs font-medium text-navy-700 hover:bg-canvas">Descargar</button>
          <button type="button" onClick={onClose} aria-label="Cerrar vista previa" className="w-8 h-8 rounded-full text-xl leading-none text-navy-500 hover:bg-canvas">×</button>
        </div>
        <div className="relative min-h-0 flex-1 overflow-auto bg-canvas">
          {state === 'loading' && <p role="status" className="absolute inset-x-0 top-10 text-center text-sm text-navy-500">Cargando vista previa…</p>}
          {state === 'error' && <div role="alert" className="absolute inset-x-0 top-10 px-4 text-center text-sm text-navy-500">
            No se pudo mostrar la vista previa de este archivo.{' '}
            <button type="button" onClick={onDownload} className="text-link-600 underline">Descargarlo</button>
          </div>}
          {word
            ? <div ref={bodyRef} className={state === 'ready' ? undefined : 'invisible'} />
            : imageUrl && <div className="flex min-h-full items-center justify-center p-4">
              <img src={imageUrl} alt={attachment.fileName} className="max-h-full max-w-full object-contain shadow" />
            </div>}
        </div>
      </div>
    </div>,
    document.body,
  )
}

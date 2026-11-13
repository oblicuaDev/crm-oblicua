import { useState } from 'react'
import { useToast } from '../context/ToastContext'
import { attachmentUrl, isImageAttachment, isWordPreviewable, type Attachment } from '../lib/attachments'
import AttachmentViewer from '../components/record/AttachmentViewer'

/**
 * Abre un adjunto sin descargarlo cuando se puede: las imágenes y los Word (.docx)
 * se ven en un visor dentro del CRM; los PDF, en una pestaña nueva (el navegador
 * los muestra). Lo demás (Excel, ZIP, .doc antiguos…) se abre o descarga como antes.
 * Descargar es siempre una acción aparte.
 */
export function useAttachmentOpener() {
  const toast = useToast()
  const [viewing, setViewing] = useState<Attachment | null>(null)

  async function open(attachment: Attachment, download = false) {
    if (!download && (isWordPreviewable(attachment) || isImageAttachment(attachment))) { setViewing(attachment); return }
    try { window.open(await attachmentUrl(attachment, download), '_blank', 'noopener') }
    catch { toast.error('No se pudo abrir el archivo') }
  }

  const viewer = viewing ? <AttachmentViewer attachment={viewing} onClose={() => setViewing(null)}
    onDownload={() => { void open(viewing, true) }} /> : null
  return { open, viewer }
}

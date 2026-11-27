import { useEffect, useRef, useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { richTextPlain, sanitizeRichText } from '../lib/richText'
import { Button } from './ui'
import { NOTE_ACCEPT_ATTRIBUTE, formatBytes, noteAttachmentError } from '../lib/attachments'
import type { ActivityTarget } from '../lib/activityRepository'
import { recordHit, useGlobalSearch, useRecord, useRecordSearch, useRecordsById } from '../hooks/useRecordData'
import { LinkIcon, PaperclipIcon } from './icons'
import { useMentions } from './MentionPicker'

type Option = ActivityTarget & { title: string; subtitle: string }

/** Fecha y hora local actual en el formato de <input type="datetime-local">. */
function nowLocal() {
  const date = new Date()
  date.setSeconds(0, 0)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

/**
 * Ventana flotante para crear una nota o registrar una reunión o una llamada.
 * Arranca abajo a la derecha y se puede arrastrar por toda la interfaz desde su
 * barra de título. La reunión suma título, fecha y hora y los contactos que
 * participaron; la llamada, su contacto, si fue entrante o saliente y la fecha
 * y hora (un mensaje de WhatsApp tiene los mismos campos). Las notas de estas
 * actividades son opcionales.
 */
export default function NoteComposer({ kind = 'note', target: initialTarget, onClose }: { kind?: 'note' | 'meeting' | 'call' | 'whatsapp'; target?: ActivityTarget; onClose: () => void }) {
  const { addNote, addMeeting, addCall } = useCrm()
  const meeting = kind === 'meeting'
  // Llamada y WhatsApp comparten campos; solo cambia el tipo y los textos.
  const call = kind === 'call' || kind === 'whatsapp'
  const whatsapp = kind === 'whatsapp'
  const name = meeting ? 'Reunión' : whatsapp ? 'WhatsApp' : call ? 'Llamada' : 'Nota'
  const callNoun = whatsapp ? 'el mensaje de WhatsApp' : 'la llamada'
  const ofCall = whatsapp ? 'del mensaje de WhatsApp' : 'de la llamada'
  const [direction, setDirection] = useState<'inbound' | 'outbound'>('outbound')
  const [title, setTitle] = useState('')
  const [when, setWhen] = useState(nowLocal)
  // Desde la ficha de un contacto, ese contacto ya participó (o es el de la llamada).
  const [participantIds, setParticipantIds] = useState<string[]>((meeting || call) && initialTarget?.objectType === 'contact' ? [initialTarget.id] : [])
  const [participantQuery, setParticipantQuery] = useState('')
  const participantSearch = useRecordSearch('contact', participantQuery, 6, (meeting || call) && Boolean(participantQuery.trim()))
  const participants = useRecordsById('contact', participantIds).records
  const toast = useToast()
  const [targetRef, setTargetRef] = useState<ActivityTarget | null>(initialTarget ?? null)
  const [query, setQuery] = useState('')
  const [hasText, setHasText] = useState(false)
  const [busy, setBusy] = useState(false)
  // Archivos por adjuntar: se suben al crear la nota.
  const [files, setFiles] = useState<File[]>([])
  const [fileErrors, setFileErrors] = useState<string[]>([])
  const [dragOver, setDragOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  async function addFiles(list: FileList | File[], pasted = false) {
    // Copia antes de limpiar el input: la lista del input se vacía con él.
    const pending = [...list]
    if (fileInputRef.current) fileInputRef.current.value = ''
    const accepted: File[] = []
    const errors: string[] = []
    // Los audios tardan un instante: el navegador lee su duración.
    for (const file of pending) {
      const error = await noteAttachmentError(file)
      if (error) errors.push(`${file.name}: ${error}`)
      else accepted.push(file)
    }
    setFiles((prev) => [...prev, ...accepted])
    setFileErrors(errors)
    if (pasted && accepted.length) toast.success(accepted.length === 1 ? 'Imagen agregada a la nota' : `${accepted.length} imágenes agregadas a la nota`)
  }
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState('https://')
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const windowRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const savedRange = useRef<Range | null>(null)
  // @ para mencionar a alguien del equipo: la base le deja una notificación al guardar.
  const mentions = useMentions(editorRef, () => setHasText(Boolean(richTextPlain(editorRef.current?.innerHTML ?? ''))))
  // «Para»: búsqueda en la base; el destino elegido se pide por id.
  const { hits: matches } = useGlobalSearch(query, 4)
  const targetRecord = useRecord(targetRef?.objectType ?? 'contact', targetRef?.id).record
  const target: Option | undefined = targetRef && targetRecord ? { ...recordHit(targetRef.objectType, targetRecord), objectType: targetRef.objectType } : undefined

  // Arrastre desde la barra de título, limitado al tamaño de la ventana del navegador.
  function startDrag(event: React.PointerEvent) {
    if ((event.target as HTMLElement).closest('button')) return
    const box = windowRef.current?.getBoundingClientRect()
    if (!box) return
    const offsetX = event.clientX - box.left
    const offsetY = event.clientY - box.top
    function move(e: PointerEvent) {
      setPosition({
        x: Math.min(Math.max(0, e.clientX - offsetX), window.innerWidth - box!.width),
        y: Math.min(Math.max(0, e.clientY - offsetY), window.innerHeight - 48),
      })
    }
    function stop() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    event.preventDefault()
  }

  function format(command: 'bold' | 'italic' | 'underline') {
    editorRef.current?.focus()
    document.execCommand(command)
  }

  function openLink() {
    const selection = window.getSelection()
    if (selection && selection.rangeCount && editorRef.current?.contains(selection.anchorNode)) {
      savedRange.current = selection.getRangeAt(0).cloneRange()
    }
    setLinkUrl('https://')
    setLinkOpen(true)
  }

  function applyLink() {
    const url = linkUrl.trim()
    setLinkOpen(false)
    if (!/^(https?:\/\/|mailto:)\S+$/i.test(url)) return
    editorRef.current?.focus()
    const selection = window.getSelection()
    if (savedRange.current && selection) { selection.removeAllRanges(); selection.addRange(savedRange.current) }
    if (selection && !selection.isCollapsed) document.execCommand('createLink', false, url)
    else document.execCommand('insertHTML', false, `<a href="${url.replace(/"/g, '&quot;')}">${url.replace(/</g, '&lt;')}</a>`)
    setHasText(Boolean(richTextPlain(editorRef.current?.innerHTML ?? '')))
  }

  async function submit() {
    const html = sanitizeRichText(editorRef.current?.innerHTML ?? '')
    if (meeting) {
      if (!target || !title.trim() || !when) return
      setBusy(true)
      try {
        const { failed } = await addMeeting({ objectType: target.objectType, id: target.id },
          { title, occurredAt: new Date(when).toISOString(), participantIds }, richTextPlain(html) ? html : '', files)
        if (failed.length) toast.warning('Reunión registrada, pero algunos adjuntos no se subieron', { description: failed.join(', ') })
        else toast.success('Reunión registrada', { description: `${title.trim()} · Para ${target.title}` })
        onClose()
      } catch {
        toast.error('No se pudo registrar la reunión', { description: 'Revisa la conexión e inténtalo de nuevo.' })
        setBusy(false)
      }
      return
    }
    if (call) {
      if (!target || participantIds.length !== 1 || !when) return
      setBusy(true)
      try {
        const { failed } = await addCall({ objectType: target.objectType, id: target.id },
          { channel: whatsapp ? 'whatsapp' : 'call', contactId: participantIds[0], direction, occurredAt: new Date(when).toISOString() }, richTextPlain(html) ? html : '', files)
        if (failed.length) toast.warning(`${whatsapp ? 'WhatsApp registrado' : 'Llamada registrada'}, pero algunos adjuntos no se subieron`, { description: failed.join(', ') })
        else toast.success(whatsapp ? 'WhatsApp registrado' : 'Llamada registrada', { description: `Con ${participants[0] ? `${participants[0].firstName} ${participants[0].lastName}` : 'el contacto'} · Para ${target.title}` })
        onClose()
      } catch {
        toast.error(`No se pudo registrar ${callNoun}`, { description: 'Revisa la conexión e inténtalo de nuevo.' })
        setBusy(false)
      }
      return
    }
    if (!target || (!richTextPlain(html) && !files.length)) return
    // La nota necesita texto: si solo lleva adjuntos (p. ej. un pantallazo pegado), se describe sola.
    const body = richTextPlain(html) ? html : `<p>${files.length === 1 ? 'Archivo adjunto' : `${files.length} archivos adjuntos`}</p>`
    setBusy(true)
    try {
      const { failed } = await addNote({ objectType: target.objectType, id: target.id }, body, files)
      if (failed.length) toast.warning('Nota creada, pero algunos adjuntos no se subieron', { description: failed.join(', ') })
      else toast.success('Nota creada', { description: files.length ? `Para ${target.title} · ${files.length} ${files.length === 1 ? 'adjunto' : 'adjuntos'}` : `Para ${target.title}` })
      onClose()
    } catch {
      toast.error('No se pudo crear la nota', { description: 'Revisa la conexión e inténtalo de nuevo.' })
      setBusy(false)
    }
  }

  const canSubmit = Boolean(target) && !busy && (meeting ? Boolean(title.trim() && when) : call ? Boolean(participantIds.length === 1 && when) : hasText || files.length > 0)
  const toolbarButton = 'w-8 h-8 inline-flex items-center justify-center rounded-full text-sm text-navy-700 hover:bg-canvas'

  return (
    <div
      ref={windowRef}
      role="dialog"
      aria-label={meeting ? 'Registrar reunión' : whatsapp ? 'Registrar mensaje de WhatsApp' : call ? 'Registrar llamada' : 'Crear nota'}
      style={position ? { left: position.x, top: position.y } : { right: 24, bottom: 24 }}
      onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragOver(true) } }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragOver(false) }}
      onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); setDragOver(false); void addFiles(event.dataTransfer.files) } }}
      className={`fixed z-[55] w-[546px] max-w-[calc(100vw-32px)] whitespace-normal bg-card border rounded-lg shadow-2xl flex flex-col ${dragOver ? 'border-link-500 ring-2 ring-link-500/30' : 'border-border'}`}
    >
      {dragOver && <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-card/85 text-sm font-medium text-link-600">Suelta los archivos para adjuntarlos a la nota</div>}
      <div onPointerDown={startDrag} className="flex items-center gap-2 px-4 py-2.5 bg-sidebar text-sidebar-text rounded-t-lg cursor-move select-none">
        <span className="text-sm font-semibold">{name}</span>
        <button type="button" onClick={onClose} aria-label={`Cerrar ${name.toLowerCase()}`} className="ml-auto text-xl leading-none text-white/80 hover:text-white">×</button>
      </div>

      <div className="px-4 py-3 border-b border-border-light">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-navy-500 shrink-0">Para:</span>
          {target ? (
            <span className="flex items-center gap-1 rounded-full bg-canvas border border-border-light pl-3 pr-1 py-0.5 text-navy-700">
              {target.title}
              <button type="button" onClick={() => setTargetRef(null)} aria-label="Quitar registro" className="w-5 h-5 rounded-full text-navy-500 hover:bg-card">×</button>
            </span>
          ) : (
            <div className="relative flex-1">
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar contacto, empresa o negocio…" aria-label="Buscar registro asociado"
                className="w-full rounded-full border border-border-light px-3 py-1 text-sm focus:outline-none focus:border-link-500" />
              {matches.length > 0 && (
                <ul className="absolute left-0 right-0 top-9 z-10 bg-card border border-border-light rounded-lg shadow-lg py-1 max-h-48 overflow-y-auto">
                  {matches.map((c) => (
                    <li key={`${c.objectType}-${c.id}`}>
                      <button type="button" onClick={() => { setTargetRef({ objectType: c.objectType, id: c.id }); setQuery('') }} className="w-full text-left px-3 py-1.5 hover:bg-canvas">
                        <span className="block text-sm text-navy-700">{c.title} <span className="text-xs text-navy-500">· {c.objectType === 'contact' ? 'Contacto' : c.objectType === 'company' ? 'Empresa' : 'Negocio'}</span></span>
                        <span className="block text-xs text-navy-500">{c.subtitle}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      {call && <div className="px-4 py-3 border-b border-border-light space-y-3">
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-navy-500 shrink-0">Contacto:</span>
          {participants[0] ? <span className="flex items-center gap-1 rounded-full bg-canvas border border-border-light pl-3 pr-1 py-0.5 text-navy-700">
            {participants[0].firstName} {participants[0].lastName}
            <button type="button" onClick={() => setParticipantIds([])} aria-label={`Quitar contacto ${ofCall}`} className="w-5 h-5 rounded-full text-navy-500 hover:bg-card">×</button>
          </span> : <div className="relative flex-1 min-w-40">
            <input value={participantQuery} onChange={(e) => setParticipantQuery(e.target.value)} autoFocus placeholder={`Buscar contacto ${ofCall}…`} aria-label={`Buscar contacto ${ofCall}`}
              className="w-full rounded-full border border-border-light px-3 py-1 text-sm focus:outline-none focus:border-link-500" />
            {participantQuery.trim() && <ul className="absolute left-0 right-0 top-9 z-10 bg-card border border-border-light rounded-lg shadow-lg py-1 max-h-48 overflow-y-auto">
              {participantSearch.records.map((c) => <li key={c.id}>
                <button type="button" onClick={() => { setParticipantIds([c.id]); setParticipantQuery('') }} className="w-full text-left px-3 py-1.5 hover:bg-canvas">
                  <span className="block text-sm text-navy-700">{c.firstName} {c.lastName}</span>
                  <span className="block text-xs text-navy-500">{c.email}</span>
                </button>
              </li>)}
              {!participantSearch.loading && participantSearch.records.length === 0 && <li className="px-3 py-1.5 text-xs text-navy-500">Sin contactos que coincidan.</li>}
            </ul>}
          </div>}
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <div className="flex border border-border-light rounded-full overflow-hidden" role="radiogroup" aria-label={`Sentido ${ofCall}`}>
            {([['outbound', 'Saliente'], ['inbound', 'Entrante']] as const).map(([value, text]) => <button key={value} type="button" role="radio" aria-checked={direction === value}
              onClick={() => setDirection(value)}
              className={`px-3 py-1 text-sm ${direction === value ? 'bg-selected text-selected-text' : 'bg-card text-navy-700 hover:bg-canvas'}`}>{text}</button>)}
          </div>
          <label className="flex items-center gap-2 text-navy-500">
            <span className="shrink-0">Fecha y hora:</span>
            <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} required aria-label={`Fecha y hora ${ofCall}`}
              className="rounded-full border border-border-light px-3 py-1 text-sm text-navy-700 focus:outline-none focus:border-link-500" />
          </label>
        </div>
      </div>}

      {meeting && <div className="px-4 py-3 border-b border-border-light space-y-3">
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus placeholder="Título de la reunión" aria-label="Título de la reunión"
          className="w-full text-base font-medium text-navy-700 placeholder:text-navy-300 focus:outline-none" />
        <label className="flex items-center gap-2 text-sm text-navy-500">
          <span className="shrink-0">Fecha y hora:</span>
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} required aria-label="Fecha y hora de la reunión"
            className="rounded-full border border-border-light px-3 py-1 text-sm text-navy-700 focus:outline-none focus:border-link-500" />
        </label>
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-navy-500 shrink-0">Participantes:</span>
          {participants.map((contact) => <span key={contact.id} className="flex items-center gap-1 rounded-full bg-canvas border border-border-light pl-3 pr-1 py-0.5 text-navy-700">
            {contact.firstName} {contact.lastName}
            <button type="button" onClick={() => setParticipantIds((prev) => prev.filter((id) => id !== contact.id))} aria-label={`Quitar a ${contact.firstName} ${contact.lastName}`} className="w-5 h-5 rounded-full text-navy-500 hover:bg-card">×</button>
          </span>)}
          <div className="relative flex-1 min-w-40">
            <input value={participantQuery} onChange={(e) => setParticipantQuery(e.target.value)} placeholder="Agregar contacto…" aria-label="Buscar contacto participante"
              className="w-full rounded-full border border-border-light px-3 py-1 text-sm focus:outline-none focus:border-link-500" />
            {participantQuery.trim() && <ul className="absolute left-0 right-0 top-9 z-10 bg-card border border-border-light rounded-lg shadow-lg py-1 max-h-48 overflow-y-auto">
              {participantSearch.records.filter((c) => !participantIds.includes(c.id)).map((c) => <li key={c.id}>
                <button type="button" onClick={() => { setParticipantIds((prev) => [...prev, c.id]); setParticipantQuery('') }} className="w-full text-left px-3 py-1.5 hover:bg-canvas">
                  <span className="block text-sm text-navy-700">{c.firstName} {c.lastName}</span>
                  <span className="block text-xs text-navy-500">{c.email}</span>
                </button>
              </li>)}
              {!participantSearch.loading && participantSearch.records.every((c) => participantIds.includes(c.id)) && <li className="px-3 py-1.5 text-xs text-navy-500">Sin contactos que coincidan.</li>}
            </ul>}
          </div>
        </div>
      </div>}

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={meeting ? 'Notas de la reunión' : call ? `Notas ${ofCall}` : 'Contenido de la nota'}
        data-placeholder={meeting ? 'Notas de la reunión (opcional)…' : call ? `Notas ${ofCall} (opcional)…` : 'Escribe la nota… (@ para mencionar a alguien; puedes pegar pantallazos)'}
        onInput={() => { setHasText(Boolean(richTextPlain(editorRef.current?.innerHTML ?? ''))); mentions.detect() }}
        onKeyDown={(e) => { mentions.onKeyDown(e) }}
        onClick={mentions.detect}
        onBlur={mentions.close}
        onPaste={(e) => {
          e.preventDefault()
          // Un pantallazo pegado (Impr Pant, recortes) llega como archivo: se adjunta y se ve dentro de la nota.
          const images = Array.from(e.clipboardData.files).filter((file) => file.type.startsWith('image/'))
          if (images.length) {
            const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '.')
            void addFiles(images.map((file, index) => new File([file], `Pantallazo ${stamp}${images.length > 1 ? ` (${index + 1})` : ''}.${file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'}`, { type: file.type })), true)
          }
          const text = e.clipboardData.getData('text/plain')
          if (text) document.execCommand('insertText', false, text)
        }}
        className={`rich-editor ${meeting || call ? 'min-h-40' : 'min-h-56'} max-h-96 overflow-y-auto whitespace-pre-wrap break-words px-4 py-3 text-sm text-navy-700 focus:outline-none [&_a]:text-link-600 [&_a]:underline`}
      />

      {mentions.picker}

      {(files.length > 0 || fileErrors.length > 0) && <div className="px-4 pb-3 space-y-1.5">
        {files.length > 0 && <ul className="flex flex-wrap items-start gap-1.5" aria-label="Adjuntos de la nota">
          {files.map((file, index) => file.type.startsWith('image/')
            ? <li key={`${file.name}-${index}`} className="relative">
              <ImagePreview file={file} />
              <button type="button" disabled={busy} onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))} aria-label={`Quitar ${file.name}`}
                className="absolute -right-1.5 -top-1.5 w-5 h-5 rounded-full border border-border-light bg-card text-xs leading-none text-navy-500 shadow hover:text-danger-500">×</button>
            </li>
            : <li key={`${file.name}-${index}`} className="flex items-center gap-1 rounded-full border border-border-light bg-canvas pl-3 pr-1 py-0.5 text-xs text-navy-700">
            <PaperclipIcon className="w-3.5 h-3.5 shrink-0 text-navy-500" /> <span className="max-w-48 truncate">{file.name}</span> <span className="text-navy-500">{formatBytes(file.size)}</span>
            <button type="button" disabled={busy} onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))} aria-label={`Quitar ${file.name}`} className="w-5 h-5 rounded-full text-navy-500 hover:bg-card">×</button>
          </li>)}
        </ul>}
        {fileErrors.map((error) => <p key={error} role="alert" className="text-xs text-danger-500">{error}</p>)}
      </div>}

      <div className="flex items-center gap-1 px-3 py-1.5 border-t border-border-light">
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('bold')} aria-label="Negrita" title="Negrita" className={`${toolbarButton} font-bold`}>B</button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('italic')} aria-label="Cursiva" title="Cursiva" className={`${toolbarButton} italic`}>I</button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('underline')} aria-label="Subrayado" title="Subrayado" className={`${toolbarButton} underline`}>U</button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={openLink} aria-label="Enlace" title="Enlace" className={toolbarButton}><LinkIcon className="w-4 h-4" /></button>
        <button type="button" onClick={() => fileInputRef.current?.click()} aria-label="Adjuntar archivos" title="Adjuntar archivos (o arrástralos a la nota)" className={toolbarButton}><PaperclipIcon className="w-4 h-4" /></button>
        <input ref={fileInputRef} type="file" multiple accept={NOTE_ACCEPT_ATTRIBUTE} className="sr-only" tabIndex={-1} onChange={(event) => { if (event.target.files) void addFiles(event.target.files) }} />
        {linkOpen && (
          <div className="flex items-center gap-1 ml-1 flex-1">
            <input autoFocus value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} aria-label="URL del enlace"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyLink() } if (e.key === 'Escape') setLinkOpen(false) }}
              className="flex-1 min-w-0 rounded-full border border-border-light px-3 py-1 text-xs focus:outline-none focus:border-link-500" />
            <Button size="sm" onClick={applyLink}>Aplicar</Button>
          </div>
        )}
      </div>

      <div className="flex justify-end px-4 py-3 border-t border-border-light">
        <Button variant="primary" disabled={!canSubmit} onClick={() => { void submit() }}>{busy ? (meeting || call ? 'Registrando…' : 'Creando…') : (meeting ? 'Registrar reunión' : whatsapp ? 'Registrar WhatsApp' : call ? 'Registrar llamada' : 'Crear nota')}</Button>
      </div>
    </div>
  )
}

/** Miniatura de una imagen por adjuntar (p. ej. un pantallazo pegado). */
function ImagePreview({ file }: { file: File }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    // Como data URL: no hay que liberarla al quitar la imagen.
    const reader = new FileReader()
    reader.onload = () => setUrl(typeof reader.result === 'string' ? reader.result : '')
    reader.readAsDataURL(file)
    return () => reader.abort()
  }, [file])
  return <span className="block overflow-hidden rounded-md border border-border-light bg-canvas" title={file.name}>
    {url && <img src={url} alt={file.name} className="block h-20 max-w-40 object-cover" />}
  </span>
}

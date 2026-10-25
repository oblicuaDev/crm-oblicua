import { useMemo, useRef, useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { richTextPlain, sanitizeRichText } from '../lib/richText'
import { Button } from './ui'
import type { ActivityTarget } from '../lib/activityRepository'

type Option = ActivityTarget & { title: string; subtitle: string }

const normalize = (value: string) => value.toLocaleLowerCase('es-CO').normalize('NFD').replace(/[̀-ͯ]/g, '')

/**
 * Ventana flotante para crear una nota. Arranca abajo a la derecha y se
 * puede arrastrar por toda la interfaz desde su barra de título.
 */
export default function NoteComposer({ target: initialTarget, onClose }: { target?: ActivityTarget; onClose: () => void }) {
  const { contacts, companies, deals, addNote } = useCrm()
  const toast = useToast()
  const [targetRef, setTargetRef] = useState<ActivityTarget | null>(initialTarget ?? null)
  const [query, setQuery] = useState('')
  const [hasText, setHasText] = useState(false)
  const [busy, setBusy] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState('https://')
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const windowRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const savedRange = useRef<Range | null>(null)
  // Opciones de «Para»: contactos y empresas con un nombre y un dato secundario.
  const options = useMemo<Option[]>(() => [
    ...contacts.map((c) => ({ objectType: 'contact' as const, id: c.id, title: `${c.firstName} ${c.lastName}`, subtitle: c.email })),
    ...companies.map((c) => ({ objectType: 'company' as const, id: c.id, title: c.name, subtitle: c.domain })),
    ...deals.map((d) => ({ objectType: 'deal' as const, id: d.id, title: d.name, subtitle: 'Negocio' })),
  ], [contacts, companies, deals])
  const target = targetRef ? options.find((o) => o.objectType === targetRef.objectType && o.id === targetRef.id) : undefined

  const matches = useMemo(() => {
    const q = normalize(query.trim())
    if (!q) return []
    return options.filter((o) => normalize(`${o.title} ${o.subtitle}`).includes(q)).slice(0, 8)
  }, [options, query])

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
    if (!target || !richTextPlain(html)) return
    setBusy(true)
    try {
      await addNote({ objectType: target.objectType, id: target.id }, html)
      toast.success('Nota creada', { description: `Para ${target.title}` })
      onClose()
    } catch {
      toast.error('No se pudo crear la nota', { description: 'Revisa la conexión e inténtalo de nuevo.' })
      setBusy(false)
    }
  }

  const canSubmit = Boolean(target) && hasText && !busy
  const toolbarButton = 'w-8 h-8 rounded-full text-sm text-navy-700 hover:bg-canvas'

  return (
    <div
      ref={windowRef}
      role="dialog"
      aria-label="Crear nota"
      style={position ? { left: position.x, top: position.y } : { right: 24, bottom: 24 }}
      className="fixed z-[55] w-[546px] max-w-[calc(100vw-32px)] bg-white border border-border rounded-lg shadow-2xl flex flex-col"
    >
      <div onPointerDown={startDrag} className="flex items-center gap-2 px-4 py-2.5 bg-chrome text-white rounded-t-lg cursor-move select-none">
        <span className="text-sm font-semibold">Nota</span>
        <button type="button" onClick={onClose} aria-label="Cerrar nota" className="ml-auto text-xl leading-none text-white/80 hover:text-white">×</button>
      </div>

      <div className="px-4 py-3 border-b border-border-light">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-navy-500 shrink-0">Para:</span>
          {target ? (
            <span className="flex items-center gap-1 rounded-full bg-canvas border border-border-light pl-3 pr-1 py-0.5 text-navy-700">
              {target.title}
              <button type="button" onClick={() => setTargetRef(null)} aria-label="Quitar registro" className="w-5 h-5 rounded-full text-navy-500 hover:bg-white">×</button>
            </span>
          ) : (
            <div className="relative flex-1">
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar contacto, empresa o negocio…" aria-label="Buscar registro asociado"
                className="w-full rounded-full border border-border-light px-3 py-1 text-sm focus:outline-none focus:border-teal-500" />
              {matches.length > 0 && (
                <ul className="absolute left-0 right-0 top-9 z-10 bg-white border border-border-light rounded-lg shadow-lg py-1 max-h-48 overflow-y-auto">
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

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Contenido de la nota"
        data-placeholder="Escribe la nota…"
        onInput={() => setHasText(Boolean(richTextPlain(editorRef.current?.innerHTML ?? '')))}
        onPaste={(e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')) }}
        className="rich-editor min-h-56 max-h-96 overflow-y-auto px-4 py-3 text-sm text-navy-700 focus:outline-none [&_a]:text-teal-600 [&_a]:underline"
      />

      <div className="flex items-center gap-1 px-3 py-1.5 border-t border-border-light">
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('bold')} aria-label="Negrita" title="Negrita" className={`${toolbarButton} font-bold`}>B</button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('italic')} aria-label="Cursiva" title="Cursiva" className={`${toolbarButton} italic`}>I</button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('underline')} aria-label="Subrayado" title="Subrayado" className={`${toolbarButton} underline`}>U</button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={openLink} aria-label="Enlace" title="Enlace" className={toolbarButton}>🔗</button>
        {linkOpen && (
          <div className="flex items-center gap-1 ml-1 flex-1">
            <input autoFocus value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} aria-label="URL del enlace"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyLink() } if (e.key === 'Escape') setLinkOpen(false) }}
              className="flex-1 min-w-0 rounded-full border border-border-light px-3 py-1 text-xs focus:outline-none focus:border-teal-500" />
            <Button size="sm" onClick={applyLink}>Aplicar</Button>
          </div>
        )}
      </div>

      <div className="flex justify-end px-4 py-3 border-t border-border-light">
        <Button variant="primary" disabled={!canSubmit} onClick={() => { void submit() }}>{busy ? 'Creando…' : 'Crear nota'}</Button>
      </div>
    </div>
  )
}

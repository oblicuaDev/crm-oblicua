import { useRef, useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { downloadTemplate, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, parseImportFile, type ImportConfig, type ImportRow, type ParsedImport } from '../lib/recordExcel'
import { Button, Modal } from './ui'

/**
 * Importación desde Excel para cualquier tipo de objeto. El archivo se lee en
 * el navegador y nunca se sube al servidor: solo viajan los registros validados.
 */
export default function ImportRecordsModal({ open, onClose, objectType, config, onImport, existing, noun, title, intro }: {
  open: boolean
  onClose: () => void
  /** Tipo cuyos campos personalizados van en la plantilla; sin él, solo las columnas fijas. */
  objectType?: 'contact' | 'company' | 'deal'
  /** Textos en singular cuando no se importan registros (p. ej. actividades). */
  noun?: { singular: string; created: string; ready: string }
  title?: string
  /** Descripción de la plantilla en lugar de la lista de columnas. */
  intro?: string
  config: ImportConfig
  /** Guarda las filas válidas; devuelve cuántas se crearon. */
  onImport: (rows: ImportRow[], onProgress: (done: number) => void) => Promise<number>
  /** Valores ya usados de las columnas únicas (p. ej. dominios existentes). */
  existing?: Record<string, Set<string>>
}) {
  const { fieldsFor } = useCrm()
  const toast = useToast()
  const fields = objectType ? fieldsFor(objectType).filter((field) => field.type !== 'file') : []
  const singular = noun?.singular ?? { contact: 'contacto', company: 'empresa', deal: 'negocio' }[objectType ?? 'contact']
  // Concordancia de género: «contacto creado» / «empresa creada».
  const created = noun?.created ?? (objectType === 'company' ? 'creada' : 'creado')
  const ready = noun?.ready ?? (objectType === 'company' ? 'lista' : 'listo')
  const inputRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [parsed, setParsed] = useState<ParsedImport | null>(null)
  const [stage, setStage] = useState<'idle' | 'reading' | 'importing'>('idle')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')

  function reset() {
    setFileName('')
    setParsed(null)
    setStage('idle')
    setProgress(0)
    setError('')
    if (inputRef.current) inputRef.current.value = ''
  }

  function close() {
    if (stage === 'importing') return
    reset()
    onClose()
  }

  async function onFile(file: File | undefined) {
    setError('')
    setParsed(null)
    if (!file) return
    if (!/\.xlsx$/i.test(file.name)) { setError('Sube un archivo de Excel (.xlsx).'); return }
    if (file.size > MAX_IMPORT_BYTES) { setError('El archivo supera 5 MB.'); return }
    setFileName(file.name)
    setStage('reading')
    try {
      setParsed(await parseImportFile(config, file, fields, existing))
    } catch {
      setError('No se pudo leer el archivo. Verifica que sea la plantilla en formato .xlsx.')
    } finally {
      setStage('idle')
      // Se descarta la referencia al archivo local en cuanto termina la lectura.
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  async function runImport() {
    if (!parsed?.rows.length) return
    setStage('importing')
    setProgress(0)
    let done = 0
    try {
      const count = await onImport(parsed.rows, (value) => { done = value; setProgress(value) })
      toast.success('Importación completada', {
        description: `${count} ${count === 1 ? `${singular} ${created}` : `${config.plural} ${created}s`}${parsed.errors.length ? ` · ${parsed.errors.length} filas omitidas` : ''}.`,
      })
      reset()
      onClose()
    } catch {
      setStage('idle')
      toast.error('La importación se detuvo', {
        description: done ? `Se crearon ${done} ${config.plural} antes del error. Revisa los datos y la conexión.` : 'Revisa los datos y la conexión.',
      })
    }
  }

  const importing = stage === 'importing'

  return (
    <Modal open={open} title={title ?? `Importar ${config.plural}`} onClose={close}>
      <div className="space-y-5">
        <div className="rounded-lg bg-canvas border border-border-light p-4 text-sm">
          <p className="font-medium text-navy-700 mb-1">1. Descarga la plantilla</p>
          <p className="text-navy-500 mb-2">
            {intro ?? <>Incluye las columnas fijas ({config.columns.map((column) => column.label.toLowerCase()).join(', ')}) y {fields.length ? `los ${fields.length} campos personalizados de ${config.plural}` : 'los campos personalizados que crees'}.</>} Máximo {MAX_IMPORT_ROWS} {config.plural} por archivo.
          </p>
          <button type="button" onClick={() => { void downloadTemplate(config, fields) }} className="text-link-600 font-medium hover:underline">
            Descargar plantilla de Excel
          </button>
        </div>

        <div>
          <p className="text-sm font-medium text-navy-700 mb-2">2. Sube el archivo diligenciado</p>
          <label className={`flex flex-col items-center justify-center gap-1 border-2 border-dashed border-border rounded-lg px-4 py-6 text-center cursor-pointer hover:border-link-500 ${importing ? 'pointer-events-none opacity-60' : ''}`}>
            <span className="text-sm text-navy-700">{fileName || 'Selecciona un archivo .xlsx'}</span>
            <span className="text-xs text-navy-500">Se lee en tu navegador; no se guarda en el servidor.</span>
            <input ref={inputRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only"
              onChange={(event) => { void onFile(event.target.files?.[0]) }} />
          </label>
        </div>

        {stage === 'reading' && <p className="text-sm text-navy-500">Leyendo archivo…</p>}
        {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}

        {parsed && parsed.missingColumns.length > 0 && (
          <p role="alert" className="rounded-md bg-danger-500/10 px-3 py-2 text-sm text-danger-500">
            Faltan columnas en el archivo: {parsed.missingColumns.join(', ')}. Usa la plantilla descargada.
          </p>
        )}

        {parsed && parsed.missingColumns.length === 0 && (
          <div className="space-y-2 text-sm">
            <p className="text-navy-700">
              <strong>{parsed.rows.length}</strong> {parsed.rows.length === 1 ? `${singular} ${ready}` : `${config.plural} ${ready}s`} para importar
              {parsed.errors.length > 0 && <> · <span className="text-danger-500">{parsed.errors.length} con errores (se omitirán)</span></>}
            </p>
            {parsed.errors.length > 0 && (
              <ul className="max-h-36 overflow-y-auto rounded-md border border-border-light divide-y divide-border-light text-xs">
                {parsed.errors.slice(0, 100).map((item) => (
                  <li key={item.row} className="px-3 py-1.5 text-navy-700">
                    {item.row > 0 && <span className="font-medium">Fila {item.row}: </span>}{item.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {importing && (
          <div>
            <div className="h-2 rounded-full bg-canvas overflow-hidden">
              <div className="h-full bg-primary transition-[width]" style={{ width: `${(progress / Math.max(parsed?.rows.length ?? 1, 1)) * 100}%` }} />
            </div>
            <p className="text-xs text-navy-500 mt-1">Importando {progress} de {parsed?.rows.length}…</p>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" onClick={close} disabled={importing}>Cancelar</Button>
          <Button type="button" variant="primary" disabled={!parsed?.rows.length || importing} onClick={() => { void runImport() }}>
            {importing ? 'Importando…' : `Importar${parsed?.rows.length ? ` ${parsed.rows.length}` : ''}`}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

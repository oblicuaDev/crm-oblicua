import { useRef, useState } from 'react'
import { useCrm } from '../context/CrmContext'
import { useToast } from '../context/ToastContext'
import { downloadContactTemplate, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, parseContactsFile, type ParsedImport } from '../lib/contactExcel'
import { Button, Modal } from './ui'

/**
 * Importación de contactos desde Excel. El archivo se lee en el navegador y
 * nunca se sube al servidor: solo viajan los registros validados.
 */
export default function ImportContactsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { fieldsFor, importContacts } = useCrm()
  const toast = useToast()
  const fields = fieldsFor('contact')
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
      setParsed(await parseContactsFile(file, fields))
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
      const count = await importContacts(parsed.rows, (value) => { done = value; setProgress(value) })
      toast.success('Importación completada', {
        description: `${count} ${count === 1 ? 'contacto creado' : 'contactos creados'}${parsed.errors.length ? ` · ${parsed.errors.length} filas omitidas` : ''}.`,
      })
      reset()
      onClose()
    } catch {
      setStage('idle')
      toast.error('La importación se detuvo', {
        description: done ? `Se crearon ${done} contactos antes del error. Revisa los datos y la conexión.` : 'Revisa los datos y la conexión.',
      })
    }
  }

  const importing = stage === 'importing'

  return (
    <Modal open={open} title="Importar contactos" onClose={close}>
      <div className="space-y-5">
        <div className="rounded-lg bg-canvas border border-border-light p-4 text-sm">
          <p className="font-medium text-navy-700 mb-1">1. Descarga la plantilla</p>
          <p className="text-navy-500 mb-2">
            Incluye las columnas fijas (nombre, apellido, correo y teléfono) y {fields.length ? `los ${fields.length} campos personalizados de contacto` : 'los campos personalizados que crees'}. Máximo {MAX_IMPORT_ROWS} contactos por archivo.
          </p>
          <button type="button" onClick={() => { void downloadContactTemplate(fields) }} className="text-teal-600 font-medium hover:underline">
            Descargar plantilla de Excel
          </button>
        </div>

        <div>
          <p className="text-sm font-medium text-navy-700 mb-2">2. Sube el archivo diligenciado</p>
          <label className={`flex flex-col items-center justify-center gap-1 border-2 border-dashed border-border rounded-lg px-4 py-6 text-center cursor-pointer hover:border-teal-500 ${importing ? 'pointer-events-none opacity-60' : ''}`}>
            <span className="text-sm text-navy-700">{fileName || 'Selecciona un archivo .xlsx'}</span>
            <span className="text-xs text-navy-500">Se lee en tu navegador; no se guarda en el servidor.</span>
            <input ref={inputRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only"
              onChange={(event) => { void onFile(event.target.files?.[0]) }} />
          </label>
        </div>

        {stage === 'reading' && <p className="text-sm text-navy-500">Leyendo archivo…</p>}
        {error && <p role="alert" className="text-sm text-orange-600">{error}</p>}

        {parsed && parsed.missingColumns.length > 0 && (
          <p role="alert" className="rounded-md bg-orange-600/10 px-3 py-2 text-sm text-orange-600">
            Faltan columnas en el archivo: {parsed.missingColumns.join(', ')}. Usa la plantilla descargada.
          </p>
        )}

        {parsed && parsed.missingColumns.length === 0 && (
          <div className="space-y-2 text-sm">
            <p className="text-navy-700">
              <strong>{parsed.rows.length}</strong> {parsed.rows.length === 1 ? 'contacto listo' : 'contactos listos'} para importar
              {parsed.errors.length > 0 && <> · <span className="text-orange-600">{parsed.errors.length} con errores (se omitirán)</span></>}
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
              <div className="h-full bg-green-500 transition-[width]" style={{ width: `${(progress / Math.max(parsed?.rows.length ?? 1, 1)) * 100}%` }} />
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

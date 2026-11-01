import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, ConfirmDialog } from '../../components/ui'
import { formatDateTime } from '../../lib/format'
import { useToast } from '../../context/ToastContext'
import {
  GOOGLE_RESULT_MESSAGES, connectGoogleCalendar, disconnectGoogleCalendar, loadGoogleCalendarStatus, type GoogleCalendarStatus,
} from '../../lib/googleCalendar'
import { supabase } from '../../lib/supabase'

function Integrations() {
  const [status, setStatus] = useState<'idle' | 'checking' | 'success' | 'error'>('idle')

  async function checkConnection() {
    setStatus('checking')
    try {
      // Consulta de solo lectura, incluso si aún no hay tablas del CRM.
      const { error } = await supabase
        .from('__oblicua_connection_probe__')
        .select('*')
        .limit(0)
        .abortSignal(AbortSignal.timeout(15000))
      if (error && !['PGRST205', '42P01'].includes(error.code)) throw error
      setStatus('success')
    } catch {
      setStatus('error')
    }
  }

  return (
    <div className="space-y-4">
    <GoogleCalendarCard />
    <Card className="p-5 space-y-4">
      <div className="flex items-center gap-3">
        <h2 className="font-semibold text-navy-700">Supabase</h2>
        <Badge tone={status === 'success' ? 'success' : status === 'error' ? 'danger' : 'neutral'}>
          {status === 'success' ? 'Conectado' : status === 'error' ? 'Error de conexión' : status === 'checking' ? 'Comprobando…' : 'Sin comprobar'}
        </Badge>
      </div>
      <p className="text-sm text-navy-500">
        Todos los datos de la cuenta se guardan en Supabase: contactos, empresas, negocios, tareas,
        facturas, archivos y configuración. Las cotizaciones todavía están en prueba y se pierden al
        recargar.
      </p>
      {status === 'error' && (
        <p className="text-sm text-danger-500" role="alert">
          No se pudo conectar. Revisa la configuración del proyecto y tu conexión a internet.
        </p>
      )}
      <div aria-live="polite" className="text-sm text-navy-500">
        {status === 'success' && 'La API de datos respondió correctamente. Contactos ya persiste; los demás módulos comerciales siguen pendientes.'}
      </div>
      <Button onClick={checkConnection} disabled={status === 'checking'}>
        {status === 'checking' ? 'Comprobando…' : 'Comprobar conexión'}
      </Button>
    </Card>
    </div>
  )
}

/**
 * Conexión personal con Google Calendar: cada usuario autoriza su propia cuenta.
 * Solo se pide permiso para leer y escribir eventos.
 */
function GoogleCalendarCard() {
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState<GoogleCalendarStatus | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    loadGoogleCalendarStatus()
      .then((loaded) => { if (!cancelled) { setStatus(loaded); setLoadError(false) } })
      .catch(() => { if (!cancelled) setLoadError(true) })
    return () => { cancelled = true }
  }, [version])

  // Resultado con el que vuelve Google (?google=…): se avisa una vez y se limpia la URL.
  const result = params.get('google')
  useEffect(() => {
    if (!result) return
    const message = GOOGLE_RESULT_MESSAGES[result] ?? GOOGLE_RESULT_MESSAGES.error
    toast[message.tone](message.title, { description: message.description })
    setParams((current) => {
      const next = new URLSearchParams(current)
      next.delete('google')
      return next
    }, { replace: true })
  }, [result, toast, setParams])

  async function connect() {
    setBusy(true)
    try {
      await connectGoogleCalendar()
    } catch (cause) {
      toast.error('No se pudo iniciar la conexión', { description: cause instanceof Error ? cause.message : undefined })
      setBusy(false)
    }
  }

  async function disconnect() {
    setBusy(true)
    try {
      await disconnectGoogleCalendar()
      toast.success('Google Calendar desconectado')
      setConfirming(false)
      setVersion((v) => v + 1)
    } catch (cause) {
      toast.error('No se pudo desconectar', { description: cause instanceof Error ? cause.message : undefined })
    } finally { setBusy(false) }
  }

  const connected = status?.connected
  return (
    <Card className="p-5 space-y-4">
      <div className="flex items-center gap-3">
        <h2 className="font-semibold text-navy-700">Google Calendar</h2>
        <Badge tone={connected ? 'success' : loadError ? 'danger' : 'neutral'}>
          {loadError ? 'Sin información' : !status ? 'Comprobando…' : connected ? 'Conectado' : 'No conectado'}
        </Badge>
      </div>
      <p className="text-sm text-navy-500">
        Conecta tu cuenta de Google para llevar tus tareas a tu calendario. Cada usuario conecta su propia cuenta y
        solo se pide permiso para ver y editar eventos; el CRM no lee tu correo ni tus contactos de Google.
      </p>
      {connected && (
        <p className="text-sm text-navy-700">
          Cuenta: <strong>{status.account ?? 'calendario principal'}</strong>
          {status.connectedAt && <span className="text-navy-500"> · conectada el {formatDateTime(status.connectedAt)}</span>}
        </p>
      )}
      {loadError && <p className="text-sm text-danger-500" role="alert">No se pudo consultar la conexión. Revisa tu conexión a internet.</p>}
      <div className="flex gap-2">
        {connected ? <>
          <Button onClick={() => { void connect() }} disabled={busy}>Volver a conectar</Button>
          <Button onClick={() => setConfirming(true)} disabled={busy} className="!text-danger-500">Desconectar</Button>
        </> : <Button variant="primary" onClick={() => { void connect() }} disabled={busy || !status}>
          {busy ? 'Abriendo Google…' : 'Conectar con Google Calendar'}
        </Button>}
      </div>
      <ConfirmDialog open={confirming} busy={busy} title="Desconectar Google Calendar" confirmLabel="Desconectar"
        message="Se revocará el acceso del CRM a tu calendario. Podrás volver a conectarlo cuando quieras."
        onConfirm={() => { void disconnect() }} onCancel={() => setConfirming(false)} />
    </Card>
  )
}

export default Integrations

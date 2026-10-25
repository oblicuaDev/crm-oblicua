import { useState } from 'react'
import { Badge, Button, Card } from '../../components/ui'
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
    <Card className="p-5 space-y-4">
      <div className="flex items-center gap-3">
        <h2 className="font-semibold text-navy-700">Supabase</h2>
        <Badge tone={status === 'success' ? 'success' : status === 'error' ? 'danger' : 'neutral'}>
          {status === 'success' ? 'Conectado' : status === 'error' ? 'Error de conexión' : status === 'checking' ? 'Comprobando…' : 'Sin comprobar'}
        </Badge>
      </div>
      <p className="text-sm text-navy-500">
        Las cuentas, perfiles, logos y contactos con sus campos personalizados se guardan en Supabase.
        Los demás módulos comerciales siguen en memoria y se pierden al recargar.
      </p>
      {status === 'error' && (
        <p className="text-sm text-orange-600" role="alert">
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
  )
}

export default Integrations

import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Badge, Button, Card, formatDateTime } from '../../components/ui'

type AuditLog = {
  id: number
  user_name: string | null
  action: string
  entity_type: string
  entity_id: string | null
  entity_name: string | null
  details: Record<string, unknown> | null
  created_at: string
}

const ACTION_LABELS: Record<string, string> = {
  created:             'Creado',
  updated:             'Actualizado',
  deleted:             'Eliminado',
  invited:             'Invitado',
  role_changed:        'Rol cambiado',
  deactivated:         'Desactivado',
  reactivated:         'Reactivado',
  permissions_changed: 'Permisos cambiados',
}

const ACTION_TONE: Record<string, 'success' | 'danger' | 'info' | 'warning' | 'neutral'> = {
  created:             'success',
  updated:             'info',
  deleted:             'danger',
  invited:             'success',
  role_changed:        'warning',
  deactivated:         'danger',
  reactivated:         'success',
  permissions_changed: 'warning',
}

const ENTITY_LABELS: Record<string, string> = {
  contacts:    'Contacto',
  companies:   'Empresa',
  deals:       'Negocio',
  user:        'Usuario',
  permissions: 'Permisos',
  field:       'Campo',
  pipeline:    'Pipeline',
}

const PAGE_SIZE = 50

export default function Audit() {
  const [logs,    setLogs]    = useState<AuditLog[]>([])
  const [loading, setLoading] = useState(true)
  const [hasMore, setHasMore] = useState(false)
  const [page,    setPage]    = useState(0)

  const [filterEntity, setFilterEntity] = useState('')
  const [filterAction, setFilterAction] = useState('')
  const [filterUser,   setFilterUser]   = useState('')

  useEffect(() => {
    setLogs([])
    setPage(0)
    setHasMore(false)
  }, [filterEntity, filterAction, filterUser])

  useEffect(() => {
    let cancelled = false
    setLoading(true)

    async function load() {
      let query = supabase
        .from('audit_logs')
        .select('id, user_name, action, entity_type, entity_id, entity_name, details, created_at')
        .order('created_at', { ascending: false })
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE)

      if (filterEntity) query = query.eq('entity_type', filterEntity)
      if (filterAction) query = query.eq('action',      filterAction)
      if (filterUser)   query = query.ilike('user_name', `%${filterUser}%`)

      const { data, error } = await query
      if (cancelled) return
      if (error) { setLoading(false); return }
      const rows = (data ?? []) as AuditLog[]
      setLogs((prev) => page === 0 ? rows : [...prev, ...rows])
      setHasMore(rows.length === PAGE_SIZE + 1)
      if (rows.length === PAGE_SIZE + 1) rows.pop()
      setLoading(false)
    }

    void load()
    return () => { cancelled = true }
  }, [page, filterEntity, filterAction, filterUser])

  return (
    <div className="space-y-5 max-w-3xl">
      <h2 className="font-semibold text-navy-700">Registro de auditoría</h2>
      <p className="text-sm text-navy-500">
        Historial inmutable de acciones críticas realizadas en el CRM.
      </p>

      {/* Filtros */}
      <Card className="p-4">
        <div className="flex flex-wrap gap-3">
          <select
            className="text-sm border border-border-light rounded-md px-3 py-1.5 bg-white text-navy-700"
            value={filterEntity}
            onChange={(e) => setFilterEntity(e.target.value)}
          >
            <option value="">Todos los módulos</option>
            {Object.entries(ENTITY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>

          <select
            className="text-sm border border-border-light rounded-md px-3 py-1.5 bg-white text-navy-700"
            value={filterAction}
            onChange={(e) => setFilterAction(e.target.value)}
          >
            <option value="">Todas las acciones</option>
            {Object.entries(ACTION_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>

          <input
            type="text"
            placeholder="Buscar por usuario…"
            value={filterUser}
            onChange={(e) => setFilterUser(e.target.value)}
            className="text-sm border border-border-light rounded-md px-3 py-1.5 bg-white text-navy-700 w-48"
          />
        </div>
      </Card>

      {/* Tabla */}
      <Card className="overflow-hidden">
        {loading && logs.length === 0 ? (
          <p className="p-6 text-sm text-navy-400 text-center">Cargando registros…</p>
        ) : logs.length === 0 ? (
          <p className="p-6 text-sm text-navy-400 text-center">Sin registros para los filtros seleccionados.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-border-light">
                <tr>
                  <th className="text-left px-4 py-3 font-medium text-navy-500 whitespace-nowrap">Fecha y hora</th>
                  <th className="text-left px-4 py-3 font-medium text-navy-500">Usuario</th>
                  <th className="text-left px-4 py-3 font-medium text-navy-500">Acción</th>
                  <th className="text-left px-4 py-3 font-medium text-navy-500">Módulo</th>
                  <th className="text-left px-4 py-3 font-medium text-navy-500">Registro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-light">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 text-navy-400 whitespace-nowrap font-mono text-xs">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="px-4 py-3 text-navy-700">
                      {log.user_name ?? <span className="text-navy-400 italic">Sistema</span>}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={ACTION_TONE[log.action] ?? 'neutral'}>
                        {ACTION_LABELS[log.action] ?? log.action}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-navy-600">
                      {ENTITY_LABELS[log.entity_type] ?? log.entity_type}
                    </td>
                    <td className="px-4 py-3 text-navy-700 max-w-xs truncate">
                      {log.entity_name ?? log.entity_id ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {hasMore && (
        <div className="flex justify-center">
          <Button
            variant="secondary"
            disabled={loading}
            onClick={() => setPage((p) => p + 1)}
          >
            {loading ? 'Cargando…' : 'Cargar más'}
          </Button>
        </div>
      )}
    </div>
  )
}

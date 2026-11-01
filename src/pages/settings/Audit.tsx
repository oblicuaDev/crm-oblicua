import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Badge, Button, Card, Input, Select, TableSkeleton } from '../../components/ui'
import { formatDateTime } from '../../lib/format'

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

  // Un filtro nuevo empieza desde la primera página; lo hace el mismo evento para
  // que la consulta nunca combine el filtro nuevo con la página anterior.
  function filter(set: (value: string) => void) {
    return (value: string) => {
      set(value)
      setLogs([])
      setPage(0)
      setHasMore(false)
      setLoading(true)
    }
  }

  useEffect(() => {
    let cancelled = false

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
      // Se pide una fila de más para saber si hay otra página.
      const rows = (data ?? []) as AuditLog[]
      const more = rows.length === PAGE_SIZE + 1
      const pageRows = more ? rows.slice(0, PAGE_SIZE) : rows
      setLogs((prev) => page === 0 ? pageRows : [...prev, ...pageRows])
      setHasMore(more)
      setLoading(false)
    }

    void load()
    return () => { cancelled = true }
  }, [page, filterEntity, filterAction, filterUser])

  return (
    <div className="space-y-5 max-w-4xl">
      <div>
        <h2 className="font-semibold text-navy-700">Registro de auditoría</h2>
        <p className="text-sm text-navy-500 mt-0.5">
          Historial inmutable de acciones críticas realizadas en el CRM.
        </p>
      </div>

      {/* Filtros */}
      <Card className="p-4">
        <div className="flex flex-wrap gap-3">
          <Select
            aria-label="Módulo"
            value={filterEntity}
            onChange={filter(setFilterEntity)}
            options={[{ value: '', label: 'Todos los módulos' }, ...Object.entries(ENTITY_LABELS).map(([value, label]) => ({ value, label }))]}
          />

          <Select
            aria-label="Acción"
            value={filterAction}
            onChange={filter(setFilterAction)}
            options={[{ value: '', label: 'Todas las acciones' }, ...Object.entries(ACTION_LABELS).map(([value, label]) => ({ value, label }))]}
          />

          <Input
            type="search"
            aria-label="Buscar por usuario"
            placeholder="Buscar por usuario…"
            value={filterUser}
            onChange={(e) => filter(setFilterUser)(e.target.value)}
            className="w-full sm:w-56"
          />
        </div>
      </Card>

      {/* Tabla */}
      <Card className="overflow-hidden">
        {loading && logs.length === 0 ? (
          <table role="status" aria-label="Cargando registros" className="w-full text-sm"><tbody><TableSkeleton columns={5} rows={5} /></tbody></table>
        ) : logs.length === 0 ? (
          <p className="p-6 text-sm text-navy-500 text-center">Sin registros para los filtros seleccionados.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-canvas border-b border-border-light">
                <tr>
                  <th scope="col" className="text-left px-4 py-3 font-medium text-navy-500 whitespace-nowrap">Fecha y hora</th>
                  <th scope="col" className="text-left px-4 py-3 font-medium text-navy-500">Usuario</th>
                  <th scope="col" className="text-left px-4 py-3 font-medium text-navy-500">Acción</th>
                  <th scope="col" className="text-left px-4 py-3 font-medium text-navy-500">Módulo</th>
                  <th scope="col" className="text-left px-4 py-3 font-medium text-navy-500">Registro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-light">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-canvas">
                    <td className="px-4 py-3 text-navy-500 whitespace-nowrap text-xs tabular-nums">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="px-4 py-3 text-navy-700">
                      {log.user_name ?? <span className="text-navy-500 italic">Sistema</span>}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={ACTION_TONE[log.action] ?? 'neutral'}>
                        {ACTION_LABELS[log.action] ?? log.action}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-navy-700">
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
            onClick={() => { setLoading(true); setPage((p) => p + 1) }}
          >
            {loading ? 'Cargando…' : 'Cargar más'}
          </Button>
        </div>
      )}
    </div>
  )
}

import { useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import {
  archivePaymentMethod, paymentMethodErrorMessage, savePaymentMethod, usePaymentMethods, type PaymentMethod,
} from '../../lib/paymentMethods'
import { Badge, Button, Card, ConfirmDialog, Input, Modal } from '../../components/ui'
import { PageLoading } from '../../layouts/AppLayout'

/** Información general de la cuenta. Por ahora, los métodos de pago. */
export default function GeneralInfo() {
  const { organization, currentUser } = useAuth()
  const toast = useToast()
  const [version, setVersion] = useState(0)
  const { methods, loading } = usePaymentMethods(version)
  // null: cerrado; 'new': crear; método: cambiar nombre.
  const [naming, setNaming] = useState<PaymentMethod | 'new' | null>(null)
  const [name, setName] = useState('')
  const [removing, setRemoving] = useState<PaymentMethod | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true)
    try {
      await action()
      toast.success(success)
      setNaming(null)
      setRemoving(null)
      setVersion((v) => v + 1)
    } catch (cause) {
      toast.error('No se pudo guardar', { description: paymentMethodErrorMessage(cause) })
    } finally {
      setBusy(false)
    }
  }
  const nextPosition = methods.reduce((max, method) => Math.max(max, method.position + 1), 0)
  // Mueve un método y renumera la lista; solo se guardan los que cambian de posición.
  const move = (index: number, offset: number) => {
    const order = [...methods]
    order.splice(index + offset, 0, ...order.splice(index, 1))
    void run(async () => {
      for (const [position, method] of order.entries()) {
        if (method.position !== position) await savePaymentMethod(organization!.id, { ...method, position })
      }
    }, 'Orden actualizado')
  }

  return <div className="space-y-5 max-w-3xl">
    <div>
      <h2 className="font-semibold text-navy-700">Información general</h2>
      <p className="text-sm text-navy-500 mt-1">Datos de la cuenta que se usan en la facturación.</p>
    </div>

    <Card className="p-5">
      <div className="flex items-start gap-4 mb-4">
        <div>
          <h3 className="text-sm font-semibold text-navy-700">Métodos de pago</h3>
          <p className="text-sm text-navy-500 mt-0.5">
            Se eligen al crear una factura (cómo se acordó pagar) y al registrar el pago (cómo se pagó). Un método <em>inactivo</em> deja
            de ofrecerse; las facturas que ya lo usan lo conservan.
          </p>
        </div>
        <Button variant="primary" className="ml-auto shrink-0" onClick={() => { setName(''); setNaming('new') }}>Agregar método</Button>
      </div>
      {loading ? <PageLoading /> : methods.length === 0
        ? <p className="py-6 text-center text-sm text-navy-500">Todavía no hay métodos de pago.</p>
        : <ul className="divide-y divide-border-light border-y border-border-light">{methods.map((method, index) =>
          <li key={method.id} className="flex flex-wrap items-center gap-3 py-2.5">
            <div className="flex flex-col">
              <button type="button" aria-label={`Subir ${method.name}`} disabled={busy || index === 0} onClick={() => move(index, -1)}
                className="text-navy-500 hover:text-navy-700 disabled:opacity-30 leading-none text-xs">▲</button>
              <button type="button" aria-label={`Bajar ${method.name}`} disabled={busy || index === methods.length - 1} onClick={() => move(index, 1)}
                className="text-navy-500 hover:text-navy-700 disabled:opacity-30 leading-none text-xs">▼</button>
            </div>
            <span className="text-sm text-navy-700 font-medium">{method.name}</span>
            {method.isActive ? <Badge tone="success">Activo</Badge> : <Badge>Inactivo</Badge>}
            <div className="ml-auto flex gap-2">
              <Button disabled={busy} onClick={() => { setName(method.name); setNaming(method) }}>Cambiar nombre</Button>
              <Button disabled={busy} onClick={() => { void run(() => savePaymentMethod(organization!.id, { ...method, isActive: !method.isActive }), method.isActive ? 'Método desactivado' : 'Método activado') }}>
                {method.isActive ? 'Desactivar' : 'Activar'}
              </Button>
              <Button disabled={busy} className="!text-danger-500" onClick={() => setRemoving(method)}>Eliminar</Button>
            </div>
          </li>)}
        </ul>}
    </Card>

    <Modal open={naming !== null} title={naming === 'new' ? 'Agregar método de pago' : 'Cambiar nombre'} onClose={() => setNaming(null)}>
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault()
        if (!name.trim() || !organization) return
        const method = naming === 'new' ? { id: null, name, isActive: true, position: nextPosition } : { ...naming!, name }
        void run(() => savePaymentMethod(organization.id, method), naming === 'new' ? 'Método agregado' : 'Nombre actualizado')
      }}>
        <label className="block">
          <span className="block text-sm font-semibold text-navy-700 mb-1.5">Nombre</span>
          <Input autoFocus required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Nequi" />
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={() => setNaming(null)} disabled={busy}>Cancelar</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim()}>{busy ? 'Guardando…' : 'Guardar'}</Button>
        </div>
      </form>
    </Modal>
    <ConfirmDialog open={removing !== null} busy={busy} title="Eliminar método de pago" confirmLabel="Eliminar"
      message={<>¿Eliminar <strong>{removing?.name}</strong>? Las facturas que lo usan lo conservan.</>}
      onCancel={() => setRemoving(null)}
      onConfirm={() => { if (removing && currentUser) void run(() => archivePaymentMethod(removing.id, currentUser.id), 'Método eliminado') }} />
  </div>
}

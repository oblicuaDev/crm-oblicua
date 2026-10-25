import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { Button, Modal } from './ui'

/** Un negocio necesita un pipeline: si la cuenta no tiene ninguno, se explica y se lleva a configurarlo. */
export default function PipelineRequiredModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const canConfigure = profile?.role === 'superadmin'
  return (
    <Modal open={open} title="Primero crea un pipeline" onClose={onClose}>
      <div className="space-y-4 text-sm text-navy-700">
        <p>Todo negocio avanza por las etapas de un <strong>pipeline</strong> (por ejemplo: Calificado → Propuesta → Negociación → Cierre). Tu cuenta aún no tiene ninguno, así que todavía no se pueden crear negocios.</p>
        {!canConfigure && <p className="text-navy-500">Pídele al superadministrador de tu cuenta que configure el primer pipeline.</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cerrar</Button>
          {canConfigure && <Button variant="primary" onClick={() => { onClose(); navigate('/settings/pipelines') }}>Configurar pipelines</Button>}
        </div>
      </div>
    </Modal>
  )
}

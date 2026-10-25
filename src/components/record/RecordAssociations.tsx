import { useState } from 'react'
import { useCrm } from '../../context/CrmContext'
import type { AssociableType } from '../../lib/associationRepository'
import AssociationDrawer from '../AssociationDrawer'
import { useRecordLinks } from '../../hooks/useRecordData'
import { cop } from '../ui'
import { AssociationCard, type Related } from './RecordParts'

const titles: Record<AssociableType, string> = { contact: 'Contactos', company: 'Empresas', deal: 'Negocios' }

/** Cajas de asociación de un registro: listar, agregar (existente o nuevo) y quitar. */
export default function RecordAssociations({ sourceType, sourceId, targets }: {
  sourceType: AssociableType
  sourceId: string
  /** Tipos que se muestran, en orden. */
  targets: AssociableType[]
}) {
  const { contacts, companies, deals, stageById, dissociate } = useCrm()
  // Solo las asociaciones de este registro, consultadas al abrir la ficha.
  const { idsOf, loading } = useRecordLinks(sourceType, sourceId)
  const [adding, setAdding] = useState<AssociableType | null>(null)

  function itemsFor(type: AssociableType): Related[] {
    const ids = new Set(idsOf(type))
    if (type === 'contact') return contacts.filter((c) => ids.has(c.id)).map((c) => ({ id: c.id, title: `${c.firstName} ${c.lastName}`, subtitle: c.email, to: `/contacts/${c.id}` }))
    if (type === 'company') return companies.filter((c) => ids.has(c.id)).map((c) => ({ id: c.id, title: c.name, subtitle: c.domain, to: `/companies/${c.id}` }))
    return deals.filter((d) => ids.has(d.id)).map((d) => ({ id: d.id, title: d.name, subtitle: `${cop.format(d.amount)} · ${stageById(d.stageId)?.name ?? ''}`, to: `/deals/${d.id}` }))
  }

  return <>
    {targets.map((type) => <AssociationCard key={type} title={titles[type]} items={itemsFor(type)} loading={loading}
      onAdd={() => setAdding(type)}
      onRemove={(item) => dissociate(sourceType, sourceId, type, item.id)} />)}
    {/* Una instancia por tipo abierto: el estado del panel se reinicia al cambiar de tipo. */}
    {adding && <AssociationDrawer key={adding} open onClose={() => setAdding(null)} sourceType={sourceType} sourceId={sourceId} targetType={adding} />}
  </>
}

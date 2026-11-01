import { useState } from 'react'
import { useCrm } from '../../context/CrmContext'
import type { AssociableType, LinkableType } from '../../lib/associationRepository'
import AssociationDrawer from '../AssociationDrawer'
import { useRecordLinks, useRecordsById } from '../../hooks/useRecordData'
import { cop } from '../../lib/format'
import { AssociationCard, type Related } from './RecordParts'

const titles: Record<AssociableType, string> = { contact: 'Contactos', company: 'Empresas', deal: 'Negocios' }

/** Cajas de asociación de un registro o una tarea: listar, agregar (existente o nuevo) y quitar. */
export default function RecordAssociations({ sourceType, sourceId, targets }: {
  sourceType: LinkableType
  sourceId: string
  /** Tipos que se muestran, en orden. */
  targets: AssociableType[]
}) {
  const { stageById, dissociate } = useCrm()
  // Solo las asociaciones de este registro, consultadas al abrir la ficha.
  const { idsOf, loading } = useRecordLinks(sourceType, sourceId)
  const [adding, setAdding] = useState<AssociableType | null>(null)
  // Solo los registros asociados, pedidos por id.
  const contacts = useRecordsById('contact', idsOf('contact'))
  const companies = useRecordsById('company', idsOf('company'))
  const deals = useRecordsById('deal', idsOf('deal'))

  function itemsFor(type: AssociableType): Related[] {
    if (type === 'contact') return contacts.records.map((c) => ({ id: c.id, title: `${c.firstName} ${c.lastName}`, subtitle: c.email, to: `/contacts/${c.id}` }))
    if (type === 'company') return companies.records.map((c) => ({ id: c.id, title: c.name, subtitle: c.domain, to: `/companies/${c.id}` }))
    return deals.records.map((d) => ({ id: d.id, title: d.name, subtitle: `${cop.format(d.amount)} · ${stageById(d.stageId)?.name ?? ''}`, to: `/deals/${d.id}` }))
  }

  return <>
    {targets.map((type) => <AssociationCard key={type} title={titles[type]} items={itemsFor(type)} loading={loading || { contact: contacts, company: companies, deal: deals }[type].loading}
      onAdd={() => setAdding(type)}
      onRemove={(item) => dissociate(sourceType, sourceId, type, item.id)} />)}
    {/* Una instancia por tipo abierto: el estado del panel se reinicia al cambiar de tipo. */}
    {adding && <AssociationDrawer key={adding} open onClose={() => setAdding(null)} sourceType={sourceType} sourceId={sourceId} targetType={adding} />}
  </>
}

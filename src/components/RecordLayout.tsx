import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import ActivityPanel from './ActivityPanel'
import CustomFields from './CustomFields'
import { Avatar, Card } from './ui'
import type { ObjectType } from '../types'

export type Association = {
  type: ObjectType | 'task'
  id: string
  title: string
  subtitle?: string
  to?: string
}

export default function RecordLayout({
  objectType,
  objectId,
  title,
  subtitle,
  initials,
  backTo,
  backLabel,
  fields,
  associations,
  extraPanel,
}: {
  objectType: ObjectType
  objectId: string
  title: string
  subtitle?: string
  initials: string
  backTo: string
  backLabel: string
  fields: ReactNode
  associations: { heading: string; items: Association[] }[]
  /** Panel adicional en la columna derecha, arriba de las relaciones. */
  extraPanel?: ReactNode
}) {
  return (
    <div className="p-6">
      <Link to={backTo} className="text-sm text-link-500 hover:text-link-600 mb-3 inline-block">
        ← {backLabel}
      </Link>

      <div className="grid grid-cols-[300px_minmax(0,1fr)_300px] gap-5 items-start">
        {/* Izquierda: campos */}
        <div className="space-y-4">
          <Card className="p-4">
            <div className="flex flex-col items-center text-center mb-4">
              <Avatar initials={initials} size="lg" />
              <p className="font-semibold text-navy-700 mt-2">{title}</p>
              {subtitle && <p className="text-sm text-navy-500">{subtitle}</p>}
            </div>
            <div className="border-t border-border-light pt-4 space-y-3">{fields}</div>
          </Card>

          <Card className="p-4">
            <p className="text-sm font-semibold text-navy-700 mb-3">Campos personalizados</p>
            <CustomFields objectType={objectType} objectId={objectId} />
          </Card>
        </div>

        {/* Centro: actividades */}
        <div>
          <ActivityPanel objectType={objectType} objectId={objectId} />
        </div>

        {/* Derecha: relaciones */}
        <div className="space-y-4">
          {extraPanel}
          {associations.map((group) => (
            <Card key={group.heading} className="p-4">
              <p className="text-sm font-semibold text-navy-700 mb-3">
                {group.heading}{' '}
                <span className="text-navy-500 font-normal">({group.items.length})</span>
              </p>
              {group.items.length === 0 ? (
                <p className="text-xs text-navy-500">Sin registros asociados.</p>
              ) : (
                <div className="space-y-2">
                  {group.items.map((item) => {
                    const content = (
                      <div className="border border-border-light rounded-md p-2.5 hover:bg-canvas transition-colors">
                        <p className="text-sm font-medium text-link-500 leading-snug">{item.title}</p>
                        {item.subtitle && (
                          <p className="text-xs text-navy-500 mt-0.5">{item.subtitle}</p>
                        )}
                      </div>
                    )
                    return item.to ? (
                      <Link key={item.id} to={item.to} className="block">
                        {content}
                      </Link>
                    ) : (
                      <div key={item.id}>{content}</div>
                    )
                  })}
                </div>
              )}
            </Card>
          ))}
        </div>
      </div>
    </div>
  )
}

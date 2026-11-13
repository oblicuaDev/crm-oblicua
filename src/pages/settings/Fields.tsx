import { useState } from 'react'
import { useCrm } from '../../context/CrmContext'
import { Badge, Button, Card, ConfirmDialog, Input, Label, Modal, Select, Textarea } from '../../components/ui'
import { formatDate } from '../../lib/format'
import { FIELD_TYPE_LABELS, type CustomFieldGroup, type FieldType, type ObjectType } from '../../types'

const objectTabs: { value: ObjectType; label: string }[] = [
  { value: 'contact', label: 'Contactos' },
  { value: 'company', label: 'Empresas' },
  { value: 'deal', label: 'Negocios' },
]

/** Caja de los campos base; también reúne los campos sin grupo. */
const KEY_INFO = 'Información clave'

/** Campos base del CRM. */
const defaultFields: Record<ObjectType, string[]> = {
  contact: ['Correo electrónico', 'Nombre', 'Apellido', 'Teléfono principal', 'Propietario', 'Fecha de última actividad'],
  company: ['Dominio web de la empresa', 'Nombre de la empresa', 'Propietario', 'Fecha de última actividad'],
  deal: ['Nombre del negocio', 'Valor del negocio', 'Pipeline', 'Etapa del negocio', 'Propietario', 'Fecha de última actividad'],
}

function slugify(label: string) {
  return label
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
}

function Fields() {
  const { fieldsFor, fieldGroupsFor, addCustomField, deleteCustomField, setFieldGroup } = useCrm()
  const [tab, setTab] = useState<ObjectType>('contact')
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')

  const fields = fieldsFor(tab)
  const tabLabel = objectTabs.find((t) => t.value === tab)!.label
  const groups = fieldGroupsFor(tab)
  const groupOptions = [{ value: '', label: KEY_INFO }, ...groups.map((group) => ({ value: group.id, label: group.name }))]

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div>
          <h2 className="font-semibold text-navy-700">Campos</h2>
          <p className="text-sm text-navy-500">
            Administra los campos personalizados de cada tipo de objeto.
          </p>
        </div>
        <Button variant="primary" className="ml-auto" onClick={() => setOpen(true)}>
          Crear campo
        </Button>
      </div>

      {/* Tabs por tipo de objeto */}
      <div className="flex gap-1 border-b border-border-light mb-4">
        {objectTabs.map((t) => (
          <button
            key={t.value}
            onClick={() => setTab(t.value)}
            className={`px-4 py-2 text-sm border-b-2 -mb-px transition-colors ${
              tab === t.value
                ? 'border-accent-500 text-navy-700 font-medium'
                : 'border-transparent text-navy-500 hover:text-navy-700'
            }`}
          >
            {t.label}{' '}
            <span className="text-navy-500 font-normal">({fieldsFor(t.value).length})</span>
          </button>
        ))}
      </div>

      <FieldGroups objectType={tab} groups={groups} />

      <Card className="overflow-hidden mb-5">
        {error && <p role="alert" className="px-4 py-3 text-sm text-danger-500">{error}</p>}
        <div className="px-4 py-3 border-b border-border-light">
          <p className="text-sm font-medium text-navy-700">
            Campos personalizados de {tabLabel.toLowerCase()}
          </p>
        </div>
        {fields.length === 0 ? (
          <p className="p-6 text-center text-sm text-navy-500">
            No hay campos personalizados todavía para {tabLabel.toLowerCase()}.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-light text-left text-navy-500">
                <th className="py-2.5 px-4 font-medium">Etiqueta</th>
                <th className="py-2.5 px-4 font-medium">Nombre interno</th>
                <th className="py-2.5 px-4 font-medium">Grupo</th>
                <th className="py-2.5 px-4 font-medium">Tipo</th>
                <th className="py-2.5 px-4 font-medium">Opciones</th>
                <th className="py-2.5 px-4 font-medium">Obligatorio</th>
                <th className="py-2.5 px-4 font-medium">Creado</th>
                <th className="py-2.5 px-4 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {fields.map((f) => (
                <tr key={f.id} className="border-b border-border-light last:border-0">
                  <td className="py-2.5 px-4">
                    <p className="font-medium text-navy-700">{f.label}</p>
                    {f.description && (
                      <p className="text-xs text-navy-500 mt-0.5">{f.description}</p>
                    )}
                  </td>
                  <td className="py-2.5 px-4">
                    <code className="text-xs bg-canvas border border-border-light rounded px-1.5 py-0.5 text-navy-700">
                      {f.key}
                    </code>
                  </td>
                  <td className="py-2.5 px-4">
                    <Select value={f.groupId ?? ''} aria-label={`Grupo de ${f.label}`} options={groupOptions} className="max-w-48"
                      onChange={async (value) => {
                        setError('')
                        try { await setFieldGroup(f.id, value || undefined) }
                        catch { setError('No se pudo mover el campo de grupo. Inténtalo de nuevo.') }
                      }} />
                  </td>
                  <td className="py-2.5 px-4 text-navy-700">{FIELD_TYPE_LABELS[f.type]}</td>
                  <td className="py-2.5 px-4">
                    {f.options?.length ? (
                      <div className="flex flex-wrap gap-1">
                        {f.options.map((o) => (
                          <Badge key={o}>{o}</Badge>
                        ))}
                      </div>
                    ) : (
                      <span className="text-navy-500">—</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4">
                    <Badge tone={f.required ? 'warning' : 'neutral'}>
                      {f.required ? 'Sí' : 'No'}
                    </Badge>
                    {f.adminOnly && <span className="ml-1"><Badge tone="info">Solo administradores</Badge></span>}
                  </td>
                  <td className="py-2.5 px-4 text-navy-500">{formatDate(f.createdAt)}</td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      onClick={async () => {
                        setError('')
                        try { await deleteCustomField(f.id) }
                        catch { setError('No se pudo archivar el campo. Inténtalo de nuevo.') }
                      }}
                      className="text-xs text-danger-500 hover:underline"
                    >
                      Archivar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card className="p-4">
        <p className="text-sm font-medium text-navy-700 mb-2">
          Campos base de {tabLabel.toLowerCase()}
        </p>
        <p className="text-xs text-navy-500 mb-3">
          Vienen incluidos con el CRM y no se pueden eliminar.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {defaultFields[tab].map((f) => (
            <Badge key={f} tone="info">
              {f}
            </Badge>
          ))}
        </div>
      </Card>

      <NewFieldModal
        open={open}
        onClose={() => setOpen(false)}
        objectType={tab}
        objectLabel={tabLabel}
        groupOptions={groupOptions}
        onCreate={addCustomField}
      />
    </div>
  )
}

/** Grupos de un tipo de registro: cada uno es una caja en la ficha. */
function FieldGroups({ objectType, groups }: { objectType: ObjectType; groups: CustomFieldGroup[] }) {
  const { addFieldGroup, renameFieldGroup, removeFieldGroup, fieldsFor } = useCrm()
  const [editing, setEditing] = useState<{ group?: CustomFieldGroup; name: string } | null>(null)
  const [removing, setRemoving] = useState<CustomFieldGroup | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [listError, setListError] = useState('')
  const countOf = (group: CustomFieldGroup) => fieldsFor(objectType).filter((field) => field.groupId === group.id).length

  async function save() {
    if (!editing) return
    const name = editing.name.trim()
    if (!name) { setError('Escribe el nombre del grupo.'); return }
    if (name.toLocaleLowerCase('es-CO') === KEY_INFO.toLocaleLowerCase('es-CO')) { setError(`«${KEY_INFO}» es el nombre de los campos base.`); return }
    setSaving(true)
    setError('')
    try {
      if (editing.group) await renameFieldGroup(editing.group.id, name)
      else await addFieldGroup(objectType, name)
      setEditing(null)
    } catch {
      setError('No se pudo guardar. Revisa si ya existe un grupo con ese nombre.')
    } finally { setSaving(false) }
  }

  async function remove() {
    if (!removing) return
    setSaving(true)
    setListError('')
    try {
      await removeFieldGroup(removing.id)
      setRemoving(null)
    } catch {
      setListError('No se pudo archivar el grupo. Inténtalo de nuevo.')
      setRemoving(null)
    } finally { setSaving(false) }
  }

  return <Card className="p-4 mb-5">
    <div className="flex flex-wrap items-center gap-3 mb-3">
      <div>
        <p className="text-sm font-medium text-navy-700">Grupos de campos</p>
        <p className="text-xs text-navy-500">Cada grupo es una caja desplegable en la ficha, debajo de «{KEY_INFO}».</p>
      </div>
      <Button size="sm" className="ml-auto" onClick={() => { setError(''); setEditing({ name: '' }) }}>Crear grupo</Button>
    </div>
    {listError && <p role="alert" className="mb-2 text-sm text-danger-500">{listError}</p>}
    {groups.length === 0
      ? <p className="text-sm text-navy-500">Aún no hay grupos. Los campos sin grupo se muestran en «{KEY_INFO}».</p>
      : <ul className="divide-y divide-border-light">{groups.map((group) => <li key={group.id} className="flex items-center gap-3 py-2 text-sm">
        <span className="font-medium text-navy-700">{group.name}</span>
        <span className="text-xs text-navy-500">{countOf(group)} {countOf(group) === 1 ? 'campo' : 'campos'}</span>
        <button type="button" onClick={() => { setError(''); setEditing({ group, name: group.name }) }} className="ml-auto text-xs text-link-600 hover:underline">Renombrar</button>
        <button type="button" onClick={() => setRemoving(group)} className="text-xs text-danger-500 hover:underline">Archivar</button>
      </li>)}</ul>}
    <Modal open={Boolean(editing)} title={editing?.group ? 'Renombrar grupo' : 'Crear grupo de campos'} onClose={() => setEditing(null)}>
      <div className="space-y-4">
        <div>
          <Label>Nombre del grupo</Label>
          <Input autoFocus maxLength={120} value={editing?.name ?? ''} onChange={(e) => setEditing((current) => current && { ...current, name: e.target.value })} />
        </div>
        {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={() => setEditing(null)}>Cancelar</Button>
          <Button variant="primary" disabled={saving} onClick={() => { void save() }}>{saving ? 'Guardando…' : 'Guardar'}</Button>
        </div>
      </div>
    </Modal>
    <ConfirmDialog open={Boolean(removing)} busy={saving} title="Archivar grupo" confirmLabel="Archivar"
      message={<>¿Archivar <strong>{removing?.name}</strong>? Sus campos no se pierden: vuelven a «{KEY_INFO}».</>}
      onConfirm={() => { void remove() }} onCancel={() => setRemoving(null)} />
  </Card>
}

function NewFieldModal({
  open,
  onClose,
  objectType,
  objectLabel,
  groupOptions,
  onCreate,
}: {
  open: boolean
  onClose: () => void
  objectType: ObjectType
  objectLabel: string
  groupOptions: { value: string; label: string }[]
  onCreate: ReturnType<typeof useCrm>['addCustomField']
}) {
  const [label, setLabel] = useState('')
  const [type, setType] = useState<FieldType>('text')
  const [description, setDescription] = useState('')
  const [required, setRequired] = useState(false)
  const [adminOnly, setAdminOnly] = useState(false)
  const [optionsText, setOptionsText] = useState('')
  const [groupId, setGroupId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function reset() {
    setLabel('')
    setType('text')
    setDescription('')
    setRequired(false)
    setAdminOnly(false)
    setOptionsText('')
    setGroupId('')
  }

  return (
    <Modal open={open} title={`Crear campo en ${objectLabel}`} onClose={onClose}>
      <div className="space-y-4">
        {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
        <div>
          <Label>Etiqueta del campo</Label>
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Ej. Canal de origen"
          />
          {label && (
            <p className="text-xs text-navy-500 mt-1">
              Nombre interno: <code className="text-navy-700">{slugify(label)}</code>
            </p>
          )}
        </div>

        <div>
          <Label>Tipo de campo</Label>
          <Select
            value={type}
            onChange={(v) => setType(v as FieldType)}
            options={(Object.keys(FIELD_TYPE_LABELS) as FieldType[]).map((t) => ({
              value: t,
              label: FIELD_TYPE_LABELS[t],
            }))}
            className="w-full"
          />
        </div>

        <div>
          <Label>Grupo de campos</Label>
          <Select value={groupId} onChange={setGroupId} options={groupOptions} className="w-full" />
        </div>

        {type === 'select' && (
          <div>
            <Label>Opciones (una por línea)</Label>
            <Textarea
              rows={4}
              value={optionsText}
              onChange={(e) => setOptionsText(e.target.value)}
              placeholder={'Referido\nSitio web\nLinkedIn'}
            />
          </div>
        )}

        <div>
          <Label>Descripción</Label>
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ayuda para el equipo (opcional)"
          />
        </div>

        {type !== 'file' && (
          <label className="flex items-center gap-2 text-sm text-navy-700">
            <input
              type="checkbox"
              checked={required}
              onChange={(e) => setRequired(e.target.checked)}
              className="rounded border-border"
            />
            Campo obligatorio
          </label>
        )}
        <label className="flex items-start gap-2 text-sm text-navy-700">
          <input type="checkbox" checked={adminOnly} onChange={(e) => setAdminOnly(e.target.checked)} className="mt-0.5 rounded border-border" />
          <span>
            Solo administradores
            <span className="block text-xs text-navy-500">Lo ven y editan solo el superadministrador y los administradores. No sale en búsquedas, API ni webhooks.</span>
          </span>
        </label>

        <div className="flex justify-end gap-2">
          <Button
            onClick={() => {
              reset()
              onClose()
            }}
          >
            Cancelar
          </Button>
          <Button
            variant="primary"
            disabled={saving}
            onClick={async () => {
              const key = slugify(label)
              const options = optionsText.split('\n').map((option) => option.trim()).filter(Boolean)
              if (!label.trim() || !/^[a-z][a-z0-9_]{0,63}$/.test(key)) {
                setError('Escribe una etiqueta que comience con una letra.')
                return
              }
              if (type === 'select' && options.length === 0) {
                setError('Agrega al menos una opción para la lista.')
                return
              }
              setSaving(true)
              setError('')
              try { await onCreate({
                objectType,
                label: label.trim(),
                key,
                type,
                required: type !== 'file' && required,
                adminOnly,
                groupId: groupId || undefined,
                description: description.trim() || undefined,
                options: type === 'select' ? [...new Set(options)] : undefined,
              })
                reset()
                onClose()
              } catch {
                setError('No se pudo crear el campo. Revisa si el nombre interno ya existe.')
              } finally { setSaving(false) }
            }}
          >
            {saving ? 'Guardando…' : 'Crear campo'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export default Fields

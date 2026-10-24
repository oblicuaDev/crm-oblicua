import { useState } from 'react'
import { useCrm } from '../../context/CrmContext'
import { Avatar, Badge, Button, Card, Input, Label, Modal, Select } from '../../components/ui'
import type { Role } from '../../types'

const roleLabels: Record<Role, string> = {
  admin: 'Administrador',
  manager: 'Gerente',
  sales: 'Ventas',
}

function Team() {
  const { users, updateUser } = useCrm()
  const [inviteOpen, setInviteOpen] = useState(false)

  return (
    <div>
      <div className="flex items-center gap-3 mb-4">
        <div>
          <h2 className="font-semibold text-navy-700">Administrar equipo</h2>
          <p className="text-sm text-navy-500">Usuarios con acceso a la cuenta de Oblicua.</p>
        </div>
        <Button variant="primary" className="ml-auto" onClick={() => setInviteOpen(true)}>
          Invitar usuario
        </Button>
      </div>

      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border-light text-left text-navy-500">
              <th className="py-2.5 px-3 font-medium">Usuario</th>
              <th className="py-2.5 px-3 font-medium">Correo</th>
              <th className="py-2.5 px-3 font-medium">Cargo</th>
              <th className="py-2.5 px-3 font-medium">Rol</th>
              <th className="py-2.5 px-3 font-medium">Estado</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-b border-border-light last:border-0">
                <td className="py-2.5 px-3">
                  <div className="flex items-center gap-2">
                    <Avatar initials={u.initials} size="md" />
                    <span className="text-navy-700 font-medium">{u.name}</span>
                  </div>
                </td>
                <td className="py-2.5 px-3 text-navy-700">{u.email}</td>
                <td className="py-2.5 px-3 text-navy-700">{u.jobTitle}</td>
                <td className="py-2.5 px-3">
                  <Select
                    value={u.role}
                    onChange={(v) => updateUser(u.id, { role: v as Role })}
                    options={(Object.keys(roleLabels) as Role[]).map((r) => ({
                      value: r,
                      label: roleLabels[r],
                    }))}
                  />
                </td>
                <td className="py-2.5 px-3">
                  <button onClick={() => updateUser(u.id, { active: !u.active })}>
                    <Badge tone={u.active ? 'success' : 'neutral'}>
                      {u.active ? 'Activo' : 'Desactivado'}
                    </Badge>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Modal open={inviteOpen} title="Invitar usuario" onClose={() => setInviteOpen(false)}>
        <div className="space-y-4">
          <div>
            <Label>Correo</Label>
            <Input type="email" placeholder="nuevo@oblicua.co" />
          </div>
          <div>
            <Label>Rol</Label>
            <Select
              value="sales"
              onChange={() => {}}
              options={(Object.keys(roleLabels) as Role[]).map((r) => ({
                value: r,
                label: roleLabels[r],
              }))}
              className="w-full"
            />
          </div>
          <p className="text-xs text-navy-500">
            Demo: la invitación no se envía realmente.
          </p>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setInviteOpen(false)}>Cancelar</Button>
            <Button variant="primary" onClick={() => setInviteOpen(false)}>
              Enviar invitación
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

export default Team

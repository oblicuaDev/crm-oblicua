import { useState } from 'react'
import { useCrm } from '../../context/CrmContext'
import { Avatar, Badge, Button, Card, Input, Label } from '../../components/ui'

const roleLabels = { admin: 'Administrador', manager: 'Gerente', sales: 'Ventas' } as const

function Profile() {
  const { currentUser, updateUser } = useCrm()
  const [name, setName] = useState(currentUser.name)
  const [email, setEmail] = useState(currentUser.email)
  const [phone, setPhone] = useState(currentUser.phone ?? '')
  const [jobTitle, setJobTitle] = useState(currentUser.jobTitle ?? '')
  const [saved, setSaved] = useState(false)

  return (
    <div className="space-y-5 max-w-xl">
      <div>
        <h2 className="font-semibold text-navy-700">Perfil personal</h2>
        <p className="text-sm text-navy-500">Tu información dentro de la cuenta.</p>
      </div>

      <Card className="p-5">
        <div className="flex items-center gap-3 mb-5">
          <Avatar initials={currentUser.initials} size="lg" />
          <div>
            <p className="font-semibold text-navy-700">{currentUser.name}</p>
            <Badge tone="info">{roleLabels[currentUser.role]}</Badge>
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <Label>Nombre completo</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <Label>Correo</Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <Label>Teléfono</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div>
            <Label>Cargo</Label>
            <Input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="primary"
              onClick={() => {
                updateUser(currentUser.id, { name, email, phone, jobTitle })
                setSaved(true)
                setTimeout(() => setSaved(false), 2000)
              }}
            >
              Guardar cambios
            </Button>
            {saved && <span className="text-sm text-green-600">Guardado</span>}
          </div>
        </div>
      </Card>

      <Card className="p-5">
        <p className="font-semibold text-navy-700 mb-3">Seguridad</p>
        <p className="text-sm text-navy-500 mb-3">
          Demo: el cambio de contraseña no está conectado.
        </p>
        <Button>Cambiar contraseña</Button>
      </Card>
    </div>
  )
}

export default Profile

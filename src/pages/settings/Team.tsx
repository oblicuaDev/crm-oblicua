import { useAuth } from '../../context/AuthContext'
import { Avatar, Badge, Card } from '../../components/ui'

export default function Team() {
  const { currentUser, organization, profile } = useAuth()
  if (!currentUser || !profile) return null
  return <div className="space-y-4">
    <div><h2 className="font-semibold text-navy-700">Equipo de {organization?.name}</h2><p className="text-sm text-navy-500">Tu acceso a la empresa.</p></div>
    <Card className="p-5">
      <div className="flex items-center gap-3"><Avatar initials={currentUser.initials} size="lg" /><div><p className="font-medium text-navy-700">{currentUser.name}</p><p className="text-sm text-navy-500">{currentUser.email} · {currentUser.jobTitle}</p></div><Badge tone="info">{profile.role === 'superadmin' ? 'Superadministrador' : profile.role}</Badge></div>
      <p className="mt-4 text-sm text-navy-500">La invitación de más usuarios estará disponible en una próxima etapa.</p>
    </Card>
  </div>
}

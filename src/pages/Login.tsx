import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useCrm } from '../context/CrmContext'
import { Button, Input, Label } from '../components/ui'

function Login() {
  const { login, users } = useCrm()
  const navigate = useNavigate()
  const [email, setEmail] = useState('nestor@oblicua.co')
  const [password, setPassword] = useState('demo1234')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    login(email)
    navigate('/')
  }

  return (
    <div className="min-h-screen bg-canvas flex flex-col items-center justify-center p-6 font-sans">
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-2 justify-center mb-6">
          <div className="w-9 h-9 rounded bg-orange-500 text-white flex items-center justify-center font-bold">
            O
          </div>
          <span className="text-lg font-semibold text-navy-700">Oblicua CRM</span>
        </div>

        <div className="bg-white border border-border-light rounded-lg p-6">
          <h1 className="font-serif text-2xl text-navy-700 mb-1 text-center">Iniciar sesión</h1>
          <p className="text-sm text-navy-500 mb-6 text-center">
            Prototipo demo — cualquier contraseña funciona
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label>Correo</Label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tucorreo@oblicua.co"
                required
              />
            </div>
            <div>
              <Label>Contraseña</Label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <Button type="submit" variant="primary" className="w-full">
              Iniciar sesión
            </Button>
          </form>

          <div className="text-center mt-4">
            <Link to="/forgot-password" className="text-sm text-teal-500 hover:text-teal-600">
              ¿Olvidaste tu contraseña?
            </Link>
          </div>
        </div>

        <div className="mt-4 bg-white border border-border-light rounded-lg p-4">
          <p className="text-xs font-medium text-navy-500 mb-2">Usuarios demo disponibles</p>
          <div className="space-y-1">
            {users.map((u) => (
              <button
                key={u.id}
                onClick={() => setEmail(u.email)}
                className="w-full text-left text-xs text-navy-700 hover:text-teal-600 flex justify-between"
              >
                <span>{u.name}</span>
                <span className="text-navy-500">{u.email}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export default Login

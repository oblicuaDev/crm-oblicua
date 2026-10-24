import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Input, Label } from '../components/ui'

function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)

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
          {sent ? (
            <>
              <h1 className="font-serif text-2xl text-navy-700 mb-2 text-center">
                Revisa tu correo
              </h1>
              <p className="text-sm text-navy-500 text-center mb-6">
                Enviamos un enlace de restablecimiento a <strong>{email}</strong>. (Demo: no se
                envía nada realmente.)
              </p>
              <Link to="/login">
                <Button variant="primary" className="w-full">
                  Volver a iniciar sesión
                </Button>
              </Link>
            </>
          ) : (
            <>
              <h1 className="font-serif text-2xl text-navy-700 mb-1 text-center">
                Restablecer contraseña
              </h1>
              <p className="text-sm text-navy-500 mb-6 text-center">
                Te enviaremos un enlace para crear una nueva contraseña.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  setSent(true)
                }}
                className="space-y-4"
              >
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
                <Button type="submit" variant="primary" className="w-full">
                  Enviar enlace
                </Button>
              </form>
              <div className="text-center mt-4">
                <Link to="/login" className="text-sm text-teal-500 hover:text-teal-600">
                  Volver a iniciar sesión
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default ForgotPassword

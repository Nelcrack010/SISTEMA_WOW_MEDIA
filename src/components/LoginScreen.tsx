'use client'

import { useState } from 'react'
import { useFormStatus } from 'react-dom'
import { loginFormAction } from '@/app/(frontend)/actions'

const demoAccounts = [
  { label: 'Administrador', username: 'admin', email: 'admin@wowmedia.live', password: 'Wowmedia2026!' },
  { label: 'Operador', username: 'operador', email: 'operador@wowmedia.live', password: 'Operador2026!' },
]

function LoginButton() {
  const { pending } = useFormStatus()
  return <button type="submit" disabled={pending}>{pending ? 'Ingresando…' : 'Ingresar al panel'}</button>
}

export default function LoginScreen({ error }: { error?: string }) {
  const [credentials, setCredentials] = useState(demoAccounts[0])

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="login-brand"><span>W</span><strong>WOWMEDIA</strong><small>LIVE</small></div>
        <div className="login-heading">
          <span>Panel de operaciones</span>
          <h1>Inicia sesión</h1>
          <p>Accede con el usuario asignado a tu cuenta.</p>
        </div>
        <form action={loginFormAction}>
          <label>Usuario<input name="username" autoComplete="username" value={credentials.username} onChange={(event) => setCredentials({ ...credentials, username: event.target.value })} /></label>
          <label>Contraseña<input name="password" type="password" autoComplete="current-password" value={credentials.password} onChange={(event) => setCredentials({ ...credentials, password: event.target.value })} /></label>
          {error && (
            <p className="login-error">
              {error === 'campos'
                ? 'Ingresa el usuario y la contraseña.'
                : error === 'servidor'
                  ? 'No se pudo conectar con el servicio de autenticación. Revisa la consola del servidor.'
                  : 'Usuario o contraseña incorrectos.'}
            </p>
          )}
          <LoginButton />
        </form>
        <div className="demo-accounts">
          <div><strong>Credenciales de prueba</strong><span>Selecciona un rol para completar los campos.</span></div>
          {demoAccounts.map((account) => <button key={account.label} type="button" className={credentials.label === account.label ? 'active' : ''} onClick={() => setCredentials(account)}><strong>{account.label}</strong><span>{account.username} · {account.email}</span></button>)}
        </div>
      </section>
    </main>
  )
}

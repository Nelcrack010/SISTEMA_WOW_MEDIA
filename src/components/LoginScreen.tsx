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
  return (
    <button type="submit" className="login-submit" disabled={pending}>
      {pending ? 'Ingresando…' : 'Ingresar al panel'}
    </button>
  )
}

/**
 * Pantalla de inicio de sesión centrada y adaptable para acceder al panel de WOWMEDIA LIVE.
 */
export default function LoginScreen({ error }: { error?: string }) {
  const [credentials, setCredentials] = useState(demoAccounts[0])
  const [showPassword, setShowPassword] = useState(false)

  return (
    <main className="login-page">
      <div className="login-bg-glow" aria-hidden="true" />
      <section className="login-card">
        <header className="login-header">
          <div className="login-brand">
            <span>W</span>
            <strong>WOWMEDIA</strong>
            <small>LIVE</small>
          </div>
          <div className="login-heading">
            <span>Panel de operaciones en vivo</span>
            <h1>Bienvenido de vuelta</h1>
            <p>Inicia sesión para controlar dinámicas, regalos y widgets OBS en tiempo real.</p>
          </div>
        </header>

        <form className="login-form" action={loginFormAction}>
          <label className="login-field">
            <span>Usuario</span>
            <input
              name="username"
              autoComplete="username"
              placeholder="Ej. admin"
              value={credentials.username}
              onChange={(event) => setCredentials({ ...credentials, username: event.target.value })}
            />
          </label>

          <label className="login-field">
            <span>Contraseña</span>
            <div className="login-password-wrap">
              <input
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="••••••••"
                value={credentials.password}
                onChange={(event) =>
                  setCredentials({ ...credentials, password: event.target.value })
                }
              />
              <button
                type="button"
                className="login-toggle-pw"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
              >
                {showPassword ? 'Ocultar' : 'Ver'}
              </button>
            </div>
          </label>

          {error && (
            <p className="login-error" role="alert">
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
          <div className="demo-accounts-head">
            <strong>Acceso rápido de prueba</strong>
            <span>Haz clic en un perfil para rellenar tus credenciales.</span>
          </div>
          {demoAccounts.map((account) => (
            <button
              key={account.label}
              type="button"
              className={credentials.label === account.label ? 'active' : ''}
              onClick={() => setCredentials(account)}
            >
              <strong>{account.label}</strong>
              <span>
                {account.username} · {account.email}
              </span>
            </button>
          ))}
        </div>
      </section>
    </main>
  )
}

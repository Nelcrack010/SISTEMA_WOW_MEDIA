'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  createAppUserAction,
  deleteAppUserAction,
  updateAppUserRoleAction,
} from '@/app/(frontend)/actions'
import type { DashboardUser, ManagedUser, Role } from '@/types/wowmedia'
import { UserFormModal } from './Drawers'
import { Button, Icon } from './ui'

/**
 * Vista de perfil del usuario actual y administración real de cuentas en Payload CMS.
 */
export function UserView({
  user,
  managedUsers,
  onLogout,
  isLoggingOut,
}: {
  user: DashboardUser
  managedUsers: ManagedUser[]
  onLogout: () => void
  isLoggingOut: boolean
}) {
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)

  const permissions =
    user.role === 'administrador'
      ? [
          'En Vivo · Operación completa',
          'Configuración · Edición',
          'Widgets · Edición',
          'Reportes · Acceso completo',
          'Usuarios · Administración',
        ]
      : [
          'En Vivo · Operación completa',
          'Configuración · Edición',
          'Widgets · Edición',
          'Reportes · Sin acceso',
          'Perfil · Consulta y cierre de sesión',
        ]

  async function handleCreateUser(data: {
    name: string
    username: string
    password: string
    email: string
    role: Role
  }) {
    const res = await createAppUserAction(data)
    if (res.success) {
      setFeedback(`Usuario @${data.username.trim().toLowerCase()} creado correctamente.`)
      router.refresh()
    }
    return res
  }

  async function handleRoleChange(memberId: string, role: Role) {
    const res = await updateAppUserRoleAction(memberId, role)
    if (!res.success) {
      setFeedback(res.error ?? 'No se pudo actualizar el rol.')
      return
    }
    setFeedback('Rol actualizado en la base de datos.')
    router.refresh()
  }

  async function handleDeleteUser(member: ManagedUser) {
    const res = await deleteAppUserAction(member.id)
    if (!res.success) {
      setFeedback(res.error ?? 'No se pudo eliminar el usuario.')
      return
    }
    setFeedback(`Usuario @${member.username} eliminado.`)
    router.refresh()
  }

  return (
    <>
      <div className="page-heading compact">
        <div>
          <p className="eyebrow">Cuenta y permisos</p>
          <h1>Usuario</h1>
          <p>Perfil operativo y permisos definidos por el rol.</p>
        </div>
        <Button tone="danger" onClick={onLogout}>
          {isLoggingOut ? 'Cerrando sesión…' : 'Cerrar sesión'}
        </Button>
      </div>

      {feedback && <div className="sync-success">{feedback}</div>}

      <div className="user-page-grid">
        <section className="panel profile-card">
          <div className="profile-avatar">
            {user.name
              .split(' ')
              .map((x) => x[0])
              .slice(0, 2)
              .join('')}
          </div>
          <div>
            <span>PERFIL ACTUAL</span>
            <h2>{user.name}</h2>
            <p>
              @{user.username} · {user.email || 'Correo informativo no registrado'}
            </p>
            <b>{user.role === 'administrador' ? 'Administrador' : 'Operador'}</b>
          </div>
        </section>

        <section className="panel permissions-card">
          <div className="panel-head">
            <div>
              <h2>Permisos asignados</h2>
              <p>Definidos por el rol de la cuenta</p>
            </div>
          </div>
          <div className="permission-list">
            {permissions.map((x) => (
              <div key={x}>
                <i />
                {x}
              </div>
            ))}
          </div>
        </section>
      </div>

      {user.role === 'administrador' && (
        <section className="panel users-admin">
          <div className="panel-head">
            <div>
              <h2>Administración de usuarios</h2>
              <p>Roles fijos y acceso por nombre de usuario en SQLite</p>
            </div>
            <Button icon="plus" onClick={() => setCreating(true)}>
              Agregar usuario
            </Button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Usuario</th>
                <th>Correo informativo</th>
                <th>Rol</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {managedUsers.map((m) => {
                const isSelf = m.username === user.username
                return (
                  <tr key={m.id}>
                    <td>
                      <strong>{m.name}</strong>
                    </td>
                    <td>@{m.username}</td>
                    <td>{m.email || '—'}</td>
                    <td>
                      <select
                        className="participant-select"
                        value={m.role ?? 'operador'}
                        disabled={isSelf}
                        onChange={(e) => handleRoleChange(m.id, e.target.value as Role)}
                      >
                        <option value="administrador">Administrador</option>
                        <option value="operador">Operador</option>
                      </select>
                    </td>
                    <td>
                      <span className="complete">Activo</span>
                    </td>
                    <td>
                      {isSelf ? (
                        <span className="time">Sesión actual</span>
                      ) : (
                        <button
                          type="button"
                          className="delete-link"
                          title="Eliminar usuario"
                          onClick={() => handleDeleteUser(m)}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      )}

      {creating && (
        <UserFormModal onClose={() => setCreating(false)} onSubmit={handleCreateUser} />
      )}
    </>
  )
}

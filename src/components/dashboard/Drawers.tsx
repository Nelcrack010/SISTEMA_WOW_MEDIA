'use client'

import { useMemo, useState } from 'react'
import type { GiftCatalogItem, Participant, Role, TeamId } from '@/types/wowmedia'
import { Avatar, Button, Icon } from './ui'

/**
 * Cajón lateral para ajustar manualmente los puntos de un participante en vivo.
 */
export function AdjustmentPanel({
  participant,
  multiplierActive,
  multiplierFactor,
  onClose,
  onApply,
}: {
  participant: Participant
  multiplierActive: boolean
  multiplierFactor: number
  onClose: () => void
  onApply: (delta: number, reason: string) => void
}) {
  const [amount, setAmount] = useState('100')
  const [reason, setReason] = useState('Corrección operativa')
  const [applyMultiplier, setApplyMultiplier] = useState(multiplierActive)

  const numericAmount = Math.max(0, Math.abs(Number(amount) || 0))
  const effectiveAdd = applyMultiplier && multiplierActive ? numericAmount * multiplierFactor : numericAmount

  return (
    <div className="drawer-backdrop" onMouseDown={onClose}>
      <aside className="side-drawer" onMouseDown={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div>
            <span>AJUSTE EN VIVO</span>
            <h2>{participant.name}</h2>
            <p>
              {participant.user} · {participant.score.toLocaleString('es-CO')} puntos actuales
            </p>
          </div>
          <button type="button" onClick={onClose}>
            Cerrar
          </button>
        </div>

        <div className="adjust-profile">
          <Avatar person={participant} size={54} />
          <div>
            <strong>Modificar puntaje</strong>
            <span>El cambio se reflejará en el panel y en el widget OBS inmediatamente.</span>
          </div>
        </div>

        <div className="quick-amounts">
          {[50, 100, 500, 1000, 2500].map((val) => (
            <button key={val} type="button" onClick={() => setAmount(String(val))}>
              {val.toLocaleString('es-CO')}
            </button>
          ))}
        </div>

        <label className="drawer-field">
          Cantidad de puntos
          <input
            type="number"
            min="1"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>

        <label className="drawer-field">
          Motivo
          <select value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="Corrección operativa">Corrección operativa</option>
            <option value="Regalo no detectado">Regalo no detectado</option>
            <option value="Tap-Tap acumulado">Tap-Tap acumulado</option>
            <option value="Penalización">Penalización</option>
          </select>
        </label>

        {multiplierActive && (
          <label className="timer-default-check">
            <input
              type="checkbox"
              checked={applyMultiplier}
              onChange={(e) => setApplyMultiplier(e.target.checked)}
            />
            <span>Aplicar multiplicador activo x{multiplierFactor} al sumar (+{effectiveAdd.toLocaleString('es-CO')} pts)</span>
          </label>
        )}

        <div className="drawer-actions">
          <Button tone="danger" onClick={() => onApply(-numericAmount, reason)}>
            Restar {numericAmount.toLocaleString('es-CO')}
          </Button>
          <Button tone="primary" onClick={() => onApply(effectiveAdd, reason)}>
            Sumar {effectiveAdd.toLocaleString('es-CO')}
          </Button>
        </div>
      </aside>
    </div>
  )
}

/**
 * Cajón para gestionar 50+ participantes reales sin detener la recolección ni reiniciar puntos.
 */
export function ParticipantDrawer({
  participants,
  onClose,
  onToggle,
  onAdd,
  onUpdateParticipant,
  onRemove,
}: {
  participants: Participant[]
  onClose: () => void
  onToggle: (id: number) => void
  onAdd: (user: string, name?: string, teamId?: TeamId) => void
  onUpdateParticipant: (id: number, patch: Partial<Participant>) => void
  onRemove: (id: number) => void
}) {
  const [user, setUser] = useState('@')
  const [name, setName] = useState('')
  const [teamId, setTeamId] = useState<TeamId>('rosa')
  const [search, setSearch] = useState('')
  const [viewFilter, setViewFilter] = useState<'todos' | 'activos' | 'pausa'>('todos')

  const activeCount = participants.filter((p) => p.active).length

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return participants.filter((p) => {
      if (viewFilter === 'activos' && !p.active) return false
      if (viewFilter === 'pausa' && p.active) return false
      if (!q) return true
      return p.name.toLowerCase().includes(q) || p.user.toLowerCase().includes(q)
    })
  }, [participants, search, viewFilter])

  function handleAdd() {
    if (user.trim().length < 2) return
    onAdd(user.trim(), name.trim() || undefined, teamId)
    setUser('@')
    setName('')
  }

  return (
    <div className="drawer-backdrop" onMouseDown={onClose}>
      <aside className="side-drawer participant-drawer" onMouseDown={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div>
            <span>EDICIÓN EN VIVO (50+ SOPORTADO)</span>
            <h2>Participantes ({participants.length})</h2>
            <p>
              {activeCount} activos en escena · {participants.length - activeCount} en reserva · sin reiniciar recolección
            </p>
          </div>
          <button type="button" onClick={onClose}>
            Cerrar
          </button>
        </div>

        <div className="inline-add-stack">
          <div className="inline-add">
            <input
              value={user}
              onChange={(e) => setUser(e.target.value.startsWith('@') ? e.target.value : `@${e.target.value}`)}
              placeholder="@usuario de TikTok"
            />
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nombre visible (opcional)"
            />
          </div>
          <div className="inline-add-actions">
            <select value={teamId} onChange={(e) => setTeamId(e.target.value as TeamId)}>
              <option value="rosa">Equipo Rosa</option>
              <option value="azul">Equipo Azul</option>
              <option value="morado">Equipo Morado</option>
            </select>
            <Button tone="primary" icon="plus" onClick={handleAdd}>
              Agregar participante
            </Button>
          </div>
        </div>

        <div className="drawer-search-row">
          <div className="search full">
            <Icon name="search" size={14} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre o @usuario..."
            />
          </div>
          <div className="quick-filters compact">
            <button
              type="button"
              className={viewFilter === 'todos' ? 'active' : ''}
              onClick={() => setViewFilter('todos')}
            >
              Todos ({participants.length})
            </button>
            <button
              type="button"
              className={viewFilter === 'activos' ? 'active' : ''}
              onClick={() => setViewFilter('activos')}
            >
              Activos ({activeCount})
            </button>
            <button
              type="button"
              className={viewFilter === 'pausa' ? 'active' : ''}
              onClick={() => setViewFilter('pausa')}
            >
              Reserva ({participants.length - activeCount})
            </button>
          </div>
        </div>

        <div className="participant-scroll">
          {filtered.map((p) => (
            <div className={`participant-admin-row ${p.active ? '' : 'is-paused'}`} key={p.id}>
              <Avatar person={p} />
              <div className="participant-admin-info">
                <strong>
                  {p.name}
                  <select
                    aria-label={`Equipo de ${p.name}`}
                    className="mini-team-select"
                    value={p.teamId}
                    onChange={(e) => onUpdateParticipant(p.id, { teamId: e.target.value as TeamId })}
                  >
                    <option value="rosa">Rosa</option>
                    <option value="azul">Azul</option>
                    <option value="morado">Morado</option>
                  </select>
                </strong>
                <span>
                  {p.user} · {p.score.toLocaleString('es-CO')} pts · {p.wins} wins
                </span>
              </div>
              <div className="participant-row-actions">
                <button type="button" onClick={() => onToggle(p.id)}>
                  {p.active ? 'Baja temporal' : 'Reingresar'}
                </button>
                {participants.length > 2 && (
                  <button
                    type="button"
                    className="delete-link"
                    title="Eliminar participante"
                    onClick={() => onRemove(p.id)}
                  >
                    <Icon name="trash" size={13} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </aside>
    </div>
  )
}

/**
 * Cajón para consultar, crear o editar regalos del catálogo de TikTok.
 */
export function GiftCatalogDrawer({
  catalog,
  onClose,
  onSaveCatalog,
}: {
  catalog: GiftCatalogItem[]
  onClose: () => void
  onSaveCatalog: (next: GiftCatalogItem[]) => void
}) {
  const [name, setName] = useState('')
  const [points, setPoints] = useState('500')
  const [category, setCategory] = useState<GiftCatalogItem['category']>('Medio')

  function addGift() {
    const cleanName = name.trim()
    const pts = Math.max(1, Number.parseInt(points || '100', 10) || 100)
    if (!cleanName) return
    const nextId = Math.max(0, ...catalog.map((g) => g.id)) + 1
    onSaveCatalog([...catalog, { id: nextId, name: cleanName, points: pts, category }])
    setName('')
    setPoints('500')
  }

  function updatePoints(id: number, nextPts: number) {
    onSaveCatalog(
      catalog.map((g) => (g.id === id ? { ...g, points: Math.max(1, nextPts || 1) } : g)),
    )
  }

  function removeGift(id: number) {
    if (catalog.length <= 1) return
    onSaveCatalog(catalog.filter((g) => g.id !== id))
  }

  return (
    <div className="drawer-backdrop" onMouseDown={onClose}>
      <aside className="side-drawer participant-drawer" onMouseDown={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div>
            <span>CATÁLOGO DE REGALOS</span>
            <h2>Regalos configurados ({catalog.length})</h2>
            <p>Edita el puntaje por regalo o agrega nuevos regalos de TikTok.</p>
          </div>
          <button type="button" onClick={onClose}>
            Cerrar
          </button>
        </div>

        <div className="inline-add-stack">
          <div className="inline-add">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nombre del regalo (ej. Ballena)"
            />
            <input
              type="number"
              min={1}
              value={points}
              onChange={(e) => setPoints(e.target.value)}
              placeholder="Puntos"
            />
          </div>
          <div className="inline-add-actions">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as GiftCatalogItem['category'])}
            >
              <option value="Básico">Básico</option>
              <option value="Medio">Medio</option>
              <option value="Premium">Premium</option>
            </select>
            <Button tone="primary" icon="plus" onClick={addGift}>
              Agregar regalo
            </Button>
          </div>
        </div>

        <div className="participant-scroll">
          {catalog.map((item) => (
            <div className="catalog-row" key={item.id}>
              <div>
                <strong>{item.name}</strong>
                <span>{item.category}</span>
              </div>
              <input
                type="number"
                min={1}
                value={item.points}
                onChange={(e) => updatePoints(item.id, Number(e.target.value))}
                aria-label={`Puntos de ${item.name}`}
              />
              <button type="button" className="delete-link" onClick={() => removeGift(item.id)}>
                <Icon name="trash" size={14} />
              </button>
            </div>
          ))}
        </div>
      </aside>
    </div>
  )
}

/**
 * Modal rápido para registrar o simular una donación entrante en el registro único de regalos.
 */
export function RegisterGiftModal({
  catalog,
  participants,
  onClose,
  onCreate,
}: {
  catalog: GiftCatalogItem[]
  participants: Participant[]
  onClose: () => void
  onCreate: (payload: { donor: string; giftId: number; participantId: number }) => void
}) {
  const [donor, setDonor] = useState('@donador_live')
  const [giftId, setGiftId] = useState(catalog[0]?.id ?? 1)
  const [participantId, setParticipantId] = useState(0)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const cleanDonor = donor.trim().startsWith('@') ? donor.trim() : `@${donor.trim()}`
    if (cleanDonor.length < 2) return
    onCreate({ donor: cleanDonor, giftId, participantId })
    onClose()
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="confirm-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        <span className="confirm-icon">
          <Icon name="gift" />
        </span>
        <h2>Registrar regalo en vivo</h2>
        <p>Útil para cargar regalos manuales o simular eventos entrantes de TikTok.</p>
        <form onSubmit={handleSubmit} className="modal-form">
          <label className="drawer-field">
            Usuario donador
            <input value={donor} onChange={(e) => setDonor(e.target.value)} required />
          </label>
          <label className="drawer-field">
            Regalo del catálogo
            <select value={giftId} onChange={(e) => setGiftId(Number(e.target.value))}>
              {catalog.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} (+{g.points.toLocaleString('es-CO')} pts)
                </option>
              ))}
            </select>
          </label>
          <label className="drawer-field">
            Asignar a participante
            <select value={participantId} onChange={(e) => setParticipantId(Number(e.target.value))}>
              <option value={0}>Dejar sin asignar</option>
              {participants
                .filter((p) => p.active)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.user})
                  </option>
                ))}
            </select>
          </label>
          <div className="modal-actions">
            <Button onClick={onClose}>Cancelar</Button>
            <Button tone="primary" type="submit">
              Registrar regalo
            </Button>
          </div>
        </form>
      </section>
    </div>
  )
}

/**
 * Modal para crear un usuario operativo real en Payload CMS (solo administradores).
 */
export function UserFormModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void
  onSubmit: (data: {
    name: string
    username: string
    password: string
    email: string
    role: Role
  }) => Promise<{ success: boolean; error?: string }>
}) {
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('operador')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    const res = await onSubmit({ name, username, password, email, role })
    setSubmitting(false)
    if (!res.success) {
      setError(res.error ?? 'No se pudo crear el usuario.')
      return
    }
    onClose()
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="confirm-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        <span className="confirm-icon">
          <Icon name="users" />
        </span>
        <h2>Agregar usuario</h2>
        <p>La cuenta quedará guardada en la base de datos con acceso inmediato.</p>
        <form onSubmit={handleSubmit} className="modal-form">
          <label className="drawer-field">
            Nombre completo
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Camile Arriaga" required />
          </label>
          <label className="drawer-field">
            Usuario de acceso
            <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="camile" required />
          </label>
          <label className="drawer-field">
            Correo informativo (opcional)
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="camile@wowmedia.live" />
          </label>
          <label className="drawer-field">
            Contraseña
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mínimo 6 caracteres" required />
          </label>
          <label className="drawer-field">
            Rol del sistema
            <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="operador">Operador (sin acceso a Reportes)</option>
              <option value="administrador">Administrador (acceso total)</option>
            </select>
          </label>
          {error && <p className="login-error">{error}</p>}
          <div className="modal-actions">
            <Button onClick={onClose}>Cancelar</Button>
            <Button tone="primary" type="submit" disabled={submitting}>
              {submitting ? 'Guardando…' : 'Crear usuario'}
            </Button>
          </div>
        </form>
      </section>
    </div>
  )
}

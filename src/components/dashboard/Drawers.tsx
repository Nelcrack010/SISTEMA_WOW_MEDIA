'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  DEFAULT_TEAM_NAMES,
  classifyGiftCategory,
  getGiftBundleMultiplier,
} from '@/lib/wowmedia-defaults'
import type { GiftCatalogItem, Participant, Role, RoomInfo, TeamId, TikTokRemoteGift } from '@/types/wowmedia'
import type { TikTokProfilePreview } from './TikTokConnector'
import { Avatar, Button, GiftBadgeIcon, Icon, TikTokLogo } from './ui'

/**
 * Cajón lateral para ajustar manualmente los puntos de un participante en vivo.
 */
export function AdjustmentPanel({
  participant,
  currentScore,
  modeLabel = 'Activaciones',
  multiplierActive,
  multiplierFactor,
  onClose,
  onApply,
}: {
  participant: Participant
  currentScore?: number
  modeLabel?: string
  multiplierActive: boolean
  multiplierFactor: number
  onClose: () => void
  onApply: (delta: number, reason: string) => void
}) {
  const [amount, setAmount] = useState('100')
  const [reason, setReason] = useState('Corrección operativa')
  const [applyMultiplier, setApplyMultiplier] = useState(multiplierActive)
  const displayedScore = currentScore ?? participant.score

  const numericAmount = Math.max(0, Math.abs(Number(amount) || 0))
  const effectiveAdd = applyMultiplier && multiplierActive ? numericAmount * multiplierFactor : numericAmount

  return (
    <div className="drawer-backdrop" onMouseDown={onClose}>
      <aside className="side-drawer" onMouseDown={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div>
            <span>AJUSTE EN VIVO · {modeLabel.toUpperCase()}</span>
            <h2>{participant.name}</h2>
            <p>
              {participant.user} · {displayedScore.toLocaleString('es-CO')} puntos actuales en{' '}
              {modeLabel}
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
 * Cajón para gestionar salas de TikTok independientes (@sweetdance_wow, @girl_dancewow, etc.),
 * cada una con su propia lista de miembros y vinculación real con TikTok.
 */
export function RoomManagerDrawer({
  rooms,
  activeRoomHandle,
  onClose,
  onSelectRoom,
  onAddRoom,
  onSyncRoom,
  onSyncAllRooms,
  onDeleteRoom,
  syncingRoomId,
  syncingAllRooms,
}: {
  rooms: RoomInfo[]
  activeRoomHandle: string
  onClose: () => void
  onSelectRoom: (roomHandle: string) => void
  onAddRoom: (payload: {
    handle: string
    name?: string
    avatarUrl?: string
    verified?: boolean
    isLive?: boolean
    addHostAsMember: boolean
  }) => void
  onSyncRoom: (roomId: string) => void
  onSyncAllRooms: () => void
  onDeleteRoom: (roomId: string) => void
  syncingRoomId: string | null
  syncingAllRooms: boolean
}) {
  const [newHandle, setNewHandle] = useState('@')
  const [newName, setNewName] = useState('')
  const [addHostAsMember, setAddHostAsMember] = useState(false)
  const [lookup, setLookup] = useState<TikTokProfilePreview | null>(null)
  const [lookingUp, setLookingUp] = useState(false)
  const roomLookupSeqRef = useRef(0)

  useEffect(() => {
    const clean = newHandle.trim().replace(/^@+/, '')
    if (clean.length < 2) {
      roomLookupSeqRef.current += 1
      setLookup(null)
      setLookingUp(false)
      return
    }
    const seq = ++roomLookupSeqRef.current
    const timer = window.setTimeout(async () => {
      setLookingUp(true)
      try {
        const res = await fetch(
          `/api/wowmedia/tiktok-profile?username=${encodeURIComponent(clean)}`,
          { cache: 'no-store' },
        )
        if (!res.ok || seq !== roomLookupSeqRef.current) return
        const data = (await res.json()) as { profile?: TikTokProfilePreview }
        if (seq !== roomLookupSeqRef.current) return
        if (data.profile) {
          setLookup(data.profile)
          if (data.profile.found) {
            setNewName((prev) => (prev.trim() ? prev : data.profile!.displayName))
          }
        }
      } catch {
        if (seq === roomLookupSeqRef.current) setLookup(null)
      } finally {
        if (seq === roomLookupSeqRef.current) setLookingUp(false)
      }
    }, 550)
    return () => window.clearTimeout(timer)
  }, [newHandle])

  async function handleCreate() {
    const clean = newHandle.trim().replace(/^@+/, '')
    if (clean.length < 2) return

    let profile =
      lookup && lookup.username.toLowerCase() === clean.toLowerCase() && lookup.avatarUrl
        ? lookup
        : null

    if (!profile) {
      setLookingUp(true)
      try {
        const res = await fetch(
          `/api/wowmedia/tiktok-profile?username=${encodeURIComponent(clean)}`,
          { cache: 'no-store' },
        )
        if (res.ok) {
          const data = (await res.json()) as { profile?: TikTokProfilePreview }
          profile = data.profile ?? null
        }
      } catch {
        // Fallback al handle ingresado
      } finally {
        setLookingUp(false)
      }
    }

    onAddRoom({
      handle: `@${profile?.username || clean}`,
      name: newName.trim() || (profile?.found ? profile.displayName : undefined),
      avatarUrl: profile?.avatarUrl,
      verified: profile?.verified,
      isLive: profile?.isLive,
      addHostAsMember,
    })
    setNewHandle('@')
    setNewName('')
    setLookup(null)
  }

  return (
    <div className="drawer-backdrop" onMouseDown={onClose}>
      <aside className="side-drawer participant-drawer" onMouseDown={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div>
            <span>SALAS DE TIKTOK ({rooms.length})</span>
            <h2>Salas independientes</h2>
            <p>
              Cada sala tiene sus propios miembros, puntajes y cuenta real de TikTok vinculada.
            </p>
          </div>
          <button type="button" onClick={onClose}>
            Cerrar
          </button>
        </div>

        <div className="inline-add-stack">
          <div className="inline-add">
            <input
              value={newHandle}
              onChange={(e) =>
                setNewHandle(e.target.value.startsWith('@') ? e.target.value : `@${e.target.value}`)
              }
              placeholder="@cuenta (ej. @sweetdance_wow)"
            />
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nombre de la sala"
            />
          </div>

          <label className="timer-default-check" style={{ marginTop: 0 }}>
            <input
              type="checkbox"
              checked={addHostAsMember}
              onChange={(e) => setAddHostAsMember(e.target.checked)}
            />
            <span>Opcional: añadir también esta cuenta como participante de la sala</span>
          </label>

          {lookup?.found && (
            <div className="tiktok-lookup-preview compact">
              <Avatar
                person={{ id: 1, name: lookup.displayName, avatarUrl: lookup.avatarUrl }}
                size={32}
              />
              <div>
                <strong>
                  {lookup.displayName}
                  {lookup.verified && <em className="verified-badge">✓</em>}
                </strong>
                <small>@{lookup.username} · lista para vincular</small>
              </div>
              <span className={`tiktok-live-chip ${lookup.isLive ? 'live' : ''}`}>
                {lookup.isLive ? 'EN VIVO' : 'TikTok'}
              </span>
            </div>
          )}

          <div className="inline-add-actions">
            <Button
              tone="primary"
              icon="plus"
              onClick={handleCreate}
              disabled={lookingUp || newHandle.trim().length < 3}
            >
              {lookingUp ? 'Buscando…' : 'Añadir sala'}
            </Button>
            <Button icon="link" disabled={syncingAllRooms} onClick={onSyncAllRooms}>
              {syncingAllRooms ? 'Vinculando…' : 'Vincular todas'}
            </Button>
          </div>
        </div>

        <div className="participant-scroll">
          {rooms.map((room, idx) => {
            const isCurrent = room.handle.toLowerCase() === activeRoomHandle.toLowerCase()
            const activeMembers = room.participants.filter((p) => p.active).length
            return (
              <div
                key={room.id}
                className={`room-drawer-row ${isCurrent ? 'is-current' : ''}`}
              >
                <Avatar
                  person={{ id: idx + 1, name: room.name || room.handle, avatarUrl: room.avatarUrl }}
                  size={40}
                />
                <div className="room-drawer-info">
                  <strong>
                    {room.name}
                    {room.tiktokLinked && <em className="linked-em">TikTok ✓</em>}
                    {room.isLive && <em className="participant-live-pill">LIVE</em>}
                  </strong>
                  <span>
                    <a
                      href={room.tiktokUrl || `https://www.tiktok.com/${room.handle}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {room.handle}
                    </a>
                    {' · '}
                    {activeMembers} activos / {room.participants.length} miembros
                  </span>
                </div>
                <div className="room-drawer-actions">
                  <button
                    type="button"
                    className={`tiktok-sync-btn ${room.tiktokLinked ? 'linked' : ''}`}
                    disabled={syncingRoomId === room.id}
                    onClick={() => onSyncRoom(room.id)}
                    title={`Vincular cuenta real ${room.handle} con TikTok`}
                  >
                    {syncingRoomId === room.id ? '…' : room.tiktokLinked ? 'Sync' : 'Vincular'}
                  </button>
                  {isCurrent ? (
                    <span className="room-current-badge">Activa</span>
                  ) : (
                    <button
                      type="button"
                      className="room-use-btn"
                      onClick={() => {
                        onSelectRoom(room.handle)
                        onClose()
                      }}
                    >
                      Entrar
                    </button>
                  )}
                  {rooms.length > 1 && !isCurrent && (
                    <button
                      type="button"
                      className="delete-link"
                      title="Eliminar sala"
                      onClick={() => onDeleteRoom(room.id)}
                    >
                      <Icon name="trash" size={13} />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </aside>
    </div>
  )
}

/**
 * Ventana modal amplia para gestionar todos los participantes reales (50+ soportado):
 * ver en cuadrícula, buscar, filtrar por estado/equipo, agregar, vincular y eliminar sin recortes.
 */
export function ParticipantDrawer({
  participants,
  onClose,
  onToggle,
  onAdd,
  onUpdateParticipant,
  onSyncParticipant,
  onSyncAllParticipants,
  syncingParticipantId,
  syncingAllParticipants,
  onRemove,
}: {
  participants: Participant[]
  teamNames?: Record<TeamId, string>
  teamCount?: 2 | 3
  onUpdateTeamName?: (teamId: TeamId, name: string) => void
  onClose: () => void
  onToggle: (id: number) => void
  onAdd: (
    user: string,
    name?: string,
    teamId?: TeamId,
    meta?: {
      avatarUrl?: string
      verified?: boolean
      isLive?: boolean
      followers?: number
      found?: boolean
    },
  ) => void
  onUpdateParticipant: (id: number, patch: Partial<Participant>) => void
  onSyncParticipant: (participantId: number, handleOverride?: string) => void
  onSyncAllParticipants: () => void
  syncingParticipantId: number | null
  syncingAllParticipants: boolean
  onRemove: (id: number) => void
}) {
  const [user, setUser] = useState('@')
  const [name, setName] = useState('')
  const [lookupResult, setLookupResult] = useState<TikTokProfilePreview | null>(null)
  const [lookingUp, setLookingUp] = useState(false)
  const [search, setSearch] = useState('')
  const [viewFilter, setViewFilter] = useState<'todos' | 'activos' | 'pausa'>('todos')
  const [sortBy, setSortBy] = useState<'orden' | 'nombre' | 'puntaje'>('orden')
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const lookupSeqRef = useRef(0)

  // Cerrar con la tecla Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Auto-limpiar confirmación de borrado después de 4s
  useEffect(() => {
    if (confirmDeleteId === null) return
    const timer = window.setTimeout(() => setConfirmDeleteId(null), 4000)
    return () => window.clearTimeout(timer)
  }, [confirmDeleteId])

  useEffect(() => {
    const clean = user.trim().replace(/^@+/, '')
    if (clean.length < 2) {
      lookupSeqRef.current += 1
      setLookupResult(null)
      setLookingUp(false)
      return
    }
    const seq = ++lookupSeqRef.current
    const timer = window.setTimeout(async () => {
      setLookingUp(true)
      try {
        const res = await fetch(
          `/api/wowmedia/tiktok-profile?username=${encodeURIComponent(clean)}`,
          { cache: 'no-store' },
        )
        if (!res.ok || seq !== lookupSeqRef.current) return
        const data = (await res.json()) as { profile?: TikTokProfilePreview }
        if (seq !== lookupSeqRef.current) return
        if (data.profile?.found) {
          setLookupResult(data.profile)
          setName((prev) => (prev.trim() ? prev : data.profile!.displayName))
        } else {
          setLookupResult(data.profile ?? null)
        }
      } catch {
        if (seq === lookupSeqRef.current) setLookupResult(null)
      } finally {
        if (seq === lookupSeqRef.current) setLookingUp(false)
      }
    }, 550)
    return () => window.clearTimeout(timer)
  }, [user])

  const activeCount = participants.filter((p) => p.active).length

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const base = participants.filter((p) => {
      if (viewFilter === 'activos' && !p.active) return false
      if (viewFilter === 'pausa' && p.active) return false
      if (!q) return true
      return (
        p.name.toLowerCase().includes(q) ||
        p.user.toLowerCase().includes(q) ||
        (p.gift ?? '').toLowerCase().includes(q)
      )
    })

    if (sortBy === 'nombre') {
      return [...base].sort((a, b) => a.name.localeCompare(b.name, 'es'))
    }
    if (sortBy === 'puntaje') {
      return [...base].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'es'))
    }
    return base
  }, [participants, search, viewFilter, sortBy])

  async function handleAdd() {
    const clean = user.trim().replace(/^@+/, '')
    if (clean.length < 2) return

    let profile =
      lookupResult &&
      lookupResult.username.toLowerCase() === clean.toLowerCase() &&
      lookupResult.avatarUrl
        ? lookupResult
        : null

    if (!profile) {
      setLookingUp(true)
      try {
        const res = await fetch(
          `/api/wowmedia/tiktok-profile?username=${encodeURIComponent(clean)}`,
          { cache: 'no-store' },
        )
        if (res.ok) {
          const data = (await res.json()) as { profile?: TikTokProfilePreview }
          profile = data.profile ?? null
        }
      } catch {
        // Fallback sin datos remotos
      } finally {
        setLookingUp(false)
      }
    }

    onAdd(
      `@${profile?.username || clean}`,
      name.trim() || (profile?.found ? profile.displayName : undefined),
      'rosa',
      {
        avatarUrl: profile?.avatarUrl,
        verified: profile?.verified,
        isLive: profile?.isLive,
        followers: profile?.followers,
        found: profile?.found,
      },
    )
    setUser('@')
    setName('')
    setLookupResult(null)
  }

  return (
    <div
      className="participants-modal-backdrop"
      onMouseDown={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Gestión de participantes"
    >
      <div className="participants-modal" onMouseDown={(e) => e.stopPropagation()}>
        {/* Encabezado */}
        <header className="participants-modal-head">
          <div>
            <span className="participants-modal-eyebrow">EDICIÓN EN VIVO (50+ SOPORTADO)</span>
            <h2>Participantes ({participants.length})</h2>
            <p>
              <strong>{activeCount}</strong> activos en escena ·{' '}
              <strong>{participants.length - activeCount}</strong> en reserva · sin reiniciar
              recolección
            </p>
          </div>
          <div className="participants-modal-head-actions">
            <Button
              icon="link"
              disabled={syncingAllParticipants}
              onClick={onSyncAllParticipants}
            >
              {syncingAllParticipants ? 'Vinculando…' : 'Vincular activos'}
            </Button>
            <Button icon="x" onClick={onClose}>
              Cerrar
            </Button>
          </div>
        </header>

        {/* Bloque para agregar participantes (el equipo se asigna desde la dinámica Equipos) */}
        <div className="participants-modal-top">
          <form
            className="participants-add-bar no-team"
            onSubmit={(e) => {
              e.preventDefault()
              void handleAdd()
            }}
          >
            <input
              value={user}
              onChange={(e) =>
                setUser(e.target.value.startsWith('@') ? e.target.value : `@${e.target.value}`)
              }
              placeholder="@usuario de TikTok"
              aria-label="Usuario de TikTok a agregar"
            />
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nombre visible (opcional)"
              aria-label="Nombre visible"
            />
            <Button
              type="submit"
              tone="primary"
              icon="plus"
              disabled={lookingUp || user.trim().replace(/^@+/, '').length < 2}
            >
              {lookingUp ? 'Vinculando…' : 'Agregar participante'}
            </Button>
          </form>

          {lookupResult?.found && (
            <div className="tiktok-lookup-preview compact">
              <Avatar
                person={{ id: 1, name: lookupResult.displayName, avatarUrl: lookupResult.avatarUrl }}
                size={34}
              />
              <div>
                <strong>
                  {lookupResult.displayName}
                  {lookupResult.verified && <em className="verified-badge">✓</em>}
                </strong>
                <small>
                  @{lookupResult.username} ·{' '}
                  {lookupResult.avatarUrl
                    ? 'cuenta y foto vinculadas'
                    : 'sin foto disponible aún (se reintentará al agregar)'}
                </small>
              </div>
              <span className={`tiktok-live-chip ${lookupResult.isLive ? 'live' : ''}`}>
                {lookupResult.isLive ? 'EN VIVO' : 'TikTok'}
              </span>
            </div>
          )}

          {/* Barra de búsqueda, filtros y orden (los equipos se asignan desde la pestaña Equipos) */}
          <div className="participants-toolbar">
            <div className="search participants-search">
              <Icon name="search" size={15} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nombre, @usuario o regalo activador…"
              />
              {search && (
                <button
                  type="button"
                  className="participants-clear-search"
                  onClick={() => setSearch('')}
                  aria-label="Limpiar búsqueda"
                >
                  ×
                </button>
              )}
            </div>

            <div className="quick-filters compact participants-status-pills">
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

            <select
              className="participants-toolbar-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'orden' | 'nombre' | 'puntaje')}
              aria-label="Ordenar participantes"
            >
              <option value="orden">Orden actual</option>
              <option value="nombre">Nombre (A–Z)</option>
              <option value="puntaje">Mayor puntaje</option>
            </select>
          </div>
        </div>

        {/* Cuadrícula amplia de todos los usuarios */}
        <div className="participants-modal-body">
          {filtered.length === 0 ? (
            <div className="participants-empty">
              <Icon name="users" size={28} />
              <strong>Sin resultados</strong>
              <p>No hay participantes que coincidan con tu búsqueda o filtro actual.</p>
            </div>
          ) : (
            <div className="participants-modal-grid">
              {filtered.map((p) => {
                const isConfirmingDelete = confirmDeleteId === p.id
                return (
                  <article
                    className={`participant-card-item ${p.active ? '' : 'is-paused'}`}
                    key={p.id}
                  >
                    <div className="participant-card-main">
                      <Avatar person={p} size={46} />
                      <div className="participant-card-info">
                        <div className="participant-card-title">
                          <strong title={p.name}>{p.name}</strong>
                          {p.tiktokLinked && <em className="linked-em">TikTok ✓</em>}
                          {p.isLive && <em className="participant-live-pill">LIVE</em>}
                          {!p.active && <em className="participant-reserve-pill">Reserva</em>}
                        </div>

                        <div className="participant-card-meta-row">
                          <span className="participant-card-stats">
                            <b>{p.score.toLocaleString('es-CO')} pts</b> · {p.wins}{' '}
                            {p.wins === 1 ? 'win' : 'wins'}
                          </span>
                        </div>

                        <div className="inline-handle-editor">
                          <input
                            aria-label={`Usuario real de TikTok de ${p.name}`}
                            value={p.user}
                            onChange={(e) =>
                              onUpdateParticipant(p.id, {
                                user: e.target.value.startsWith('@')
                                  ? e.target.value
                                  : `@${e.target.value}`,
                                tiktokLinked: false,
                              })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                onSyncParticipant(p.id, p.user)
                              }
                            }}
                          />
                          <button
                            type="button"
                            className={`tiktok-sync-btn ${p.tiktokLinked ? 'linked' : ''}`}
                            disabled={syncingParticipantId === p.id}
                            onClick={() => onSyncParticipant(p.id, p.user)}
                          >
                            {syncingParticipantId === p.id
                              ? '…'
                              : p.tiktokLinked
                                ? 'Sync'
                                : 'Vincular'}
                          </button>
                        </div>

                        <div className="participant-card-sub">
                          {p.gift && <span>Icono: <strong>{p.gift}</strong></span>}
                          {p.tiktokUrl && (
                            <a href={p.tiktokUrl} target="_blank" rel="noreferrer">
                              Ver perfil ↗
                            </a>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="participant-card-actions">
                      <button
                        type="button"
                        className={`participant-action-btn ${p.active ? 'is-pause' : 'is-restore'}`}
                        onClick={() => onToggle(p.id)}
                      >
                        {p.active ? 'Baja temporal' : 'Reingresar'}
                      </button>

                      {participants.length > 2 &&
                        (isConfirmingDelete ? (
                          <div className="participant-confirm-delete">
                            <button
                              type="button"
                              className="participant-action-btn is-delete-confirm"
                              onClick={() => {
                                setConfirmDeleteId(null)
                                onRemove(p.id)
                              }}
                            >
                              ¿Confirmar?
                            </button>
                            <button
                              type="button"
                              className="participant-cancel-delete"
                              onClick={() => setConfirmDeleteId(null)}
                              aria-label="Cancelar eliminación"
                            >
                              ×
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="participant-action-btn is-delete"
                            onClick={() => setConfirmDeleteId(p.id)}
                            title={`Eliminar a ${p.name}`}
                          >
                            <Icon name="trash" size={13} />
                            Eliminar
                          </button>
                        ))}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>

        <footer className="participants-modal-foot">
          <span>
            Mostrando <strong>{filtered.length}</strong> de <strong>{participants.length}</strong>{' '}
            participantes
          </span>
          <small>Pulsa Esc para cerrar</small>
        </footer>
      </div>
    </div>
  )
}

/**
 * Cajón para consultar, crear o editar regalos del catálogo de TikTok.
 */
export function GiftCatalogDrawer({
  catalog,
  remoteGifts,
  loadingRemote,
  onRefreshRemote,
  onClose,
  onSaveCatalog,
}: {
  catalog: GiftCatalogItem[]
  remoteGifts: TikTokRemoteGift[]
  loadingRemote: boolean
  onRefreshRemote: () => void
  onClose: () => void
  onSaveCatalog: (next: GiftCatalogItem[]) => void
}) {
  const [name, setName] = useState('')
  const [points, setPoints] = useState('500')
  const [category, setCategory] = useState<GiftCatalogItem['category']>('Medio')
  const [remoteQuery, setRemoteQuery] = useState('')

  const filteredRemote = useMemo(() => {
    const q = remoteQuery.trim().toLowerCase()
    if (!q) return remoteGifts.slice(0, 48)
    return remoteGifts.filter((g) => g.name.toLowerCase().includes(q)).slice(0, 48)
  }, [remoteGifts, remoteQuery])

  function addGift() {
    const cleanName = name.trim()
    const pts = Math.max(1, Number.parseInt(points || '100', 10) || 100)
    if (!cleanName) return
    const nextId = Math.max(0, ...catalog.map((g) => g.id)) + 1
    onSaveCatalog([...catalog, { id: nextId, name: cleanName, points: pts, category }])
    setName('')
    setPoints('500')
  }

  function addRemoteGift(remote: TikTokRemoteGift) {
    const baseCoins = Math.max(1, remote.diamonds || 1)
    const exists = catalog.some(
      (g) => g.tiktokGiftId === remote.id || g.name.toLowerCase() === remote.name.toLowerCase(),
    )
    if (exists) {
      // Actualizar icono y precio real en monedas si ya existía
      onSaveCatalog(
        catalog.map((g) => {
          if (g.tiktokGiftId !== remote.id && g.name.toLowerCase() !== remote.name.toLowerCase()) {
            return g
          }
          const exactCoins = baseCoins * getGiftBundleMultiplier(g.name)
          return {
            ...g,
            iconUrl: remote.iconUrl,
            tiktokGiftId: remote.id,
            diamonds: exactCoins,
            points: exactCoins,
            category: classifyGiftCategory(exactCoins),
          }
        }),
      )
      return
    }
    const nextId = Math.max(0, ...catalog.map((g) => g.id)) + 1
    onSaveCatalog([
      ...catalog,
      {
        id: nextId,
        name: remote.name,
        points: baseCoins,
        category: classifyGiftCategory(baseCoins),
        iconUrl: remote.iconUrl,
        tiktokGiftId: remote.id,
        diamonds: baseCoins,
      },
    ])
  }

  function updatePoints(id: number, nextPts: number) {
    const safePts = Math.max(1, nextPts || 1)
    onSaveCatalog(
      catalog.map((g) =>
        g.id === id
          ? {
              ...g,
              points: safePts,
              diamonds: safePts,
              category: classifyGiftCategory(safePts),
            }
          : g,
      ),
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
            <span>ICONOS OFICIALES DE TIKTOK</span>
            <h2>Regalos ({catalog.length})</h2>
            <p>Haz clic en cualquier icono oficial extraído de TikTok para agregarlo o vincularlo.</p>
          </div>
          <button type="button" onClick={onClose}>
            Cerrar
          </button>
        </div>

        <div className="remote-gifts-section">
          <div className="remote-gifts-head">
            <span className="remote-gifts-title">
              <TikTokLogo size={15} />
              <strong>Iconos reales de TikTok ({remoteGifts.length})</strong>
            </span>
            <button
              type="button"
              className="tiktok-sync-btn"
              onClick={onRefreshRemote}
              disabled={loadingRemote}
            >
              {loadingRemote ? 'Extrayendo…' : 'Actualizar iconos'}
            </button>
          </div>

          <div className="search full" style={{ marginBottom: 8 }}>
            <Icon name="search" size={14} />
            <input
              value={remoteQuery}
              onChange={(e) => setRemoteQuery(e.target.value)}
              placeholder="Buscar icono (rose, galaxy, lion, crown...)"
            />
          </div>

          {filteredRemote.length === 0 ? (
            <p className="remote-gifts-empty">
              {loadingRemote
                ? 'Extrayendo iconos oficiales desde TikTok…'
                : 'Pulsa "Actualizar iconos" para extraer los regalos oficiales de TikTok.'}
            </p>
          ) : (
            <div className="remote-gifts-grid">
              {filteredRemote.map((rg) => {
                const alreadyIn = catalog.some(
                  (c) => c.tiktokGiftId === rg.id || c.iconUrl === rg.iconUrl,
                )
                return (
                  <button
                    type="button"
                    key={rg.id}
                    className={`remote-gift-tile ${alreadyIn ? 'added' : ''}`}
                    onClick={() => addRemoteGift(rg)}
                    title={`${rg.name} · ${rg.diamonds} monedas TikTok${alreadyIn ? ' (ya agregado)' : ' · clic para añadir'}`}
                  >
                    <GiftBadgeIcon name={rg.name} iconUrl={rg.iconUrl} size={34} />
                    <small>{rg.diamonds > 0 ? `${rg.diamonds}` : '★'}</small>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="inline-add-stack">
          <div className="inline-add">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Regalo manual (ej. Ballena)"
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
            <div className="catalog-row catalog-row-with-icon" key={item.id}>
              <GiftBadgeIcon name={item.name} iconUrl={item.iconUrl} size={32} />
              <div>
                <strong>{item.name}</strong>
                <span>
                  {item.category}
                  {typeof item.diamonds === 'number' && item.diamonds > 0
                    ? ` · ${item.diamonds.toLocaleString('es-CO')} ${item.diamonds === 1 ? 'moneda' : 'monedas'} TikTok`
                    : ''}
                </span>
              </div>
              <input
                type="number"
                min={1}
                value={item.points}
                onChange={(e) => updatePoints(item.id, Number(e.target.value))}
                aria-label={`Precio en monedas de ${item.name}`}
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
              <option value={0}>Automático (icono activador / si no, sin asignar)</option>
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

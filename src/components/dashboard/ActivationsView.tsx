'use client'

import { useEffect, useMemo, useState } from 'react'
import { ActivationsLiveOverlay } from '@/components/obs/ActivationsLiveOverlay'
import { computeTopMvp } from '@/lib/wowmedia-defaults'
import type { EventName, Participant, TimerStatus, WowmediaLiveState } from '@/types/wowmedia'
import {
  Avatar,
  Button,
  EditableTimer,
  GiftBadgeIcon,
  Icon,
  ObsUrl,
  TikTokLogo,
  resolveGiftIconUrl,
} from './ui'

/**
 * Vista operativa en vivo para la dinámica Activaciones:
 * - Filtrado real de regalos y MVP por sala.
 * - Popover modal de iconos reales de TikTok (sin recorte).
 * - Indicadores coherentes de Niebla, Congelados y Vista Previa.
 * - Controles rápidos (-100 / +100 / +500 / Ajuste), auto-asignación y reinicio de ronda.
 */
export function ActivationsView({
  state,
  isActive,
  flashParticipantId,
  simulation,
  onStartSimulation,
  onStopSimulation,
  onSimulateBurst,
  onSimulateTapTap,
  onAdjust,
  onQuickAdjust,
  onAssignParticipantGift,
  onAutoAssignRoomGifts,
  onResetRound,
  onSyncParticipant,
  onSyncAllParticipants,
  syncingParticipantId,
  syncingAllParticipants,
  onEditParticipants,
  onOpenCatalog,
  onOpenRegisterGift,
  onActivate,
  onAssignGift,
  onUpdateTimerSeconds,
  onUpdateDefaultDuration,
  onTimerControl,
  onToggleFog,
  onToggleFreeze,
  onActivateMultiplier,
}: {
  state: WowmediaLiveState
  isActive: boolean
  flashParticipantId: number | null
  simulation: {
    active: boolean
    speed: 'normal' | 'fast'
    mode: 'direct' | 'mixed'
    sentCount: number
  }
  onStartSimulation: (
    speed: 'normal' | 'fast',
    mode: 'direct' | 'mixed',
    autoStartTimer?: boolean,
  ) => void
  onStopSimulation: () => void
  onSimulateBurst: (count: number, mode: 'direct' | 'mixed') => void
  onSimulateTapTap: () => void
  onAdjust: (p: Participant) => void
  onQuickAdjust: (participantId: number, delta: number) => void
  onAssignParticipantGift: (participantId: number, giftName: string, iconUrl?: string) => void
  onAutoAssignRoomGifts: () => void
  onResetRound: () => void
  onSyncParticipant: (participantId: number) => void
  onSyncAllParticipants: () => void
  syncingParticipantId: number | null
  syncingAllParticipants: boolean
  onEditParticipants: () => void
  onOpenCatalog: () => void
  onOpenRegisterGift: () => void
  onActivate: () => void
  onAssignGift: (eventId: number, participantId: number) => void
  onUpdateTimerSeconds: (event: EventName, nextRemaining: number, alsoDefault?: boolean) => void
  onUpdateDefaultDuration: (event: EventName, nextDuration: number) => void
  onTimerControl: (event: EventName, action: TimerStatus) => void
  onToggleFog: (event: EventName) => void
  onToggleFreeze: (event: EventName) => void
  onActivateMultiplier: (event: EventName) => void
}) {
  const [filter, setFilter] = useState<'Todos' | 'Vinculado' | 'Sin vincular' | 'Grandes (1k+)'>('Todos')
  const [query, setQuery] = useState('')
  const [participantSearch, setParticipantSearch] = useState('')
  const [pickingGiftFor, setPickingGiftFor] = useState<Participant | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [showOverlayPreview, setShowOverlayPreview] = useState(false)
  const [showSimModal, setShowSimModal] = useState(false)
  const [simSpeed, setSimSpeed] = useState<'normal' | 'fast'>(simulation.speed)
  const [simMode, setSimMode] = useState<'direct' | 'mixed'>(simulation.mode)
  const [simAutoStartTimer, setSimAutoStartTimer] = useState(true)
  const [simulateTikTokView, setSimulateTikTokView] = useState(false)

  // Cerrar modales flotantes con la tecla Escape
  useEffect(() => {
    if (!pickingGiftFor && !showOverlayPreview && !showSimModal) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPickingGiftFor(null)
        setShowOverlayPreview(false)
        setShowSimModal(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pickingGiftFor, showOverlayPreview, showSimModal])

  const active = useMemo(
    () => state.participants.filter((p) => p.active).sort((a, b) => b.score - a.score),
    [state.participants],
  )

  const filteredParticipants = useMemo(() => {
    const q = participantSearch.trim().toLowerCase()
    if (!q) return active
    return active.filter(
      (p) => p.name.toLowerCase().includes(q) || p.user.toLowerCase().includes(q),
    )
  }, [active, participantSearch])

  // Filtrar los regalos exclusivamente por la sala actual
  const roomEvents = useMemo(
    () =>
      state.giftEvents.filter(
        (e) => !e.room || e.room.toLowerCase() === state.room.toLowerCase(),
      ),
    [state.giftEvents, state.room],
  )

  const unassignedCount = useMemo(
    () => roomEvents.filter((e) => e.participantId === 0).length,
    [roomEvents],
  )

  const visibleEvents = useMemo(() => {
    const q = query.trim().toLowerCase()
    return roomEvents.filter((e) => {
      const matchesFilter =
        filter === 'Todos' ||
        (filter === 'Vinculado' && e.participantId > 0) ||
        (filter === 'Sin vincular' && e.participantId === 0) ||
        (filter === 'Grandes (1k+)' && e.points >= 1000)
      const matchesQuery =
        !q ||
        e.donor.toLowerCase().includes(q) ||
        e.gift.toLowerCase().includes(q)
      return matchesFilter && matchesQuery
    })
  }, [roomEvents, filter, query])

  const timer = state.timers.Activaciones
  const mech = state.mechanics.Activaciones
  const mvp = useMemo(() => computeTopMvp(roomEvents), [roomEvents])
  const multPct = Math.min(
    100,
    Math.round((mech.multiplierGiftProgress / Math.max(1, mech.multiplierTargetGifts)) * 100),
  )
  const timePct = Math.min(
    100,
    Math.max(0, Math.round((timer.remainingSeconds / Math.max(1, timer.durationSeconds)) * 100)),
  )

  const quickAddSmall = mech.multiplierActive ? 100 * mech.multiplierFactor : 100
  const quickAddBig = mech.multiplierActive ? 500 * mech.multiplierFactor : 500

  return (
    <>
      <div className="page-heading compact">
        <div>
          <p className="eyebrow">Operación en vivo · Activaciones · {state.room}</p>
          <h1>Activaciones · Ronda {timer.round}</h1>
          <p>Regalos, iconos de TikTok, podio y puntajes filtrados por sala en tiempo real.</p>
        </div>
        <div className="heading-actions">
          {simulation.active ? (
            <Button tone="danger" icon="pause" onClick={onStopSimulation}>
              Simulando ({simulation.sentCount}) · Detener
            </Button>
          ) : (
            <Button icon="play" onClick={() => setShowSimModal(true)}>
              Probar envíos
            </Button>
          )}
          <Button icon="monitor" onClick={() => setShowOverlayPreview(true)}>
            Vista previa TikTok
          </Button>
          <Button icon="users" onClick={onEditParticipants}>
            Participantes ({active.length}/{state.participants.length})
          </Button>
          <Button icon="gift" onClick={onOpenCatalog}>
            Iconos TikTok ({state.giftCatalog.length})
          </Button>
          <Button
            icon="rotate"
            disabled={!isActive}
            onClick={() => setConfirmReset(true)}
          >
            Nueva ronda
          </Button>
          {isActive ? (
            <span className="live-pill">EN CURSO</span>
          ) : (
            <Button tone="primary" onClick={onActivate}>
              Activar Activaciones
            </Button>
          )}
        </div>
      </div>

      <ObsUrl event="Activaciones" />

      <section className="panel activations-timer-bar">
        <div className="activations-timer-col">
          <EditableTimer
            label="TIEMPO DE ACTIVACIONES"
            timer={timer}
            variant="horizontal"
            onUpdateSeconds={(sec, alsoDef) => onUpdateTimerSeconds('Activaciones', sec, alsoDef)}
            onSaveDefaultDuration={(dur) => onUpdateDefaultDuration('Activaciones', dur)}
          />
          <div className="activations-progress-pair">
            <div className="mini-progress-track" title={`Tiempo restante: ${timePct}%`}>
              <span style={{ width: `${timePct}%` }} className={`time-fill status-${timer.status}`} />
            </div>
            <div className="mini-progress-track" title={`Multiplicador: ${mech.multiplierGiftProgress}/${mech.multiplierTargetGifts} regalos (${multPct}%)`}>
              <span style={{ width: `${Math.max(2, multPct)}%` }} className="mult-fill" />
            </div>
          </div>
        </div>

        <div className="activations-timer-controls">
          <Button disabled={!isActive} onClick={() => onTimerControl('Activaciones', 'idle')}>
            Listo
          </Button>
          <Button
            tone="primary"
            icon="play"
            disabled={!isActive || timer.status === 'running'}
            onClick={() => onTimerControl('Activaciones', 'running')}
          >
            Iniciar
          </Button>
          <Button
            icon="pause"
            disabled={!isActive || timer.status !== 'running'}
            onClick={() => onTimerControl('Activaciones', 'paused')}
          >
            Pausar
          </Button>
          <Button tone="danger" disabled={!isActive} onClick={() => onTimerControl('Activaciones', 'finished')}>
            Terminar
          </Button>
          <span className="divider" />
          <button
            type="button"
            className={`mini-mech-btn mech-fog ${mech.fog ? 'enabled' : ''}`}
            disabled={!isActive}
            onClick={() => onToggleFog('Activaciones')}
          >
            <Icon name="fog" size={14} /> Niebla
          </button>
          <button
            type="button"
            className={`mini-mech-btn mech-freeze ${mech.frozen ? 'enabled' : ''}`}
            disabled={!isActive}
            onClick={() => onToggleFreeze('Activaciones')}
          >
            <Icon name="snow" size={14} /> Congelados
          </button>
          <Button
            tone={mech.multiplierActive ? 'primary' : 'default'}
            icon="zap"
            disabled={!isActive}
            onClick={() => onActivateMultiplier('Activaciones')}
          >
            {mech.multiplierActive
              ? `x${mech.multiplierFactor} (${mech.multiplierSecondsLeft}s)`
              : `Activar x${mech.multiplierFactor} (${multPct}%)`}
          </Button>
        </div>
      </section>

      {(mech.fog || mech.frozen || mech.multiplierActive || !isActive) && (
        <div className="activations-effect-strip">
          {!isActive && (
            <span className="effect-chip preview">
              Vista previa — activa Activaciones para modificar puntajes o controlar el tiempo
            </span>
          )}
          {mech.multiplierActive && (
            <span className="effect-chip mult">
              <Icon name="zap" size={13} /> Multiplicador x{mech.multiplierFactor} activo ({mech.multiplierSecondsLeft}s)
            </span>
          )}
          {mech.fog && (
            <span className="effect-chip fog">
              <Icon name="fog" size={13} /> Niebla activa: los puntajes están ocultos en OBS
            </span>
          )}
          {mech.frozen && (
            <span className="effect-chip freeze">
              <Icon name="snow" size={13} /> Marcador congelado en OBS (ves ambos valores aquí)
            </span>
          )}
        </div>
      )}

      <div className="live-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Participantes activos</h2>
              <p>
                {active.length} activos · {state.participants.length} en padrón de {state.room}
              </p>
            </div>
            <div className="panel-head-tools">
              <div className="search compact">
                <Icon name="search" size={14} />
                <input
                  value={participantSearch}
                  onChange={(e) => setParticipantSearch(e.target.value)}
                  placeholder="Filtrar participante"
                />
              </div>
              <Button
                icon="link"
                disabled={syncingAllParticipants}
                onClick={onSyncAllParticipants}
              >
                {syncingAllParticipants ? 'Vinculando…' : 'Vincular TikTok'}
              </Button>
              <Button tone="primary" onClick={onEditParticipants}>
                Gestionar 50+
              </Button>
            </div>
          </div>

          <div className="talent-list scrollable">
            {filteredParticipants.length === 0 ? (
              <div className="empty-state">
                <Icon name="search" size={20} />
                <strong>Sin coincidencias</strong>
                <span>Prueba con otro nombre o @usuario.</span>
              </div>
            ) : (
              filteredParticipants.map((p, i) => {
                const isFrozen = mech.frozen && p.id in mech.frozenScores
                return (
                  <div
                    className={`talent-row ${flashParticipantId === p.id ? 'flash-score' : ''}`}
                    key={p.id}
                  >
                    <span className={`rank ${i < 3 ? `rank-${i + 1}` : ''}`}>{i + 1}</span>
                    <Avatar person={p} size={38} />
                    <div className="talent-name">
                      <strong>
                        {p.name}
                        {p.isLive && <em className="participant-live-pill">LIVE</em>}
                        {p.verified && <em className="verified-badge" title="Cuenta verificada">✓</em>}
                      </strong>
                      <span className="participant-handle-meta">
                        <a
                          className={`tiktok-account-link ${p.tiktokLinked ? 'is-linked' : ''}`}
                          href={
                            p.tiktokUrl ||
                            `https://www.tiktok.com/${p.user.startsWith('@') ? p.user : `@${p.user}`}`
                          }
                          target="_blank"
                          rel="noreferrer"
                          title={`Abrir cuenta de ${p.name} en TikTok`}
                        >
                          {p.user}
                        </a>
                        {p.tiktokLinked ? (
                          <em className="linked-tag">Vinculada</em>
                        ) : (
                          <button
                            type="button"
                            className="mini-link-btn"
                            disabled={syncingParticipantId === p.id}
                            onClick={() => onSyncParticipant(p.id)}
                            title={`Vincular cuenta real de TikTok para ${p.name}`}
                          >
                            {syncingParticipantId === p.id ? 'Buscando…' : 'Vincular'}
                          </button>
                        )}
                      </span>
                    </div>

                    <div className="gift-icon-cell">
                      <button
                        type="button"
                        className={`gift-icon-trigger ${pickingGiftFor?.id === p.id ? 'active' : ''}`}
                        onClick={() => setPickingGiftFor(p)}
                        title={`${p.gift} — clic para vincular otro icono de TikTok`}
                      >
                        <GiftBadgeIcon
                          name={p.gift}
                          iconUrl={resolveGiftIconUrl(p.gift, state.giftCatalog, p.giftIconUrl)}
                          size={28}
                        />
                      </button>
                    </div>

                    <div className="score">
                      <strong>{p.score.toLocaleString('es-CO')}</strong>
                      <span>
                        {isFrozen
                          ? `OBS: ${mech.frozenScores[p.id].toLocaleString('es-CO')}`
                          : mech.fog
                            ? 'Oculto OBS'
                            : 'puntos'}
                      </span>
                    </div>

                    <div className="row-quick-actions">
                      <button
                        type="button"
                        className="quick-pts-btn minus"
                        disabled={!isActive}
                        onClick={() => onQuickAdjust(p.id, -100)}
                        title="Restar 100 pts"
                      >
                        −100
                      </button>
                      <button
                        type="button"
                        className="quick-pts-btn"
                        disabled={!isActive}
                        onClick={() => onQuickAdjust(p.id, 100)}
                        title={`Sumar ${quickAddSmall} pts a ${p.name}`}
                      >
                        +{quickAddSmall}
                      </button>
                      <button
                        type="button"
                        className="quick-pts-btn big"
                        disabled={!isActive}
                        onClick={() => onQuickAdjust(p.id, 500)}
                        title={`Sumar ${quickAddBig} pts a ${p.name}`}
                      >
                        +{quickAddBig}
                      </button>
                      <button
                        type="button"
                        className="adjust"
                        disabled={!isActive}
                        onClick={() => onAdjust(p)}
                      >
                        Ajustar
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </section>

        <section className="panel gift-log">
          <div className="panel-head events-head">
            <div>
              <h2>
                Registro de regalos · {state.room}{' '}
                {unassignedCount > 0 && (
                  <span className="unassigned-badge">{unassignedCount} sin asignar</span>
                )}
              </h2>
              <p>Filtrado automáticamente por la sala activa; asigna con un clic</p>
            </div>
            <div className="panel-head-tools">
              <div className="search compact">
                <Icon name="search" size={16} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar donador"
                />
              </div>
              <Button icon="plus" onClick={onOpenRegisterGift} disabled={!isActive}>
                Registrar
              </Button>
            </div>
          </div>

          <div className="quick-filters">
            {(['Todos', 'Vinculado', 'Sin vincular', 'Grandes (1k+)'] as const).map((x) => (
              <button
                type="button"
                className={filter === x ? 'active' : ''}
                onClick={() => setFilter(x)}
                key={x}
              >
                {x}
                {x === 'Sin vincular' ? ` (${unassignedCount})` : ''}
              </button>
            ))}
          </div>

          {unassignedCount > 0 && (
            <div className="unassigned">
              <span className="unassigned-icon">
                <Icon name="warning" size={16} />
              </span>
              <div>
                <strong>
                  {unassignedCount}{' '}
                  {unassignedCount === 1 ? 'regalo sin asignar' : 'regalos sin asignar'} en {state.room}
                </strong>
                <span>Auto-asigna por @usuario o elige manualmente el participante.</span>
              </div>
              <div className="unassigned-actions">
                <button type="button" onClick={onAutoAssignRoomGifts} disabled={!isActive}>
                  Auto-asignar
                </button>
                {filter !== 'Sin vincular' && (
                  <button type="button" onClick={() => setFilter('Sin vincular')}>
                    Ver pendientes
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Donador</th>
                  <th>Icono</th>
                  <th>Puntos</th>
                  <th>Hora</th>
                  <th>Participante</th>
                </tr>
              </thead>
              <tbody>
                {visibleEvents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="empty-table-cell">
                      No hay regalos registrados en {state.room} con este filtro.
                    </td>
                  </tr>
                ) : (
                  visibleEvents.map((e) => (
                    <tr key={e.id} className={e.participantId === 0 ? 'row-unassigned' : ''}>
                      <td>
                        <a
                          className="tiktok-account-link donor-link"
                          href={`https://www.tiktok.com/${e.donor.startsWith('@') ? e.donor : `@${e.donor}`}`}
                          target="_blank"
                          rel="noreferrer"
                          title={`Ver perfil de ${e.donor} en TikTok`}
                        >
                          <TikTokLogo size={11} />
                          <strong>{e.donor}</strong>
                        </a>
                      </td>
                      <td>
                        <span className="destination gift-table-icon" title={e.gift}>
                          <GiftBadgeIcon
                            name={e.gift}
                            iconUrl={resolveGiftIconUrl(e.gift, state.giftCatalog)}
                            size={24}
                          />
                        </span>
                      </td>
                      <td className="points">+{e.points.toLocaleString('es-CO')}</td>
                      <td className="time">{e.time}</td>
                      <td>
                        <select
                          className={`participant-select ${e.participantId === 0 ? 'is-unassigned' : ''}`}
                          value={e.participantId}
                          onChange={(x) => onAssignGift(e.id, Number(x.target.value))}
                          disabled={!isActive}
                        >
                          <option value={0}>Sin asignar</option>
                          {active.map((p) => (
                            <option value={p.id} key={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Selector flotante de iconos TikTok — nunca se recorta en scroll y se cierra al clic fuera o Escape */}
      {pickingGiftFor && (
        <div className="modal-backdrop" onMouseDown={() => setPickingGiftFor(null)}>
          <div
            className="gift-picker-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Elegir icono de TikTok para ${pickingGiftFor.name}`}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="gift-picker-modal-head">
              <div>
                <span>ICONOS OFICIALES DE TIKTOK</span>
                <h3>Vincular icono a {pickingGiftFor.name}</h3>
              </div>
              <button type="button" className="icon-btn" onClick={() => setPickingGiftFor(null)}>
                <Icon name="x" size={16} />
              </button>
            </div>
            <div className="gift-picker-modal-grid">
              {state.giftCatalog.map((g) => {
                const isSelected = pickingGiftFor.gift === g.name
                return (
                  <button
                    type="button"
                    key={g.id}
                    className={`gift-picker-tile ${isSelected ? 'selected' : ''}`}
                    onClick={() => {
                      onAssignParticipantGift(pickingGiftFor.id, g.name, g.iconUrl)
                      setPickingGiftFor(null)
                    }}
                    title={`${g.name} · ${g.points.toLocaleString('es-CO')} pts`}
                  >
                    <GiftBadgeIcon name={g.name} iconUrl={g.iconUrl} size={38} />
                    <span>{g.name}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal bajo demanda para previsualizar el overlay vertical transparente de TikTok */}
      {showOverlayPreview && (
        <div className="modal-backdrop" onMouseDown={() => setShowOverlayPreview(false)}>
          <div
            className="overlay-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Vista previa del overlay vertical para TikTok"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="gift-picker-modal-head">
              <div>
                <span>OVERLAY TRANSPARENTE · {state.room}</span>
                <h3>Vista previa vertical para TikTok Live</h3>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowOverlayPreview(false)}
                aria-label="Cerrar vista previa"
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            <div className="overlay-preview-toolbar">
              <small className="widget-mvp-note">
                MVP sala: {mvp.donor} · {mvp.points.toLocaleString('es-CO')} pts
              </small>
              <div className="overlay-preview-actions">
                <button
                  type="button"
                  className={`mini-mech-btn mech-fog ${mech.fog ? 'enabled' : ''}`}
                  disabled={!isActive}
                  onClick={() => onToggleFog('Activaciones')}
                >
                  <Icon name="fog" size={13} /> Niebla
                </button>
                <button
                  type="button"
                  className={`mini-mech-btn mech-freeze ${mech.frozen ? 'enabled' : ''}`}
                  disabled={!isActive}
                  onClick={() => onToggleFreeze('Activaciones')}
                >
                  <Icon name="snow" size={13} /> Congelados
                </button>
                <Button
                  tone={mech.multiplierActive ? 'primary' : 'default'}
                  icon="zap"
                  disabled={!isActive}
                  onClick={() => onActivateMultiplier('Activaciones')}
                >
                  {mech.multiplierActive
                    ? `x${mech.multiplierFactor} (${mech.multiplierSecondsLeft}s)`
                    : `x${mech.multiplierFactor}`}
                </Button>
                <button
                  type="button"
                  className={`btn btn-default ${simulateTikTokView ? 'is-tiktok' : ''}`}
                  onClick={() => setSimulateTikTokView((v) => !v)}
                >
                  <Icon name="monitor" size={14} />
                  {simulateTikTokView ? 'Modo operador' : 'Vista exacta TikTok'}
                </button>
                <Button
                  icon="gift"
                  onClick={() => onSimulateBurst(5, 'direct')}
                >
                  +5 envíos
                </Button>
                {simulation.active ? (
                  <Button tone="danger" icon="pause" onClick={onStopSimulation}>
                    Detener ({simulation.sentCount})
                  </Button>
                ) : (
                  <Button
                    tone="primary"
                    icon="play"
                    onClick={() => onStartSimulation(simSpeed, 'direct', true)}
                  >
                    Simular vivo
                  </Button>
                )}
              </div>
            </div>

            <div className="activation-vertical-preview-stage modal-stage">
              <ActivationsLiveOverlay
                state={state}
                operatorMode={!simulateTikTokView}
                onSelectParticipant={
                  isActive && !simulateTikTokView
                    ? (p) => {
                        setShowOverlayPreview(false)
                        onAdjust(p)
                      }
                    : undefined
                }
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal de pruebas en tiempo real para simular que empiezan a mandar regalos en Activaciones */}
      {showSimModal && (
        <div className="modal-backdrop" onMouseDown={() => setShowSimModal(false)}>
          <div
            className="sim-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Simulador de envíos en tiempo real en Activaciones"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="gift-picker-modal-head">
              <div>
                <span>LABORATORIO EN VIVO · {state.room}</span>
                <h3>Pruebas en tiempo real · Activaciones</h3>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowSimModal(false)}
                aria-label="Cerrar simulador"
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            <p className="sim-modal-desc">
              Simula que estás transmitiendo en <strong>Activaciones</strong> y la audiencia empieza
              a enviar regalos y Tap-Tap. Todos los cambios impactan la tabla, el historial y tu URL
              de TikTok (<code>/obs/activaciones-a84f</code>) en tiempo real.
            </p>

            <div className="sim-options-grid">
              <label>
                <span>Destino de los regalos simulados</span>
                <select
                  value={simMode}
                  onChange={(e) => setSimMode(e.target.value as 'direct' | 'mixed')}
                >
                  <option value="direct">100% directo a participantes activos</option>
                  <option value="mixed">Mixto (80% asignado · 20% sin vincular)</option>
                </select>
              </label>

              <label>
                <span>Frecuencia del flujo continuo</span>
                <select
                  value={simSpeed}
                  onChange={(e) => setSimSpeed(e.target.value as 'normal' | 'fast')}
                >
                  <option value="normal">Normal (1 regalo cada 1.6s)</option>
                  <option value="fast">Intenso (1 regalo cada 0.65s)</option>
                </select>
              </label>
            </div>

            <label className="timer-default-check sim-check-row">
              <input
                type="checkbox"
                checked={simAutoStartTimer}
                onChange={(e) => setSimAutoStartTimer(e.target.checked)}
              />
              <span>Activar Activaciones y poner el reloj en marcha automáticamente</span>
            </label>

            <div className="sim-burst-row">
              <Button icon="gift" onClick={() => onSimulateBurst(5, simMode)}>
                Ráfaga x5 regalos
              </Button>
              <Button icon="zap" onClick={() => onSimulateBurst(10, simMode)}>
                Ráfaga x10 regalos
              </Button>
              <Button icon="sparkles" onClick={onSimulateTapTap}>
                Simular Tap-Tap
              </Button>
            </div>

            <div className="sim-footer-actions">
              <Button
                icon="monitor"
                onClick={() => {
                  setShowSimModal(false)
                  setShowOverlayPreview(true)
                }}
              >
                Abrir vista previa TikTok
              </Button>

              {simulation.active ? (
                <Button tone="danger" icon="pause" onClick={onStopSimulation}>
                  Detener ({simulation.sentCount} envíos)
                </Button>
              ) : (
                <Button
                  tone="primary"
                  icon="play"
                  onClick={() => {
                    onStartSimulation(simSpeed, simMode, simAutoStartTimer)
                    setShowSimModal(false)
                  }}
                >
                  Iniciar envíos en tiempo real
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de confirmación para iniciar nueva ronda de Activaciones */}
      {confirmReset && (
        <div className="modal-backdrop" onMouseDown={() => setConfirmReset(false)}>
          <section className="confirm-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
            <span className="confirm-icon">
              <Icon name="rotate" />
            </span>
            <h2>¿Iniciar nueva ronda en {state.room}?</h2>
            <p>
              Los puntajes de la ronda actual se guardarán como resumen en <strong>Reportes</strong> y volverán a{' '}
              <strong>0</strong>. Tus participantes, iconos y cuentas vinculadas de TikTok se conservarán intactos.
            </p>
            <div>
              <Button onClick={() => setConfirmReset(false)}>Cancelar</Button>
              <Button
                tone="primary"
                onClick={() => {
                  onResetRound()
                  setConfirmReset(false)
                }}
              >
                Guardar y reiniciar
              </Button>
            </div>
          </section>
        </div>
      )}
    </>
  )
}

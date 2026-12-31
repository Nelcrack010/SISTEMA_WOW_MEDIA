'use client'

import { useEffect, useMemo, useState } from 'react'
import { ActivationsLiveOverlay } from '@/components/obs/ActivationsLiveOverlay'
import { LivePreviewStage } from '@/components/obs/LivePreviewStage'
import { computeTopMvp, filterRoomGiftEvents } from '@/lib/wowmedia-defaults'
import type {
  EventName,
  Participant,
  SessionReportRecord,
  TikTokRemoteGift,
  WowmediaLiveState,
} from '@/types/wowmedia'
import {
  HistoryModal,
  type RestoreManyRow,
  type RestoreParticipantPayload,
} from './HistoryModal'
import { TikTokGiftBrowserModal } from './TikTokGiftBrowserModal'
import {
  Avatar,
  Button,
  GiftBadgeIcon,
  Icon,
  ObsUrl,
  TikTokLogo,
  resolveGiftIconUrl,
} from './ui'

/**
 * Vista operativa en vivo para la dinámica Activaciones (sin rondas):
 * - Resumen rápido (activos, puntos totales, líder y regalos sin asignar).
 * - Barra unificada de efectos en vivo (Niebla, Congelados, Multiplicador e Iconos TikTok).
 * - Lista organizada de participantes con encabezados claros y acciones rápidas.
 * - Panel derecho dividido en pestañas: Regalos y Activaciones/Donadores fijos.
 */
export function ActivationsView({
  state,
  isActive,
  flashParticipantId,
  onAdjust,
  onQuickAdjust,
  onAssignParticipantGift,
  onAutoAssignRoomGifts,
  onSetAutoAssignTarget,
  onLinkAllFromDonor,
  onRemoveDonorRule,
  onClearDonorIconActivation,
  onResetRound,
  onSyncParticipant,
  onSyncAllParticipants,
  syncingParticipantId,
  syncingAllParticipants,
  remoteGifts = [],
  loadingRemoteGifts = false,
  onRefreshRemoteGifts,
  onEditParticipants,
  onOpenCatalog,
  onOpenRegisterGift,
  onSaveSnapshot,
  onRestoreSnapshot,
  onRestoreParticipantScore,
  onRestoreManyScores,
  onActivate,
  onAssignGift,
  onToggleFog,
  onToggleFreeze,
  onActivateMultiplier,
  onToggleGoalEliminated,
  onRestoreAllGoalEliminated,
}: {
  state: WowmediaLiveState
  isActive: boolean
  flashParticipantId: number | null
  onAdjust: (p: Participant) => void
  onQuickAdjust: (participantId: number, delta: number) => void
  onAssignParticipantGift: (
    participantId: number,
    giftName: string,
    iconUrl?: string,
    meta?: { tiktokGiftId?: number; diamonds?: number },
  ) => void
  onAutoAssignRoomGifts: () => void
  onSetAutoAssignTarget: (participantId: number | null) => void
  onLinkAllFromDonor: (donorHandle: string, participantId: number) => void
  onRemoveDonorRule: (donorKey: string) => void
  onClearDonorIconActivation: (donorKey?: string) => void
  onResetRound: () => void
  onSyncParticipant: (participantId: number) => void
  onSyncAllParticipants: () => void
  syncingParticipantId: number | null
  syncingAllParticipants: boolean
  remoteGifts?: TikTokRemoteGift[]
  loadingRemoteGifts?: boolean
  onRefreshRemoteGifts?: () => void
  onEditParticipants: () => void
  onOpenCatalog: () => void
  onOpenRegisterGift: () => void
  onSaveSnapshot: (mode: EventName) => void
  onRestoreSnapshot: (session: SessionReportRecord) => void
  onRestoreParticipantScore: (payload: RestoreParticipantPayload) => void
  onRestoreManyScores: (room: string, rows: RestoreManyRow[], sourceLabel: string) => void
  onActivate: () => void
  onAssignGift: (eventId: number, participantId: number) => void
  onToggleFog: (event: EventName) => void
  onToggleFreeze: (event: EventName) => void
  onActivateMultiplier: (event: EventName) => void
  onToggleGoalEliminated: (participantId: number) => void
  onRestoreAllGoalEliminated: () => void
}) {
  const [filter, setFilter] = useState<'Todos' | 'Vinculado' | 'Sin vincular' | 'Grandes (1k+)'>('Todos')
  const [rightTab, setRightTab] = useState<'regalos' | 'vinculos'>('regalos')
  const [query, setQuery] = useState('')
  const [participantSearch, setParticipantSearch] = useState('')
  const [pickingGiftFor, setPickingGiftFor] = useState<Participant | null>(null)
  const [showAllIconsBrowser, setShowAllIconsBrowser] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [showHistoryModal, setShowHistoryModal] = useState(false)
  const [showOverlayPreview, setShowOverlayPreview] = useState(false)
  const [simulateTikTokView, setSimulateTikTokView] = useState(false)

  // Cerrar modales flotantes con la tecla Escape
  useEffect(() => {
    if (!pickingGiftFor && !showHistoryModal && !showOverlayPreview && !confirmReset) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPickingGiftFor(null)
        setShowHistoryModal(false)
        setShowOverlayPreview(false)
        setConfirmReset(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pickingGiftFor, showHistoryModal, showOverlayPreview, confirmReset])

  const active = useMemo(
    () => state.participants.filter((p) => p.active).sort((a, b) => b.score - a.score),
    [state.participants],
  )
  // En la tabla de Activaciones se ocultan quienes no alcanzaron su meta, sin darlas de baja
  const visibleActive = useMemo(
    () => active.filter((p) => !p.eliminatedFromGoals),
    [active],
  )
  const eliminatedInGoals = useMemo(
    () => active.filter((p) => Boolean(p.eliminatedFromGoals)),
    [active],
  )
  const eliminatedTotalPoints = useMemo(
    () => eliminatedInGoals.reduce((sum, p) => sum + p.score, 0),
    [eliminatedInGoals],
  )
  const totalRoomPoints = useMemo(
    () => active.reduce((sum, p) => sum + p.score, 0),
    [active],
  )
  const currentLeader = visibleActive[0] ?? active[0] ?? null

  const filteredParticipants = useMemo(() => {
    const q = participantSearch.trim().toLowerCase()
    if (!q) return visibleActive
    return visibleActive.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.user.toLowerCase().includes(q) ||
        (p.gift ?? '').toLowerCase().includes(q),
    )
  }, [visibleActive, participantSearch])

  // Filtrar los regalos exclusivamente por la sala actual
  const roomEvents = useMemo(
    () => filterRoomGiftEvents(state.giftEvents, state.room),
    [state.giftEvents, state.room],
  )
  const topMvp = useMemo(() => computeTopMvp(roomEvents), [roomEvents])

  const unassignedCount = useMemo(
    () => roomEvents.filter((e) => e.participantId === 0).length,
    [roomEvents],
  )

  const pendingByDonor = useMemo(() => {
    const counts = new Map<string, number>()
    for (const ev of roomEvents) {
      if (ev.participantId !== 0) continue
      const k = ev.donor.trim().toLowerCase()
      const keyAt = k.startsWith('@') ? k : `@${k}`
      counts.set(keyAt, (counts.get(keyAt) ?? 0) + 1)
    }
    return counts
  }, [roomEvents])

  const iconActivationsList = useMemo(() => {
    const map = state.donorIconActivations ?? {}
    return Object.entries(map)
      .map(([donorKey, pId]) => {
        const person = active.find((p) => p.id === pId)
        if (!person) return null
        const sampleEv = roomEvents.find((ev) => {
          const k = ev.donor.trim().toLowerCase().replace(/^@+/, '')
          return `@${k}` === donorKey
        })
        return {
          donorKey,
          donorLabel: sampleEv?.donorName?.trim() || donorKey,
          participantName: person.name,
          giftName: person.gift,
        }
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
  }, [state.donorIconActivations, active, roomEvents])

  const donorRulesList = useMemo(() => {
    const rules = state.donorAutoAssignRules ?? {}
    return Object.entries(rules)
      .map(([donorKey, pId]) => {
        const person = active.find((p) => p.id === pId)
        if (!person) return null
        const sampleEv = roomEvents.find((ev) => {
          const k = ev.donor.trim().toLowerCase()
          return (k.startsWith('@') ? k : `@${k}`) === donorKey
        })
        return {
          donorKey,
          donorLabel: sampleEv?.donorName?.trim() || donorKey,
          participantName: person.name,
        }
      })
      .filter((x): x is { donorKey: string; donorLabel: string; participantName: string } =>
        Boolean(x),
      )
  }, [state.donorAutoAssignRules, active, roomEvents])

  const linksTotalCount = iconActivationsList.length + donorRulesList.length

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
        (e.donorName ?? '').toLowerCase().includes(q) ||
        e.donor.toLowerCase().includes(q) ||
        e.gift.toLowerCase().includes(q) ||
        (e.receiverName ?? '').toLowerCase().includes(q)
      return matchesFilter && matchesQuery
    })
  }, [roomEvents, filter, query])

  const mech = state.mechanics.Activaciones
  const multPct = Math.min(
    100,
    Math.round((mech.multiplierGiftProgress / Math.max(1, mech.multiplierTargetGifts)) * 100),
  )

  const quickAddSmall = mech.multiplierActive ? 100 * mech.multiplierFactor : 100
  const quickAddBig = mech.multiplierActive ? 500 * mech.multiplierFactor : 500

  return (
    <>
      <div className="page-heading compact">
        <div>
          <p className="eyebrow">Operación en vivo · {state.room}</p>
          <div className="activations-title-line">
            <h1>Activaciones</h1>
            {isActive ? (
              <span className="live-pill">EN CURSO</span>
            ) : (
              <Button tone="primary" onClick={onActivate}>
                Activar Activaciones
              </Button>
            )}
          </div>
          <p>Control continuo de participantes, iconos activadores, puntajes y regalos de la sala.</p>
        </div>
        <div className="heading-actions">
          <Button icon="monitor" onClick={() => setShowOverlayPreview(true)}>
            Vista previa TikTok
          </Button>
          <Button icon="history" onClick={() => setShowHistoryModal(true)}>
            Historial
          </Button>
          <Button icon="users" onClick={onEditParticipants}>
            Participantes ({active.length}/{state.participants.length})
          </Button>
          <Button
            icon="rotate"
            disabled={!isActive}
            onClick={() => setConfirmReset(true)}
          >
            Reiniciar puntajes
          </Button>
        </div>
      </div>

      <ObsUrl event="Activaciones" />

      {/* Resumen rápido para orientar al operador de un vistazo */}
      <section className="activations-kpi-strip" aria-label="Resumen en vivo de Activaciones">
        <div className="activations-kpi-card">
          <span>Participantes activos</span>
          <strong>
            {visibleActive.length}
            <small> / {state.participants.length}</small>
          </strong>
          <em>
            {eliminatedInGoals.length > 0
              ? `${eliminatedInGoals.length} ocultas por Metas`
              : 'Mostrando a todas'}
          </em>
        </div>

        <div className="activations-kpi-card">
          <span>Puntos totales</span>
          <strong>{totalRoomPoints.toLocaleString('es-CO')}</strong>
          <em>
            {eliminatedInGoals.length > 0
              ? `Incluye ${eliminatedTotalPoints.toLocaleString('es-CO')} en pausa`
              : `Sala ${state.room}`}
          </em>
        </div>

        <div className="activations-kpi-card">
          <span>Líder actual</span>
          <strong className="is-truncate">
            {currentLeader ? currentLeader.name : '—'}
          </strong>
          <em>
            {currentLeader
              ? `${currentLeader.score.toLocaleString('es-CO')} pts`
              : 'Sin puntajes'}
          </em>
        </div>

        <button
          type="button"
          className={`activations-kpi-card is-button ${unassignedCount > 0 ? 'is-warning' : ''}`}
          onClick={() => {
            setRightTab('regalos')
            setFilter(unassignedCount > 0 ? 'Sin vincular' : 'Todos')
          }}
        >
          <span>Regalos sin asignar</span>
          <strong>{unassignedCount}</strong>
          <em>{unassignedCount > 0 ? 'Clic para revisar' : 'Todo asignado'}</em>
        </button>
      </section>

      {/* Barra unificada de multiplicador, efectos e iconos de TikTok */}
      <section className="panel activations-timer-bar activations-mech-bar">
        <div className="activations-mult-progress">
          <span className="activations-mech-label">
            MULTIPLICADOR x{mech.multiplierFactor} · {mech.multiplierGiftProgress}/
            {mech.multiplierTargetGifts} regalos ({multPct}%)
          </span>
          <div
            className="mini-progress-track"
            title={`Multiplicador: ${mech.multiplierGiftProgress}/${mech.multiplierTargetGifts} regalos (${multPct}%)`}
          >
            <span style={{ width: `${Math.max(2, multPct)}%` }} className="mult-fill" />
          </div>
        </div>

        <div className="activations-timer-controls">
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
          <Button icon="gift" onClick={() => setShowAllIconsBrowser(true)}>
            Iconos TikTok ({remoteGifts.length > 0 ? remoteGifts.length : state.giftCatalog.length})
          </Button>
        </div>
      </section>

      {(mech.fog || mech.frozen || mech.multiplierActive || !isActive) && (
        <div className="activations-effect-strip">
          {!isActive && (
            <span className="effect-chip preview">
              Vista previa — pulsa «Activar Activaciones» para modificar puntajes o efectos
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

      <div className="live-grid activations-live-grid">
        {/* Columna izquierda: Participantes */}
        <section className="panel activations-participants-card">
          <div className="panel-head">
            <div>
              <h2>Participantes</h2>
              <p>
                {filteredParticipants.length} visibles de {active.length} activos
                {eliminatedInGoals.length > 0
                  ? ` · ${eliminatedInGoals.length} ocultas por Metas`
                  : ''}
              </p>
            </div>
            <div className="panel-head-tools">
              <div className="search compact activations-part-search">
                <Icon name="search" size={14} />
                <input
                  value={participantSearch}
                  onChange={(e) => setParticipantSearch(e.target.value)}
                  placeholder="Buscar nombre o @"
                />
              </div>
              <Button
                icon="link"
                disabled={syncingAllParticipants}
                onClick={onSyncAllParticipants}
              >
                {syncingAllParticipants ? 'Vinculando…' : 'Sync TikTok'}
              </Button>
              <Button tone="primary" icon="users" onClick={onEditParticipants}>
                Gestionar
              </Button>
            </div>
          </div>

          <div className="activations-list-columns" aria-hidden="true">
            <span>#</span>
            <span>Participante</span>
            <span>Icono</span>
            <span>Puntos</span>
            <span>Acciones rápidas</span>
          </div>

          <div className="talent-list scrollable">
            {filteredParticipants.length === 0 ? (
              <div className="empty-state">
                <Icon name="search" size={20} />
                <strong>Sin coincidencias</strong>
                <span>Prueba con otro nombre, @usuario o regalo.</span>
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
                        {p.verified && (
                          <em className="verified-badge" title="Cuenta verificada">
                            ✓
                          </em>
                        )}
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
                        title={`${p.gift} — clic para cambiar icono activador`}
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

          {eliminatedInGoals.length > 0 && (
            <div className="eliminated-goals-panel" role="status">
              <div className="eliminated-goals-head">
                <strong>
                  Ocultas por Metas ({eliminatedInGoals.length}) ·{' '}
                  {eliminatedTotalPoints.toLocaleString('es-CO')} pts conservados para el final
                </strong>
                <button
                  type="button"
                  className="icon-activations-clear"
                  onClick={onRestoreAllGoalEliminated}
                >
                  Restaurar todas
                </button>
              </div>
              <div className="eliminated-goals-list">
                {eliminatedInGoals.map((p) => (
                  <span key={p.id} className="eliminated-goals-chip">
                    <b>{p.name}</b>
                    <small>{p.score.toLocaleString('es-CO')} pts</small>
                    <button
                      type="button"
                      onClick={() => onToggleGoalEliminated(p.id)}
                      title={`Volver a mostrar a ${p.name} en la tabla y overlay de Activaciones`}
                    >
                      Restaurar
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Columna derecha: Pestañas organizadas de Regalos y Activaciones/Donadores */}
        <section className="panel gift-log activations-gifts-card">
          <div className="panel-head events-head">
            <div>
              <h2>
                Regalos y vínculos · {state.room}
              </h2>
              <p>Asigna regalos con un clic o administra quién está activado por icono</p>
            </div>
            <div className="gift-log-tabs" role="tablist" aria-label="Secciones de regalos">
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'regalos'}
                className={rightTab === 'regalos' ? 'active' : ''}
                onClick={() => setRightTab('regalos')}
              >
                Regalos
                {unassignedCount > 0 && (
                  <em className="gift-tab-count is-warn">{unassignedCount}</em>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'vinculos'}
                className={rightTab === 'vinculos' ? 'active' : ''}
                onClick={() => setRightTab('vinculos')}
              >
                Vínculos
                {linksTotalCount > 0 && (
                  <em className="gift-tab-count">{linksTotalCount}</em>
                )}
              </button>
            </div>
          </div>

          {rightTab === 'regalos' ? (
            <>
              <div className="activations-gifts-toolbar">
                <div className="search compact">
                  <Icon name="search" size={16} />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar donador, regalo o destinatario"
                  />
                </div>
                <Button icon="plus" onClick={onOpenRegisterGift} disabled={!isActive}>
                  Registrar
                </Button>
              </div>

              <div className="quick-filters activations-filter-row">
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

                <div className="activations-auto-target">
                  <span>Nuevos a:</span>
                  <select
                    className="participant-select"
                    value={state.autoAssignTargetId ?? 0}
                    onChange={(e) => {
                      const nextId = Number(e.target.value)
                      onSetAutoAssignTarget(nextId > 0 ? nextId : null)
                    }}
                    disabled={!isActive}
                    title="Elige Automático (por destinatario, icono único o @usuario) o fija una sola participante para recibir todos los regalos nuevos."
                  >
                    <option value={0}>Automático (icono)</option>
                    {active.map((p) => (
                      <option value={p.id} key={p.id}>
                        Solo {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {unassignedCount > 0 && (
                <div className="unassigned">
                  <span className="unassigned-icon">
                    <Icon name="warning" size={16} />
                  </span>
                  <div>
                    <strong>
                      {unassignedCount}{' '}
                      {unassignedCount === 1 ? 'regalo sin asignar' : 'regalos sin asignar'} en{' '}
                      {state.room}
                    </strong>
                    <span>Auto-asigna por modo foco, destinatario, icono único o @usuario.</span>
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
                <table className="activations-gifts-table">
                  <colgroup>
                    <col className="col-donor" />
                    <col className="col-icon" />
                    <col className="col-pts" />
                    <col className="col-time" />
                    <col className="col-part" />
                  </colgroup>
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
                      visibleEvents.map((e) => {
                        const donorLabel = e.donorName?.trim() || e.donor
                        const handleRaw = e.donor.startsWith('@') ? e.donor : `@${e.donor}`
                        const donorRuleKey = handleRaw.trim().toLowerCase()
                        const linkedRuleParticipantId = state.donorAutoAssignRules?.[donorRuleKey]
                        const isPinnedToThis =
                          e.participantId > 0 && linkedRuleParticipantId === e.participantId
                        const pendingForDonor = pendingByDonor.get(donorRuleKey) ?? 0
                        const assignedPersonName =
                          e.participantId > 0
                            ? active.find((p) => p.id === e.participantId)?.name
                            : undefined
                        return (
                          <tr key={e.id} className={e.participantId === 0 ? 'row-unassigned' : ''}>
                            <td>
                              <a
                                className="tiktok-account-link donor-link"
                                href={`https://www.tiktok.com/${encodeURIComponent(handleRaw).replace('%40', '@')}`}
                                target="_blank"
                                rel="noreferrer"
                                title={`Ver perfil de ${donorLabel} (${handleRaw}) en TikTok`}
                              >
                                <TikTokLogo size={11} />
                                <strong>{donorLabel}</strong>
                              </a>
                              {e.receiverName && (
                                <small className="gift-receiver-note">
                                  Para: {e.receiverName}
                                </small>
                              )}
                            </td>
                            <td>
                              <span className="destination gift-table-icon" title={e.gift}>
                                <GiftBadgeIcon
                                  name={e.gift}
                                  iconUrl={resolveGiftIconUrl(
                                    e.gift,
                                    state.giftCatalog,
                                    e.giftIconUrl,
                                    e.tiktokGiftId,
                                    remoteGifts,
                                  )}
                                  size={24}
                                />
                              </span>
                              {e.isTriggerIcon && (
                                <span
                                  className="gift-routing-badge is-trigger"
                                  title="Este regalo activó el icono de la participante para este donador"
                                >
                                  ⚡ Activador
                                </span>
                              )}
                              {!e.isTriggerIcon && e.activationSource === 'icon_activation' && (
                                <span
                                  className="gift-routing-badge is-linked"
                                  title="Asignado automáticamente gracias al icono activador previo"
                                >
                                  Por icono
                                </span>
                              )}
                              {e.activationSource === 'metas_all_gifts' && (
                                <span
                                  className="gift-routing-badge is-metas"
                                  title="Acumulado automáticamente en Metas (todos los regalos)"
                                >
                                  En Meta
                                </span>
                              )}
                            </td>
                            <td className="points">+{e.points.toLocaleString('es-CO')}</td>
                            <td className="time">{e.time}</td>
                            <td>
                              <div className="gift-assign-cell">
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

                                {e.participantId > 0 && assignedPersonName && (
                                  <button
                                    type="button"
                                    className={`donor-pin-btn ${isPinnedToThis && pendingForDonor === 0 ? 'is-pinned' : ''}`}
                                    disabled={!isActive}
                                    onClick={() => {
                                      if (isPinnedToThis && pendingForDonor === 0) {
                                        onRemoveDonorRule(donorRuleKey)
                                      } else {
                                        onLinkAllFromDonor(handleRaw, e.participantId)
                                      }
                                    }}
                                    title={
                                      isPinnedToThis && pendingForDonor === 0
                                        ? `Todos los regalos de ${donorLabel} van a ${assignedPersonName}. Clic para quitar.`
                                        : `Vincula todos los regalos pendientes de ${donorLabel} y sus próximos envíos a ${assignedPersonName}.`
                                    }
                                  >
                                    {isPinnedToThis && pendingForDonor === 0
                                      ? '✓ Fijo (quitar)'
                                      : pendingForDonor > 0
                                        ? `Vincular todos (+${pendingForDonor})`
                                        : 'Fijar donador'}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="activations-links-tab">
              {/* Sección A: Activaciones por icono vigentes */}
              <div className="icon-activations-strip" role="status" aria-live="polite">
                <div className="icon-activations-head">
                  <strong>
                    <Icon name="zap" size={12} /> Activaciones por icono ({iconActivationsList.length})
                  </strong>
                  {iconActivationsList.length > 0 && (
                    <button
                      type="button"
                      className="icon-activations-clear"
                      disabled={!isActive}
                      onClick={() => onClearDonorIconActivation()}
                    >
                      Limpiar todas
                    </button>
                  )}
                </div>
                {iconActivationsList.length === 0 ? (
                  <p className="activations-panel-empty">
                    Cuando un donador mande el icono activador de una participante, aparecerá vinculado aquí para recibir sus siguientes regalos grandes.
                  </p>
                ) : (
                  <div className="icon-activations-list">
                    {iconActivationsList.map((item) => (
                      <span
                        key={item.donorKey}
                        className="icon-activation-pill"
                        title={`Activó a ${item.participantName} enviando ${item.giftName}`}
                      >
                        <b>{item.donorLabel}</b>
                        <span>→ {item.participantName}</span>
                        <small>({item.giftName})</small>
                        <button
                          type="button"
                          disabled={!isActive}
                          onClick={() => onClearDonorIconActivation(item.donorKey)}
                          aria-label={`Quitar activación por icono de ${item.donorLabel}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Sección B: Donadores fijos creados manualmente */}
              <div className="donor-rules-strip">
                <div className="icon-activations-head">
                  <strong>
                    <Icon name="link" size={12} /> Donadores fijos ({donorRulesList.length})
                  </strong>
                </div>
                {donorRulesList.length === 0 ? (
                  <p className="activations-panel-empty">
                    Usa «Fijar donador» en la pestaña Regalos para que todos los envíos futuros de un usuario vayan siempre a la misma participante.
                  </p>
                ) : (
                  <div className="icon-activations-list">
                    {donorRulesList.map((rule) => (
                      <span key={rule.donorKey} className="donor-rule-pill">
                        <b>{rule.donorLabel}</b>
                        <span>→ {rule.participantName}</span>
                        <button
                          type="button"
                          onClick={() => onRemoveDonorRule(rule.donorKey)}
                          disabled={!isActive}
                          title={`Quitar regla automática de ${rule.donorLabel}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Navegador completo de TODOS los iconos oficiales de TikTok */}
      {(pickingGiftFor || showAllIconsBrowser) && (
        <TikTokGiftBrowserModal
          participants={state.participants}
          initialParticipantId={pickingGiftFor?.id ?? null}
          giftCatalog={state.giftCatalog}
          remoteGifts={remoteGifts}
          loadingRemote={loadingRemoteGifts}
          onRefreshRemote={() => onRefreshRemoteGifts?.()}
          onAssign={(participantId, gift) => {
            onAssignParticipantGift(participantId, gift.name, gift.iconUrl, {
              tiktokGiftId: gift.tiktokGiftId,
              diamonds: gift.diamonds,
            })
          }}
          onOpenManualCatalog={onOpenCatalog}
          onClose={() => {
            setPickingGiftFor(null)
            setShowAllIconsBrowser(false)
          }}
        />
      )}

      {/* Vista previa transparente del overlay vertical de Activaciones */}
      {showOverlayPreview && (
        <div className="modal-backdrop" onMouseDown={() => setShowOverlayPreview(false)}>
          <div
            className="overlay-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Vista previa del overlay Activaciones para TikTok Studio"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="gift-picker-modal-head">
              <div>
                <span>OVERLAY TRANSPARENTE ACTIVACIONES · {state.room}</span>
                <h3>Vista previa Activaciones para TikTok Studio</h3>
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
                MVP sala: {topMvp.donor} · {topMvp.points.toLocaleString('es-CO')} pts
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
              </div>
            </div>

            <div className="activation-vertical-preview-stage modal-stage">
              <LivePreviewStage room={state.room} defaultAspect="16:9">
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
              </LivePreviewStage>
            </div>
          </div>
        </div>
      )}

      {/* Modal reutilizable de historial de puntos */}
      {showHistoryModal && (
        <HistoryModal
          state={state}
          contextMode="Activaciones"
          onClose={() => setShowHistoryModal(false)}
          onSaveSnapshot={onSaveSnapshot}
          onRestoreSnapshot={onRestoreSnapshot}
          onRestoreParticipantScore={onRestoreParticipantScore}
          onRestoreManyScores={onRestoreManyScores}
        />
      )}

      {/* Modal de confirmación para guardar y reiniciar puntajes */}
      {confirmReset && (
        <div className="modal-backdrop" onMouseDown={() => setConfirmReset(false)}>
          <section
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <span className="confirm-icon">
              <Icon name="rotate" />
            </span>
            <h2>¿Reiniciar puntajes en {state.room}?</h2>
            <p>
              Los puntajes actuales se guardarán como respaldo en <strong>Reportes</strong> y
              volverán a <strong>0</strong>. Tus participantes, iconos activadores y cuentas
              vinculadas de TikTok se conservarán intactos.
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

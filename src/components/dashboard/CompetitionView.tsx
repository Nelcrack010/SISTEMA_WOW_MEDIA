'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { LivePreviewStage } from '@/components/obs/LivePreviewStage'
import {
  DEFAULT_TEAM_NAMES,
  computeGoalProgress,
  computeTopMvp,
  computeVsMetrics,
  countDonorIconActivationsByParticipant,
  filterRoomGiftEvents,
  getParticipantEventScore,
  getTeamNames,
  resolveMultiPkParticipants,
} from '@/lib/wowmedia-defaults'
import type {
  EventMechanicsState,
  EventName,
  Participant,
  SessionReportRecord,
  TeamId,
  TikTokRemoteGift,
  TimerStatus,
  WidgetStyle,
  WowmediaLiveState,
} from '@/types/wowmedia'
import {
  HistoryModal,
  type RestoreManyRow,
  type RestoreParticipantPayload,
} from './HistoryModal'
import { LiveGiftsMiniPanel } from './LiveGiftsMiniPanel'
import { ObsWidgetRenderer } from './ObsWidgetRenderer'
import { TikTokGiftBrowserModal } from './TikTokGiftBrowserModal'
import { Avatar, Button, EditableTimer, GiftBadgeIcon, Icon, ObsUrl, WidgetPerson, resolveGiftIconUrl } from './ui'

/**
 * Tira compacta que muestra los donadores que ya enviaron el icono activador de una participante
 * en la ronda actual para habilitar sus regalos más grandes.
 */
function DonorIconActivationsStrip({
  items,
  isActive,
  onClear,
}: {
  items: Array<{ donorKey: string; donorLabel: string; participantName: string; giftName: string }>
  isActive: boolean
  onClear: (donorKey?: string) => void
}) {
  if (items.length === 0) return null
  return (
    <div className="icon-activations-strip" role="status" aria-live="polite">
      <div className="icon-activations-head">
        <strong>
          <Icon name="zap" size={12} /> Activaciones por icono ({items.length})
        </strong>
        <button
          type="button"
          className="icon-activations-clear"
          disabled={!isActive}
          onClick={() => onClear()}
          title="Limpiar todas las activaciones por icono de esta ronda"
        >
          Limpiar
        </button>
      </div>
      <div className="icon-activations-list">
        {items.map((item) => (
          <span key={item.donorKey} className="icon-activation-pill" title={`Activó a ${item.participantName} enviando ${item.giftName}`}>
            <b>{item.donorLabel}</b>
            <span>→ {item.participantName}</span>
            <small>({item.giftName})</small>
            <button
              type="button"
              disabled={!isActive}
              onClick={() => onClear(item.donorKey)}
              aria-label={`Quitar activación por icono de ${item.donorLabel}`}
            >
              ×
            </button>
          </span>
        ))}
      </div>
    </div>
  )
}

function GameControls({
  event,
  isActive,
  status,
  mech,
  onTimerControl,
  onResetEventScores,
  onToggleFog,
  onToggleFreeze,
  onActivateMultiplier,
}: {
  event: EventName
  isActive: boolean
  status: TimerStatus
  mech: EventMechanicsState
  onTimerControl: (event: EventName, action: TimerStatus) => void
  onResetEventScores: (event: EventName) => void
  onToggleFog: (event: EventName) => void
  onToggleFreeze: (event: EventName) => void
  onActivateMultiplier: (event: EventName) => void
}) {
  const multPct = Math.min(
    100,
    Math.round((mech.multiplierGiftProgress / Math.max(1, mech.multiplierTargetGifts)) * 100),
  )

  return (
    <>
      <div className="mechanics-row">
        <button
          type="button"
          className={`mech-fog ${mech.fog ? 'enabled' : ''}`}
          onClick={() => onToggleFog(event)}
          disabled={!isActive}
        >
          <Icon name="fog" size={14} />
          Niebla
        </button>
        <button
          type="button"
          className={`mech-freeze ${mech.frozen ? 'enabled' : ''}`}
          onClick={() => onToggleFreeze(event)}
          disabled={!isActive}
        >
          <Icon name="snow" size={14} />
          Congelados
        </button>
        <span className={mech.fog || mech.frozen ? 'mech-active-note' : ''}>
          {mech.fog && mech.frozen
            ? 'Niebla + Congelados activos en OBS'
            : mech.fog
              ? 'Niebla activa (puntajes ocultos en OBS)'
              : mech.frozen
                ? 'Marcador congelado en OBS'
                : 'Efectos OBS listos para activar'}
        </span>
      </div>

      {status === 'finished' && (
        <div className="round-finished-banner" role="status">
          <div>
            <strong>Tiempo finalizado · {event}</strong>
            <span>
              Todo lo recaudado ya quedó guardado en la tabla de clasificación de Activaciones.
            </span>
          </div>
          <Button
            tone="primary"
            icon="rotate"
            disabled={!isActive}
            onClick={() => onResetEventScores(event)}
          >
            Reiniciar {event} a 0
          </Button>
        </div>
      )}

      <div className="control-buttons compact-controls">
        <Button
          icon="rotate"
          disabled={!isActive}
          onClick={() => onResetEventScores(event)}
        >
          Reiniciar a 0
        </Button>
        <Button
          tone="primary"
          icon="play"
          disabled={!isActive || status === 'running'}
          onClick={() => onTimerControl(event, 'running')}
        >
          Iniciar
        </Button>
        <Button
          icon="pause"
          disabled={!isActive || status !== 'running'}
          onClick={() => onTimerControl(event, 'paused')}
        >
          Pausar
        </Button>
        <Button
          tone="danger"
          disabled={!isActive}
          onClick={() => onTimerControl(event, 'finished')}
        >
          Terminar
        </Button>
      </div>

      <div className={`multiplier-module ${mech.multiplierActive ? 'is-active' : ''}`}>
        <div>
          <span className="multiplier-badge">x{mech.multiplierFactor}</span>
          <div>
            <strong>Multiplicador por regalos</strong>
            <small>
              {mech.multiplierActive
                ? `Activo por ${mech.multiplierSecondsLeft}s`
                : '10 segundos · activación manual'}
            </small>
          </div>
        </div>
        <div className="gift-progress">
          <Icon name="gift" size={15} />
          <div>
            <span style={{ width: `${Math.max(2, multPct)}%` }} />
          </div>
          <strong>
            {mech.multiplierGiftProgress} / {mech.multiplierTargetGifts}
          </strong>
        </div>
        <Button
          tone={mech.multiplierActive ? 'primary' : 'default'}
          icon="zap"
          disabled={!isActive}
          onClick={() => onActivateMultiplier(event)}
        >
          {mech.multiplierActive
            ? `Activo (${mech.multiplierSecondsLeft}s)`
            : `Activar x${mech.multiplierFactor}`}
        </Button>
      </div>
    </>
  )
}

/**
 * Vista operativa en vivo para VS, Multi PK, Equipos, Metas y Papa Quemada.
 */
export function CompetitionView({
  mode,
  state,
  isActive,
  onActivate,
  onAdjust,
  onEditParticipants,
  onUpdateTimerSeconds,
  onUpdateDefaultDuration,
  onTimerControl,
  onChangeRound,
  onToggleFog,
  onToggleFreeze,
  onActivateMultiplier,
  onSetVsCompetitor,
  onSwapVsCompetitors,
  onSetMultiPkCount,
  onSetMultiPkSlot,
  onFillMultiPkSlots,
  onClearMultiPkSlots,
  onResetEventScores,
  onSaveSnapshot,
  onRestoreSnapshot,
  onRestoreParticipantScore,
  onRestoreManyScores,
  onAdjustWins,
  onVsRematch,
  onSetWidgetStyle,
  onCycleTeam,
  onAssignTeam,
  onUpdateConfig,
  onUpdateGoals,
  onAdvanceGoalLevel,
  onRewindGoalLevel,
  onToggleGoalEliminated,
  onPotatoAction,
  remoteGifts = [],
  loadingRemoteGifts = false,
  onRefreshRemoteGifts,
  onOpenCatalog,
  onAssignParticipantGift,
  onAssignGift,
  onAutoAssignRoomGifts,
  onLinkAllFromDonor,
  onRemoveDonorRule,
  onClearDonorIconActivation,
}: {
  mode: EventName
  state: WowmediaLiveState
  isActive: boolean
  onActivate: () => void
  onAdjust: (p: Participant) => void
  onEditParticipants: () => void
  onUpdateTimerSeconds: (event: EventName, nextRemaining: number, alsoDefault?: boolean) => void
  onUpdateDefaultDuration: (event: EventName, nextDuration: number) => void
  onTimerControl: (event: EventName, action: TimerStatus) => void
  onChangeRound: (event: EventName, delta: number) => void
  onToggleFog: (event: EventName) => void
  onToggleFreeze: (event: EventName) => void
  onActivateMultiplier: (event: EventName) => void
  onSetVsCompetitor: (side: 'left' | 'right', participantId: number) => void
  onSwapVsCompetitors: () => void
  onSetMultiPkCount: (count: number) => void
  onSetMultiPkSlot: (slotIndex: number, participantId: number) => void
  onFillMultiPkSlots: () => void
  onClearMultiPkSlots: () => void
  onResetEventScores: (event: EventName) => void
  onSaveSnapshot: (mode: EventName) => void
  onRestoreSnapshot: (session: SessionReportRecord) => void
  onRestoreParticipantScore: (payload: RestoreParticipantPayload) => void
  onRestoreManyScores: (room: string, rows: RestoreManyRow[], sourceLabel: string) => void
  onAdjustWins: (participantId: number, delta: number) => void
  onVsRematch: () => void
  onSetWidgetStyle: (event: EventName, style: WidgetStyle) => void
  onCycleTeam: (participantId: number) => void
  onAssignTeam: (participantId: number, teamId: TeamId) => void
  onUpdateConfig: (event: EventName, patch: Partial<WowmediaLiveState['configs'][EventName]>) => void
  onUpdateGoals: (patch: Partial<WowmediaLiveState['goals']>) => void
  onAdvanceGoalLevel: () => void
  onRewindGoalLevel: () => void
  onToggleGoalEliminated: (participantId: number) => void
  onPotatoAction: (action: 'next' | 'eliminate' | 'save' | 'reset' | 'setTurn', targetId?: number) => void
  remoteGifts?: TikTokRemoteGift[]
  loadingRemoteGifts?: boolean
  onRefreshRemoteGifts?: () => void
  onOpenCatalog?: () => void
  onAssignParticipantGift: (
    participantId: number,
    giftName: string,
    iconUrl?: string,
    meta?: { tiktokGiftId?: number; diamonds?: number },
  ) => void
  onAssignGift: (eventId: number, participantId: number) => void
  onAutoAssignRoomGifts: () => void
  onLinkAllFromDonor: (donorHandle: string, participantId: number) => void
  onRemoveDonorRule: (donorKey: string) => void
  onClearDonorIconActivation: (donorKey?: string) => void
}) {
  const [customGoalInput, setCustomGoalInput] = useState(String(state.goals.libreTarget))
  const [goalRosterQuery, setGoalRosterQuery] = useState('')
  const [vsRosterQuery, setVsRosterQuery] = useState('')
  const [teamRosterQuery, setTeamRosterQuery] = useState('')
  const [teamDragOverId, setTeamDragOverId] = useState<TeamId | null>(null)
  const teamDragParticipantRef = useRef<number | null>(null)
  const [showOverlayPreview, setShowOverlayPreview] = useState(false)
  const [showHistoryModal, setShowHistoryModal] = useState(false)
  const [simulateTikTokView, setSimulateTikTokView] = useState(false)
  const [pickingGiftFor, setPickingGiftFor] = useState<Participant | null>(null)
  const [showAllIconsBrowser, setShowAllIconsBrowser] = useState(false)
  const [dragOverSide, setDragOverSide] = useState<'left' | 'right' | null>(null)
  const [dragInvalidSide, setDragInvalidSide] = useState<'left' | 'right' | null>(null)
  const [multiPkDragOverSlot, setMultiPkDragOverSlot] = useState<number | null>(null)
  const [goalDragOver, setGoalDragOver] = useState(false)
  const [vsNotice, setVsNotice] = useState<string | null>(null)
  const vsDragRef = useRef<{ participantId: number; source: 'roster' | 'left' | 'right' } | null>(
    null,
  )
  const multiPkDragRef = useRef<{ participantId: number; fromSlot: number | null } | null>(null)
  const goalDragParticipantRef = useRef<number | null>(null)

  function showVsWarning(msg: string) {
    setVsNotice(msg)
    window.setTimeout(() => {
      setVsNotice((curr) => (curr === msg ? null : curr))
    }, 3000)
  }

  useEffect(() => {
    setCustomGoalInput(String(state.goals.libreTarget))
  }, [state.goals.libreTarget])

  useEffect(() => {
    if (!showOverlayPreview && !pickingGiftFor && !showAllIconsBrowser) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowOverlayPreview(false)
        setPickingGiftFor(null)
        setShowAllIconsBrowser(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showOverlayPreview, pickingGiftFor, showAllIconsBrowser])

  // Participantes proyectados con el puntaje propio de esta dinámica (independiente de Activaciones)
  const active = useMemo(
    () =>
      state.participants
        .filter((p) => p.active)
        .map((p) => ({
          ...p,
          score: getParticipantEventScore(state, mode, p),
        })),
    [state, mode],
  )
  const sortedActive = useMemo(() => [...active].sort((a, b) => b.score - a.score), [active])

  const timer = state.timers[mode]
  const mech = state.mechanics[mode]
  const cfg = state.configs[mode]
  const obsCfg = state.obsWidgets[mode]

  const totalScore = useMemo(() => active.reduce((sum, p) => sum + p.score, 0), [active])
  const roomEvents = useMemo(
    () => filterRoomGiftEvents(state.giftEvents, state.room),
    [state.giftEvents, state.room],
  )
  const topMvp = useMemo(() => computeTopMvp(roomEvents), [roomEvents])

  const iconActivationCounts = useMemo(
    () => countDonorIconActivationsByParticipant(state.donorIconActivations, active),
    [state.donorIconActivations, active],
  )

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
          participantId: person.id,
          participantName: person.name,
          giftName: person.gift,
        }
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
  }, [state.donorIconActivations, active, roomEvents])

  // Datos calculados para VS (evitando siempre que un participante se enfrente consigo mismo)
  const vsLeft = active.find((p) => p.id === state.vs.leftParticipantId) ?? active[0]
  const vsRight =
    active.find((p) => p.id === state.vs.rightParticipantId && p.id !== vsLeft?.id) ??
    active.find((p) => p.id !== vsLeft?.id) ??
    null
  const vsMetrics = computeVsMetrics(vsLeft?.score ?? 0, vsRight?.score ?? 0)

  function assignVsWithValidation(
    side: 'left' | 'right',
    participantId: number,
    source: 'roster' | 'left' | 'right' = 'roster',
  ) {
    if (source !== 'roster' && source !== side) {
      // Arrastrar una tarjeta del VS hacia el lado opuesto intercambia ambos competidores
      onSwapVsCompetitors()
      setVsNotice(null)
      return
    }

    const otherSidePerson = side === 'left' ? vsRight : vsLeft
    if (otherSidePerson && otherSidePerson.id === participantId) {
      showVsWarning(
        `${otherSidePerson.name} ya está en el otro lado. Un participante no puede enfrentarse consigo mismo.`,
      )
      return
    }

    setVsNotice(null)
    onSetVsCompetitor(side, participantId)
  }

  function handleVsDragStart(
    e: React.DragEvent,
    participantId: number,
    source: 'roster' | 'left' | 'right',
  ) {
    vsDragRef.current = { participantId, source }
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', JSON.stringify({ participantId, source }))
  }

  function handleVsDragEnd() {
    vsDragRef.current = null
    setDragOverSide(null)
    setDragInvalidSide(null)
  }

  function handleVsDragOver(e: React.DragEvent, targetSide: 'left' | 'right') {
    e.preventDefault()
    const payload = vsDragRef.current
    if (!payload) return
    const otherSidePerson = targetSide === 'left' ? vsRight : vsLeft
    const isSelfDuplicate =
      payload.source === 'roster' &&
      Boolean(otherSidePerson && otherSidePerson.id === payload.participantId)

    e.dataTransfer.dropEffect = isSelfDuplicate ? 'none' : 'move'
    setDragOverSide(isSelfDuplicate ? null : targetSide)
    setDragInvalidSide(isSelfDuplicate ? targetSide : null)
  }

  function handleVsDrop(e: React.DragEvent, targetSide: 'left' | 'right') {
    e.preventDefault()
    let payload = vsDragRef.current
    if (!payload) {
      try {
        payload = JSON.parse(e.dataTransfer.getData('text/plain')) as {
          participantId: number
          source: 'roster' | 'left' | 'right'
        }
      } catch {
        payload = null
      }
    }
    setDragOverSide(null)
    setDragInvalidSide(null)
    vsDragRef.current = null
    if (!payload || !payload.participantId) return
    assignVsWithValidation(targetSide, payload.participantId, payload.source)
  }

  // Datos calculados para Equipos (con nombres editables)
  const teamNames = getTeamNames(state.configs.Equipos)
  const teamDefs: Array<{ id: TeamId; label: string }> = (
    [
      { id: 'rosa', label: teamNames.rosa },
      { id: 'azul', label: teamNames.azul },
      { id: 'morado', label: teamNames.morado },
    ] as Array<{ id: TeamId; label: string }>
  ).slice(0, cfg.teamCount)

  const teamsData = teamDefs.map((team) => {
    const members = active.filter((p) => p.teamId === team.id)
    const score = members.reduce((sum, p) => sum + p.score, 0)
    const wins = members.reduce((sum, p) => sum + p.wins, 0)
    return { ...team, members, score, wins }
  })
  const teamsGrandTotal = teamsData.reduce((sum, t) => sum + t.score, 0)

  // Datos calculados para Metas
  const goalRep = active.find((p) => p.id === state.goals.representativeId) ?? active[0]
  const goalProgress = computeGoalProgress(
    goalRep?.score ?? 0,
    state.goals.mode,
    state.goals.libreTarget,
    cfg.scenarioLevels,
    state.goals.scenarioLevel,
  )

  // Datos calculados para Papa Quemada
  const potatoCurrent =
    active.find((p) => p.id === state.potato.currentTurnParticipantId) ?? active[0]
  const potatoChampion = state.potato.championParticipantId
    ? state.participants.find((p) => p.id === state.potato.championParticipantId)
    : null
  const potatoPct = Math.min(
    100,
    Math.round((state.potato.turnScore / Math.max(1, state.potato.roundGoal)) * 100),
  )

  const titles: Record<EventName, string> = {
    Activaciones: 'Activaciones',
    VS: 'VS · Duelo 1 contra 1',
    'Multi PK': `Multi PK · ${active.length} participantes`,
    Equipos: `Equipos · ${cfg.teamCount} grupos`,
    Metas: `Metas · ${state.goals.mode === 'escenario' ? 'Modo escenario' : 'Modo libre'}`,
    'Papa Quemada': `Papa Quemada · Ronda ${state.potato.currentRound}`,
  }

  return (
    <>
      <div className="page-heading compact">
        <div>
          <p className="eyebrow">Operación · {mode}</p>
          <h1>{titles[mode]}</h1>
          <p>Widget, participantes, tiempo editable y puntajes sincronizados en tiempo real.</p>
        </div>
        <div className="heading-actions">
          <Button icon="history" onClick={() => setShowHistoryModal(true)}>
            Historial Activaciones
          </Button>
          <Button icon="rotate" disabled={!isActive} onClick={() => onResetEventScores(mode)}>
            Reiniciar {mode}
          </Button>
          <Button icon="monitor" onClick={() => setShowOverlayPreview(true)}>
            Vista previa TikTok
          </Button>
          <Button icon="users" onClick={onEditParticipants}>
            Editar participantes ({active.length})
          </Button>
          {active[0] && (
            <Button icon="edit" disabled={!isActive} onClick={() => onAdjust(active[0])}>
              Ajuste manual
            </Button>
          )}
          {isActive ? (
            <span className="live-pill">EN CURSO</span>
          ) : (
            <Button tone="primary" onClick={onActivate}>
              Activar competencia
            </Button>
          )}
        </div>
      </div>

      <ObsUrl event={mode} />

      <div className="competition-grid">
        <section className={`panel game-control game-${mode.toLowerCase().replaceAll(' ', '-')}`}>
          {mode === 'VS' && (() => {
            const vq = vsRosterQuery.trim().toLowerCase()
            const filteredVsRoster = vq
              ? active.filter(
                  (p) =>
                    p.name.toLowerCase().includes(vq) ||
                    p.user.toLowerCase().includes(vq) ||
                    (p.gift ?? '').toLowerCase().includes(vq),
                )
              : active

            return (
              <div className="vs-studio-stack">
                {/* Bloque 1: Reloj y Duelo 1v1 en vivo */}
                <section className="vs-studio-card">
                  <div className="vs-studio-top-bar">
                    <EditableTimer
                      label={`TIEMPO DE DUELO · RONDA ${timer.round}`}
                      timer={timer}
                      variant="small"
                      onUpdateSeconds={(sec, alsoDef) => onUpdateTimerSeconds('VS', sec, alsoDef)}
                      onSaveDefaultDuration={(dur) => onUpdateDefaultDuration('VS', dur)}
                    />
                    <div className="vs-studio-top-actions">
                      <Button
                        icon="check"
                        disabled={!isActive || timer.status === 'finished' || !vsLeft || !vsRight}
                        onClick={() => onTimerControl('VS', 'finished')}
                      >
                        Finalizar y sumar win
                      </Button>
                      <Button
                        tone="primary"
                        icon="trophy"
                        disabled={!isActive || !cfg.revanchaEnabled || !vsLeft || !vsRight}
                        onClick={onVsRematch}
                      >
                        Revancha ({state.vs.revanchasCount})
                      </Button>
                    </div>
                  </div>

                  <div className="vs-widget">
                    <div
                      className={`wins-stack vs-drop-slot ${dragOverSide === 'left' ? 'is-drag-over' : ''} ${dragInvalidSide === 'left' ? 'is-invalid-drop' : ''}`}
                      onDragOver={(e) => handleVsDragOver(e, 'left')}
                      onDragLeave={() => {
                        setDragOverSide((s) => (s === 'left' ? null : s))
                        setDragInvalidSide((s) => (s === 'left' ? null : s))
                      }}
                      onDrop={(e) => handleVsDrop(e, 'left')}
                    >
                      <span className="vs-slot-label">
                        {dragInvalidSide === 'left'
                          ? 'No puede enfrentarse consigo mismo'
                          : dragOverSide === 'left'
                            ? 'Soltar aquí · Competidor 1'
                            : 'Competidor 1'}
                      </span>
                      {vsLeft ? (
                        <>
                          <button
                            type="button"
                            draggable
                            onDragStart={(e) => handleVsDragStart(e, vsLeft.id, 'left')}
                            onDragEnd={handleVsDragEnd}
                            disabled={!isActive}
                            className="person-adjust vs-draggable-card"
                            onClick={() => onAdjust(vsLeft)}
                            title={
                              isActive
                                ? 'Clic para ajustar puntos · arrastra al otro lado para intercambiar'
                                : 'Activa VS para ajustar puntos'
                            }
                          >
                            <WidgetPerson
                              person={vsLeft}
                              rank={vsMetrics.leader === 'left' ? 1 : 2}
                              giftCatalog={state.giftCatalog}
                            />
                          </button>
                          <button
                            type="button"
                            className={`trigger-icon-pill ${iconActivationCounts[vsLeft.id] ? 'is-activated' : ''}`}
                            onClick={() => setPickingGiftFor(vsLeft)}
                            title={`Cambiar icono activador de ${vsLeft.name} (actual: ${vsLeft.gift})`}
                          >
                            <GiftBadgeIcon
                              name={vsLeft.gift}
                              iconUrl={resolveGiftIconUrl(
                                vsLeft.gift,
                                state.giftCatalog,
                                vsLeft.giftIconUrl,
                                undefined,
                                remoteGifts,
                              )}
                              size={18}
                            />
                            <span>Activador: {vsLeft.gift}</span>
                            {iconActivationCounts[vsLeft.id] ? (
                              <em>⚡ {iconActivationCounts[vsLeft.id]}</em>
                            ) : (
                              <small>Cambiar</small>
                            )}
                          </button>
                          <div className="vs-auto-wins-pill" title="Las victorias se cuentan automáticamente al cerrar cada duelo">
                            <Icon name="trophy" size={12} />
                            <strong>
                              {vsLeft.wins} {vsLeft.wins === 1 ? 'win' : 'wins'}
                            </strong>
                            <span>
                              · {Math.floor(vsLeft.wins / Math.max(1, cfg.extraLifeWinsThreshold))} vida extra
                            </span>
                          </div>
                        </>
                      ) : (
                        <div className="vs-empty-slot">
                          <Icon name="users" size={20} />
                          <strong>Arrastra aquí</strong>
                          <small>Competidor 1</small>
                        </div>
                      )}
                    </div>

                    <div className="vs-center">
                      <b>VS</b>
                      <span>
                        {vsMetrics.leftPercent}% <i /> {vsMetrics.rightPercent}%
                      </span>
                      <small>
                        {vsMetrics.diff === 0
                          ? 'Empate en puntos'
                          : `Diferencia · ${vsMetrics.diff.toLocaleString('es-CO')} pts`}
                      </small>
                      <em>
                        {mech.multiplierGiftProgress} / {mech.multiplierTargetGifts}
                      </em>
                      <button
                        type="button"
                        className="vs-swap-btn"
                        disabled={!vsLeft || !vsRight || vsLeft.id === vsRight.id}
                        onClick={() => {
                          setVsNotice(null)
                          onSwapVsCompetitors()
                        }}
                        title="Intercambiar competidor 1 y competidor 2"
                      >
                        <Icon name="rotate" size={12} /> Intercambiar
                      </button>
                    </div>

                    <div
                      className={`wins-stack vs-drop-slot ${dragOverSide === 'right' ? 'is-drag-over' : ''} ${dragInvalidSide === 'right' ? 'is-invalid-drop' : ''}`}
                      onDragOver={(e) => handleVsDragOver(e, 'right')}
                      onDragLeave={() => {
                        setDragOverSide((s) => (s === 'right' ? null : s))
                        setDragInvalidSide((s) => (s === 'right' ? null : s))
                      }}
                      onDrop={(e) => handleVsDrop(e, 'right')}
                    >
                      <span className="vs-slot-label">
                        {dragInvalidSide === 'right'
                          ? 'No puede enfrentarse consigo mismo'
                          : dragOverSide === 'right'
                            ? 'Soltar aquí · Competidor 2'
                            : 'Competidor 2'}
                      </span>
                      {vsRight ? (
                        <>
                          <button
                            type="button"
                            draggable
                            onDragStart={(e) => handleVsDragStart(e, vsRight.id, 'right')}
                            onDragEnd={handleVsDragEnd}
                            disabled={!isActive}
                            className="person-adjust vs-draggable-card"
                            onClick={() => onAdjust(vsRight)}
                            title={
                              isActive
                                ? 'Clic para ajustar puntos · arrastra al otro lado para intercambiar'
                                : 'Activa VS para ajustar puntos'
                            }
                          >
                            <WidgetPerson
                              person={vsRight}
                              rank={vsMetrics.leader === 'right' ? 1 : 2}
                              giftCatalog={state.giftCatalog}
                            />
                          </button>
                          <button
                            type="button"
                            className={`trigger-icon-pill ${iconActivationCounts[vsRight.id] ? 'is-activated' : ''}`}
                            onClick={() => setPickingGiftFor(vsRight)}
                            title={`Cambiar icono activador de ${vsRight.name} (actual: ${vsRight.gift})`}
                          >
                            <GiftBadgeIcon
                              name={vsRight.gift}
                              iconUrl={resolveGiftIconUrl(
                                vsRight.gift,
                                state.giftCatalog,
                                vsRight.giftIconUrl,
                                undefined,
                                remoteGifts,
                              )}
                              size={18}
                            />
                            <span>Activador: {vsRight.gift}</span>
                            {iconActivationCounts[vsRight.id] ? (
                              <em>⚡ {iconActivationCounts[vsRight.id]}</em>
                            ) : (
                              <small>Cambiar</small>
                            )}
                          </button>
                          <div className="vs-auto-wins-pill" title="Las victorias se cuentan automáticamente al cerrar cada duelo">
                            <Icon name="trophy" size={12} />
                            <strong>
                              {vsRight.wins} {vsRight.wins === 1 ? 'win' : 'wins'}
                            </strong>
                            <span>
                              · {Math.floor(vsRight.wins / Math.max(1, cfg.extraLifeWinsThreshold))} vida extra
                            </span>
                          </div>
                        </>
                      ) : (
                        <div className="vs-empty-slot">
                          <Icon name="users" size={20} />
                          <strong>Falta oponente</strong>
                          <small>Agrega al menos 2 participantes activos</small>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="split-score">
                    <span style={{ width: `${vsMetrics.leftPercent}%` }} />
                    <i style={{ left: `${vsMetrics.leftPercent}%` }} />
                  </div>

                  <p className="vs-auto-note">
                    Las <strong>wins</strong> se suman automáticamente al terminar el reloj, pulsar{' '}
                    <strong>Finalizar y sumar win</strong> o iniciar una <strong>Revancha</strong>.{' '}
                    Vida extra cada {cfg.extraLifeWinsThreshold} wins.
                  </p>
                </section>

                {/* Bloque 2: Elegir competidores (buscador + arrastre) */}
                <section className="vs-roster-section">
                  <div className="vs-roster-head">
                    <div>
                      <strong>Elige competidores ({filteredVsRoster.length})</strong>
                      <span>Arrastra hacia Competidor 1 o 2, o pulsa los botones «1» / «2»</span>
                    </div>
                    <div className="vs-roster-tools">
                      <div className="search compact">
                        <Icon name="search" size={14} />
                        <input
                          value={vsRosterQuery}
                          onChange={(e) => setVsRosterQuery(e.target.value)}
                          placeholder="Buscar participante…"
                        />
                      </div>
                      <Button icon="gift" onClick={() => setShowAllIconsBrowser(true)}>
                        Iconos activadores
                      </Button>
                    </div>
                  </div>

                  {filteredVsRoster.length === 0 ? (
                    <p className="vs-empty-note">
                      {active.length === 0
                        ? 'No hay participantes activos en esta sala. Agrega al menos 2 en Editar participantes.'
                        : 'No hay coincidencias con tu búsqueda.'}
                    </p>
                  ) : (
                    <div className="vs-roster-pool">
                      {filteredVsRoster.map((p) => {
                        const inLeft = vsLeft?.id === p.id
                        const inRight = vsRight?.id === p.id
                        const giftIconUrl = resolveGiftIconUrl(
                          p.gift,
                          state.giftCatalog,
                          p.giftIconUrl,
                          undefined,
                          remoteGifts,
                        )
                        return (
                          <div
                            key={p.id}
                            draggable
                            onDragStart={(e) => handleVsDragStart(e, p.id, 'roster')}
                            onDragEnd={handleVsDragEnd}
                            className={`vs-drag-chip ${inLeft ? 'is-left' : ''} ${inRight ? 'is-right' : ''}`}
                            title={`Arrastra a ${p.name} hacia Competidor 1 o Competidor 2`}
                          >
                            <Avatar person={p} size={30} />
                            <div className="vs-drag-chip-meta">
                              <strong>{p.name}</strong>
                              <small>
                                {p.score.toLocaleString('es-CO')} pts · {p.wins}w
                              </small>
                            </div>
                            <button
                              type="button"
                              className={`trigger-icon-chip ${iconActivationCounts[p.id] ? 'is-activated' : ''}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                setPickingGiftFor(p)
                              }}
                              title={`Icono activador: ${p.gift} — clic para cambiar`}
                            >
                              <GiftBadgeIcon name={p.gift} iconUrl={giftIconUrl} size={18} />
                            </button>
                            <div className="vs-chip-side-btns">
                              <button
                                type="button"
                                className={inLeft ? 'active' : ''}
                                disabled={inRight}
                                onClick={() => assignVsWithValidation('left', p.id, 'roster')}
                                title={
                                  inRight
                                    ? 'Ya está en Competidor 2'
                                    : `Colocar a ${p.name} en Competidor 1`
                                }
                              >
                                1
                              </button>
                              <button
                                type="button"
                                className={inRight ? 'active' : ''}
                                disabled={inLeft}
                                onClick={() => assignVsWithValidation('right', p.id, 'roster')}
                                title={
                                  inLeft
                                    ? 'Ya está en Competidor 1'
                                    : `Colocar a ${p.name} en Competidor 2`
                                }
                              >
                                2
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {vsNotice && (
                    <div className="vs-self-warning" role="alert">
                      <Icon name="warning" size={14} />
                      <span>{vsNotice}</span>
                    </div>
                  )}
                </section>

                <DonorIconActivationsStrip
                  items={iconActivationsList.filter(
                    (item) => item.participantId === vsLeft?.id || item.participantId === vsRight?.id,
                  )}
                  isActive={isActive}
                  onClear={onClearDonorIconActivation}
                />

                <GameControls
                  event="VS"
                  isActive={isActive}
                  status={timer.status}
                  mech={mech}
                  onTimerControl={onTimerControl}
                  onResetEventScores={onResetEventScores}
                  onToggleFog={onToggleFog}
                  onToggleFreeze={onToggleFreeze}
                  onActivateMultiplier={onActivateMultiplier}
                />

                <LiveGiftsMiniPanel
                  state={state}
                  modeLabel="VS"
                  isActive={isActive}
                  priorityParticipantIds={[vsLeft?.id, vsRight?.id].filter(
                    (id): id is number => Boolean(id),
                  )}
                  remoteGifts={remoteGifts}
                  onAssignGift={onAssignGift}
                  onAutoAssignRoomGifts={onAutoAssignRoomGifts}
                  onLinkAllFromDonor={onLinkAllFromDonor}
                  onRemoveDonorRule={onRemoveDonorRule}
                />
              </div>
            )
          })()}

          {mode === 'Multi PK' && (() => {
            const multiPk = resolveMultiPkParticipants({
              participants: active,
              multiPk: state.multiPk,
            })
            const assignedSorted = [...multiPk.assigned].sort(
              (a, b) => b.score - a.score || a.id - b.id,
            )
            const assignedTotal = assignedSorted.reduce((sum, p) => sum + p.score, 0)
            const assignToFirstFreeSlot = (participantId: number) => {
              if (multiPk.slots.some((s) => s?.id === participantId)) return
              const freeIdx = multiPk.slots.findIndex((s) => !s)
              if (freeIdx !== -1) {
                onSetMultiPkSlot(freeIdx, participantId)
              } else {
                onSetMultiPkSlot(multiPk.slotsCount - 1, participantId)
              }
            }

            return (
            <div className="multipk-studio">
              {/* 1. Cabecera: reloj, ronda y apariencia */}
              <div className="multipk-top-card">
                <div className="round-timer-group">
                  <EditableTimer
                    label={`RONDA ${timer.round}`}
                    timer={timer}
                    variant="small"
                    onUpdateSeconds={(sec, alsoDef) => onUpdateTimerSeconds('Multi PK', sec, alsoDef)}
                    onSaveDefaultDuration={(dur) => onUpdateDefaultDuration('Multi PK', dur)}
                  />
                  <div className="round-stepper">
                    <button type="button" onClick={() => onChangeRound('Multi PK', -1)}>
                      − Ronda
                    </button>
                    <button type="button" onClick={() => onChangeRound('Multi PK', 1)}>
                      + Ronda
                    </button>
                  </div>
                </div>
                <div className="appearance-picker">
                  <span>Apariencia</span>
                  {(['Coronas', 'Minimalista', 'Cristal'] as WidgetStyle[]).map((style) => (
                    <button
                      type="button"
                      key={style}
                      className={obsCfg.style === style ? 'active' : ''}
                      onClick={() => onSetWidgetStyle('Multi PK', style)}
                    >
                      {style}
                    </button>
                  ))}
                </div>
              </div>

              {/* 2. Bloque de configuración de puestos + pool arrastrable */}
              <section className="multipk-section-card">
                <div className="multipk-section-head">
                  <div className="multipk-section-title">
                    <span className="multipk-step-badge">1</span>
                    <div>
                      <strong>Configura los puestos y elige quién compite</strong>
                      <small>
                        {multiPk.assigned.length} de {multiPk.slotsCount} puestos ocupados · arrastra o pulsa +
                      </small>
                    </div>
                  </div>

                  <div className="multipk-config-controls">
                    <div className="multipk-presets" aria-label="Cantidad rápida">
                      {[2, 3, 4, 6, 8].map((preset) => (
                        <button
                          type="button"
                          key={preset}
                          className={multiPk.slotsCount === preset ? 'active' : ''}
                          onClick={() => onSetMultiPkCount(preset)}
                          title={`Competir con ${preset} participantes`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>

                    <div className="multipk-count-stepper">
                      <button
                        type="button"
                        onClick={() => onSetMultiPkCount(multiPk.slotsCount - 1)}
                        disabled={multiPk.slotsCount <= 2}
                        title="Reducir cantidad de participantes"
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min={2}
                        max={12}
                        value={multiPk.slotsCount}
                        aria-label="Cantidad de participantes en Multi PK"
                        onChange={(e) => {
                          const val = Number(e.target.value)
                          if (Number.isFinite(val) && val >= 2 && val <= 12) {
                            onSetMultiPkCount(val)
                          }
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => onSetMultiPkCount(multiPk.slotsCount + 1)}
                        disabled={multiPk.slotsCount >= 12}
                        title="Aumentar cantidad de participantes"
                      >
                        +
                      </button>
                    </div>

                    <Button onClick={onFillMultiPkSlots} disabled={active.length === 0}>
                      Llenar
                    </Button>
                    <Button onClick={onClearMultiPkSlots} disabled={multiPk.assigned.length === 0}>
                      Limpiar
                    </Button>
                    <Button icon="gift" onClick={() => setShowAllIconsBrowser(true)}>
                      Iconos
                    </Button>
                  </div>
                </div>

                {active.length === 0 ? (
                  <p className="vs-empty-note" style={{ marginTop: 10 }}>
                    No hay participantes activos en esta sala. Habilita cuentas en Editar participantes.
                  </p>
                ) : (
                  <div className="multipk-roster-pool">
                    {active.map((p) => {
                      const slotIdx = multiPk.slots.findIndex((s) => s?.id === p.id)
                      const isAssigned = slotIdx !== -1
                      return (
                        <div
                          key={p.id}
                          draggable
                          onDragStart={(e) => {
                            multiPkDragRef.current = { participantId: p.id, fromSlot: isAssigned ? slotIdx : null }
                            e.dataTransfer.effectAllowed = 'move'
                            e.dataTransfer.setData('text/plain', String(p.id))
                          }}
                          onDragEnd={() => {
                            multiPkDragRef.current = null
                            setMultiPkDragOverSlot(null)
                          }}
                          className={`multipk-roster-chip ${isAssigned ? 'is-assigned' : ''}`}
                          title={
                            isAssigned
                              ? `${p.name} está en Puesto ${slotIdx + 1} · arrastra a otro puesto para intercambiar`
                              : `Arrastra a ${p.name} hacia un puesto o pulsa +`
                          }
                        >
                          <Avatar person={p} size={28} />
                          <div className="multipk-roster-chip-meta">
                            <strong>{p.name}</strong>
                            <small>{p.score.toLocaleString('es-CO')} pts</small>
                          </div>
                          <button
                            type="button"
                            className={`trigger-icon-chip ${iconActivationCounts[p.id] ? 'is-activated' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              setPickingGiftFor(p)
                            }}
                            title={`Icono activador: ${p.gift} — clic para cambiar`}
                          >
                            <GiftBadgeIcon
                              name={p.gift}
                              iconUrl={resolveGiftIconUrl(
                                p.gift,
                                state.giftCatalog,
                                p.giftIconUrl,
                                undefined,
                                remoteGifts,
                              )}
                              size={16}
                            />
                          </button>
                          {isAssigned ? (
                            <button
                              type="button"
                              className="multipk-chip-btn is-active"
                              onClick={() => onSetMultiPkSlot(slotIdx, 0)}
                              title={`Quitar a ${p.name} del puesto ${slotIdx + 1}`}
                            >
                              P{slotIdx + 1} ×
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="multipk-chip-btn"
                              onClick={() => assignToFirstFreeSlot(p.id)}
                              title={`Colocar a ${p.name} en el siguiente puesto libre`}
                            >
                              +
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              {/* 3. Cuadrícula ordenada de puestos en juego */}
              <section className="multipk-section-card">
                <div className="multipk-section-head">
                  <div className="multipk-section-title">
                    <span className="multipk-step-badge">2</span>
                    <div>
                      <strong>Puestos en competencia</strong>
                      <small>Clic en una tarjeta para ajustar puntos · arrastra entre puestos para intercambiar</small>
                    </div>
                  </div>
                  <span className="multipk-total-pill">
                    Total ronda: <strong>{assignedTotal.toLocaleString('es-CO')} pts</strong>
                  </span>
                </div>

                <div
                  className={`multipk-slots-grid ${
                    multiPk.slotsCount <= 2
                      ? 'cols-2'
                      : multiPk.slotsCount === 3
                        ? 'cols-3'
                        : multiPk.slotsCount === 4
                          ? 'cols-2'
                          : 'cols-auto'
                  }`}
                >
                  {multiPk.slots.map((person, slotIdx) => {
                    const isOver = multiPkDragOverSlot === slotIdx
                    const rankPos = person
                      ? assignedSorted.findIndex((p) => p.id === person.id) + 1
                      : 0
                    const isLeader = Boolean(person && person.score > 0 && rankPos === 1)
                    const accentColors = ['#fe2c55', '#06b6d4', '#f59e0b', '#7c3aed', '#10b981', '#2563eb']
                    const accent = accentColors[slotIdx % accentColors.length]
                    return (
                      <div
                        key={slotIdx}
                        style={{ '--slot-accent': accent } as React.CSSProperties}
                        className={`multipk-slot-card ${isOver ? 'is-drag-over' : ''} ${person ? 'is-filled' : 'is-empty'} ${isLeader ? 'is-leader' : ''}`}
                        onDragOver={(e) => {
                          e.preventDefault()
                          e.dataTransfer.dropEffect = 'move'
                          setMultiPkDragOverSlot(slotIdx)
                        }}
                        onDragLeave={() => {
                          setMultiPkDragOverSlot((curr) => (curr === slotIdx ? null : curr))
                        }}
                        onDrop={(e) => {
                          e.preventDefault()
                          setMultiPkDragOverSlot(null)
                          const payload = multiPkDragRef.current
                          const fallbackId = Number(e.dataTransfer.getData('text/plain'))
                          const draggedId = payload?.participantId || fallbackId
                          multiPkDragRef.current = null
                          if (draggedId > 0) {
                            onSetMultiPkSlot(slotIdx, draggedId)
                          }
                        }}
                      >
                        <div className="multipk-slot-head">
                          <span className="multipk-slot-tag">
                            <i style={{ background: accent }} />
                            {isOver ? `Soltar · P${slotIdx + 1}` : `Puesto ${slotIdx + 1}`}
                            {isLeader && <em className="multipk-leader-pill">LÍDER</em>}
                          </span>
                          {person && (
                            <button
                              type="button"
                              className="multipk-slot-remove"
                              onClick={() => onSetMultiPkSlot(slotIdx, 0)}
                              title={`Quitar a ${person.name} del puesto ${slotIdx + 1}`}
                            >
                              ×
                            </button>
                          )}
                        </div>

                        {person ? (
                          <>
                            <button
                              type="button"
                              draggable
                              onDragStart={(e) => {
                                multiPkDragRef.current = { participantId: person.id, fromSlot: slotIdx }
                                e.dataTransfer.effectAllowed = 'move'
                                e.dataTransfer.setData('text/plain', String(person.id))
                              }}
                              onDragEnd={() => {
                                multiPkDragRef.current = null
                                setMultiPkDragOverSlot(null)
                              }}
                              className="multipk-slot-body"
                              disabled={!isActive}
                              onClick={() => onAdjust(person)}
                              title={
                                isActive
                                  ? 'Clic para ajustar puntos · arrastra para cambiar puesto'
                                  : 'Activa Multi PK para ajustar puntos'
                              }
                            >
                              <Avatar person={person} size={42} />
                              <div className="multipk-slot-info">
                                <strong>{person.name}</strong>
                                <small>{person.user}</small>
                              </div>
                              <div className="multipk-slot-score">
                                <b>{person.score.toLocaleString('es-CO')}</b>
                                <small>pts</small>
                              </div>
                            </button>

                            <button
                              type="button"
                              className={`trigger-icon-pill is-compact ${iconActivationCounts[person.id] ? 'is-activated' : ''}`}
                              onClick={() => setPickingGiftFor(person)}
                              title={`Cambiar icono activador de ${person.name} (actual: ${person.gift})`}
                            >
                              <GiftBadgeIcon
                                name={person.gift}
                                iconUrl={resolveGiftIconUrl(
                                  person.gift,
                                  state.giftCatalog,
                                  person.giftIconUrl,
                                  undefined,
                                  remoteGifts,
                                )}
                                size={15}
                              />
                              <span>{person.gift}</span>
                              {iconActivationCounts[person.id] ? (
                                <em>⚡ {iconActivationCounts[person.id]}</em>
                              ) : (
                                <small>Icono</small>
                              )}
                            </button>

                            <div className="multipk-wins-stepper">
                              <span title="Partidas ganadas">
                                <Icon name="trophy" size={12} /> {person.wins}{' '}
                                {person.wins === 1 ? 'partida' : 'partidas'}
                              </span>
                              <div>
                                <button
                                  type="button"
                                  onClick={() => onAdjustWins(person.id, -1)}
                                  title="Restar 1 partida ganada"
                                >
                                  −
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onAdjustWins(person.id, 1)}
                                  title="Sumar 1 partida ganada"
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          </>
                        ) : (
                          <div className="multipk-slot-empty">
                            <Icon name="users" size={20} />
                            <strong>Arrastra aquí</strong>
                            <small>Puesto disponible</small>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>

                {assignedSorted.length > 0 && (
                  <div className="segmented-score multipk-bar-inline">
                    {assignedSorted.slice(0, 6).map((p, i) => {
                      const widthPct =
                        assignedTotal > 0
                          ? Math.max(8, (p.score / assignedTotal) * 100)
                          : 100 / Math.max(1, Math.min(6, assignedSorted.length))
                      return (
                        <span
                          key={p.id}
                          className={`segment-${i % 6}`}
                          style={{ width: `${widthPct}%` }}
                          title={`${p.name}: ${p.score.toLocaleString('es-CO')} pts`}
                        >
                          {p.name.slice(0, 6)} · {p.score.toLocaleString('es-CO')} pts
                        </span>
                      )
                    })}
                  </div>
                )}

                <DonorIconActivationsStrip
                  items={iconActivationsList.filter((item) =>
                    multiPk.assigned.some((p) => p.id === item.participantId),
                  )}
                  isActive={isActive}
                  onClear={onClearDonorIconActivation}
                />
              </section>

              {/* 4. Controles de ronda y efectos OBS */}
              <GameControls
                event="Multi PK"
                isActive={isActive}
                status={timer.status}
                mech={mech}
                onTimerControl={onTimerControl}
                onResetEventScores={onResetEventScores}
                onToggleFog={onToggleFog}
                onToggleFreeze={onToggleFreeze}
                onActivateMultiplier={onActivateMultiplier}
              />

              {/* 5. Panel de apoyos y sin asignar */}
              <LiveGiftsMiniPanel
                state={state}
                modeLabel="Multi PK"
                isActive={isActive}
                priorityParticipantIds={multiPk.assigned.map((p) => p.id)}
                remoteGifts={remoteGifts}
                onAssignGift={onAssignGift}
                onAutoAssignRoomGifts={onAutoAssignRoomGifts}
                onLinkAllFromDonor={onLinkAllFromDonor}
                onRemoveDonorRule={onRemoveDonorRule}
              />
            </div>
            )
          })()}

          {mode === 'Equipos' && (() => {
            const tq = teamRosterQuery.trim().toLowerCase()
            const filteredTeamRoster = tq
              ? active.filter(
                  (p) => p.name.toLowerCase().includes(tq) || p.user.toLowerCase().includes(tq),
                )
              : active

            const handleTeamDragStart = (e: React.DragEvent, participantId: number) => {
              teamDragParticipantRef.current = participantId
              e.dataTransfer.setData('text/plain', String(participantId))
              e.dataTransfer.effectAllowed = 'move'
            }
            const handleTeamDrop = (e: React.DragEvent, targetTeamId: TeamId) => {
              e.preventDefault()
              const raw = teamDragParticipantRef.current ?? Number(e.dataTransfer.getData('text/plain'))
              teamDragParticipantRef.current = null
              setTeamDragOverId(null)
              if (raw && Number.isFinite(raw)) {
                onAssignTeam(raw, targetTeamId)
              }
            }

            return (
              <div className="teams-studio-stack">
                {/* Paso 1: Marcador global + reloj + cantidad de equipos */}
                <section className="team-top-bar">
                  <div className="team-scorebar">
                    {teamsData.map((t, idx) => {
                      const pct =
                        teamsGrandTotal > 0
                          ? Math.round((t.score / teamsGrandTotal) * 100)
                          : Math.round(100 / teamsData.length)
                      const bg = idx === 0 ? '#db2777' : idx === 1 ? '#2563eb' : '#7c3aed'
                      const shortLabel = t.label.replace(/^Equipo\s+/i, '') || t.label
                      return (
                        <span key={t.id} style={{ width: `${Math.max(15, pct)}%`, background: bg }}>
                          {shortLabel} · {pct}%
                        </span>
                      )
                    })}
                  </div>
                  <EditableTimer
                    label="TIEMPO DE RONDA"
                    timer={timer}
                    variant="small"
                    onUpdateSeconds={(sec, alsoDef) => onUpdateTimerSeconds('Equipos', sec, alsoDef)}
                    onSaveDefaultDuration={(dur) => onUpdateDefaultDuration('Equipos', dur)}
                  />
                </section>

                <div className="team-controls-inline">
                  <span>Equipos activos:</span>
                  <button
                    type="button"
                    className={cfg.teamCount === 2 ? 'active' : ''}
                    onClick={() => onUpdateConfig('Equipos', { teamCount: 2 })}
                  >
                    2 equipos
                  </button>
                  <button
                    type="button"
                    className={cfg.teamCount === 3 ? 'active' : ''}
                    onClick={() => onUpdateConfig('Equipos', { teamCount: 3 })}
                  >
                    3 equipos
                  </button>
                  <small>Arrastra participantes desde la bandeja o entre columnas para armar los equipos aquí mismo</small>
                </div>

                {/* Paso 2: Bandeja de todos los participantes para arrastrar a un equipo */}
                <section className="teams-roster-tray">
                  <div className="teams-roster-head">
                    <div>
                      <strong>Participantes disponibles ({filteredTeamRoster.length})</strong>
                      <span>Arrastra cualquier tarjeta hacia la columna de su equipo</span>
                    </div>
                    <div className="search compact">
                      <Icon name="search" size={14} />
                      <input
                        value={teamRosterQuery}
                        onChange={(e) => setTeamRosterQuery(e.target.value)}
                        placeholder="Buscar participante…"
                      />
                    </div>
                  </div>
                  <div className="teams-roster-chips">
                    {filteredTeamRoster.map((p) => {
                      const currentTeamIdx = teamsData.findIndex((t) => t.id === p.teamId)
                      return (
                        <div
                          key={p.id}
                          draggable
                          onDragStart={(e) => handleTeamDragStart(e, p.id)}
                          onDragEnd={() => {
                            teamDragParticipantRef.current = null
                            setTeamDragOverId(null)
                          }}
                          className={`team-drag-chip team-dot-${currentTeamIdx >= 0 ? currentTeamIdx : 0}`}
                          title={`Arrastra a ${p.name} hacia un equipo`}
                        >
                          <Avatar person={p} size={26} />
                          <div className="team-drag-chip-copy">
                            <strong>{p.name}</strong>
                            <small>{p.score.toLocaleString('es-CO')} pts</small>
                          </div>
                          <i className={`team-origin-dot team-bg-${currentTeamIdx >= 0 ? currentTeamIdx : 0}`} />
                        </div>
                      )
                    })}
                  </div>
                </section>

                {/* Paso 3: Columnas de equipo (zonas Drag & Drop) */}
                <div
                  className="team-grid teams-dnd-grid"
                  style={{ gridTemplateColumns: `repeat(${teamsData.length}, minmax(0, 1fr))` }}
                >
                  {teamsData.map((team, index) => (
                    <div
                      className={`team-card team-${index} ${teamDragOverId === team.id ? 'is-drag-over' : ''}`}
                      key={team.id}
                      onDragOver={(e) => {
                        e.preventDefault()
                        e.dataTransfer.dropEffect = 'move'
                        if (teamDragOverId !== team.id) setTeamDragOverId(team.id)
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          setTeamDragOverId((curr) => (curr === team.id ? null : curr))
                        }
                      }}
                      onDrop={(e) => handleTeamDrop(e, team.id)}
                    >
                      <h3 className="team-card-header">
                        <Icon name="shield" size={14} />
                        <input
                          className="team-name-input"
                          value={cfg.teamNames?.[team.id] ?? team.label}
                          placeholder={DEFAULT_TEAM_NAMES[team.id]}
                          aria-label={`Nombre del grupo ${index + 1}`}
                          onChange={(e) =>
                            onUpdateConfig('Equipos', {
                              teamNames: {
                                ...teamNames,
                                [team.id]: e.target.value,
                              },
                            })
                          }
                          onBlur={(e) => {
                            if (!e.target.value.trim()) {
                              onUpdateConfig('Equipos', {
                                teamNames: {
                                  ...teamNames,
                                  [team.id]: DEFAULT_TEAM_NAMES[team.id],
                                },
                              })
                            }
                          }}
                        />
                        <span className="team-member-count">{team.members.length}</span>
                        <b>{team.score.toLocaleString('es-CO')} pts</b>
                      </h3>

                      <div className="team-drop-hint">
                        {teamDragOverId === team.id
                          ? `Soltar aquí para unir a ${team.label}`
                          : `${team.wins} wins acumuladas · Arrastra aquí`}
                      </div>

                      <div className="team-members-list">
                        {team.members.length === 0 ? (
                          <div className="team-empty-drop">
                            <Icon name="users" size={18} />
                            <span>Suelta participantes aquí</span>
                          </div>
                        ) : (
                          team.members.map((p) => (
                            <div
                              className="team-member-box is-draggable"
                              key={p.id}
                              draggable
                              onDragStart={(e) => handleTeamDragStart(e, p.id)}
                              onDragEnd={() => {
                                teamDragParticipantRef.current = null
                                setTeamDragOverId(null)
                              }}
                            >
                              <button
                                type="button"
                                className="person-adjust"
                                onClick={() => onAdjust(p)}
                                title={`Clic para ajustar puntos · arrastra a otro equipo`}
                              >
                                <WidgetPerson person={p} />
                              </button>
                              <div className="team-member-actions">
                                <button
                                  type="button"
                                  className={`trigger-icon-chip ${iconActivationCounts[p.id] ? 'is-activated' : ''}`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setPickingGiftFor(p)
                                  }}
                                  title={`Icono activador: ${p.gift} — clic para cambiar`}
                                >
                                  <GiftBadgeIcon
                                    name={p.gift}
                                    iconUrl={resolveGiftIconUrl(
                                      p.gift,
                                      state.giftCatalog,
                                      p.giftIconUrl,
                                      undefined,
                                      remoteGifts,
                                    )}
                                    size={18}
                                  />
                                </button>
                                <div className="team-quick-move">
                                  {teamsData.map((dest, destIdx) => (
                                    <button
                                      key={dest.id}
                                      type="button"
                                      disabled={dest.id === team.id}
                                      className={`team-move-pill team-bg-${destIdx} ${dest.id === team.id ? 'is-here' : ''}`}
                                      onClick={() => onAssignTeam(p.id, dest.id)}
                                      title={`Mover a ${dest.label}`}
                                    >
                                      {(dest.label.replace(/^Equipo\s+/i, '') || dest.label).slice(0, 1).toUpperCase()}
                                    </button>
                                  ))}
                                </div>
                                <span className="team-member-wins-auto">
                                  {p.wins} {p.wins === 1 ? 'win' : 'wins'}
                                </span>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <GameControls
                  event="Equipos"
                  isActive={isActive}
                  status={timer.status}
                  mech={mech}
                  onTimerControl={onTimerControl}
                  onResetEventScores={onResetEventScores}
                  onToggleFog={onToggleFog}
                  onToggleFreeze={onToggleFreeze}
                  onActivateMultiplier={onActivateMultiplier}
                />
              </div>
            )
          })()}

          {mode === 'Metas' && (() => {
            const isCollecting = isActive && !state.collectionPaused && (timer.status === 'running' || timer.status === 'finished')
            const goalWon = goalProgress.completed || goalProgress.isFevertime
            const goalMissed = timer.status === 'finished' && !goalWon
            const q = goalRosterQuery.trim().toLowerCase()
            const filteredRoster = q
              ? active.filter(
                  (p) =>
                    p.name.toLowerCase().includes(q) ||
                    p.user.toLowerCase().includes(q),
                )
              : active

            return (
              <div className="goal-studio">
                {/* Paso 1: Modo y objetivo */}
                <section className="goal-studio-card">
                  <div className="goal-step-head">
                    <div className="goal-step-title">
                      <span className="goal-step-badge">1</span>
                      <div>
                        <strong>Configura el tipo y valor de la meta</strong>
                        <small>El reloj es fijo y la meta inicia en 0 pts al pulsar Iniciar</small>
                      </div>
                    </div>
                    <div className="appearance-picker">
                      <span>Estilo OBS</span>
                      {(['Coronas', 'Minimalista', 'Cristal'] as WidgetStyle[]).map((style) => (
                        <button
                          type="button"
                          key={style}
                          className={obsCfg.style === style ? 'active' : ''}
                          onClick={() => onSetWidgetStyle('Metas', style)}
                        >
                          {style}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="goal-mode">
                    <button
                      type="button"
                      className={state.goals.mode === 'libre' ? 'active' : ''}
                      onClick={() => onUpdateGoals({ mode: 'libre' })}
                    >
                      Libre · 5k / 7k / 10k / 25k
                    </button>
                    <button
                      type="button"
                      className={state.goals.mode === 'escenario' ? 'active' : ''}
                      onClick={() => onUpdateGoals({ mode: 'escenario' })}
                    >
                      Escenario · Lv1 → Lv2 → Lv3 → Fevertime ∞
                    </button>
                  </div>

                  {state.goals.mode === 'libre' ? (
                    <div className="goal-presets-bar">
                      {[5000, 7000, 10000, 25000].map((val) => (
                        <button
                          type="button"
                          key={val}
                          className={state.goals.libreTarget === val ? 'active' : ''}
                          onClick={() => {
                            onUpdateGoals({ libreTarget: val })
                            setCustomGoalInput(String(val))
                          }}
                        >
                          {(val / 1000).toFixed(0)}k
                        </button>
                      ))}
                      <div className="custom-goal-input">
                        <input
                          type="number"
                          min={100}
                          value={customGoalInput}
                          onChange={(e) => setCustomGoalInput(e.target.value)}
                          placeholder="Meta manual"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const parsed = Math.max(100, Number(customGoalInput) || 5000)
                            onUpdateGoals({ libreTarget: parsed })
                          }}
                        >
                          Fijar meta
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="goal-scenario-levels" aria-label="Metas por nivel">
                        {([0, 1, 2] as const).map((idx) => {
                          const lv1 = Math.max(100, cfg.scenarioLevels[0] || 1000)
                          const lv2 = Math.max(100, cfg.scenarioLevels[1] || 2000)
                          const lv3 = Math.max(100, cfg.scenarioLevels[2] || 5000)
                          const cumulative =
                            idx === 0 ? lv1 : idx === 1 ? lv1 + lv2 : lv1 + lv2 + lv3
                          const isCurrent = state.goals.scenarioLevel === idx + 1
                          const isDone = state.goals.scenarioLevel > idx + 1
                          return (
                            <label
                              key={idx}
                              className={`goal-level-field ${isCurrent ? 'is-current' : ''} ${isDone ? 'is-done' : ''}`}
                            >
                              <span>
                                LV{idx + 1} · acum. {cumulative.toLocaleString('es-CO')}
                              </span>
                              <input
                                type="number"
                                min={100}
                                step={100}
                                value={cfg.scenarioLevels[idx]}
                                onChange={(e) => {
                                  const nextVal = Math.max(100, Number(e.target.value) || 100)
                                  const nextLevels: [number, number, number] = [
                                    ...cfg.scenarioLevels,
                                  ] as [number, number, number]
                                  nextLevels[idx] = nextVal
                                  onUpdateConfig('Metas', { scenarioLevels: nextLevels })
                                }}
                              />
                            </label>
                          )
                        })}
                      </div>

                      <div className="goal-extra-time">
                        <span>Tiempo extra al completar nivel:</span>
                        {[15, 30, 60].map((sec) => (
                          <button
                            type="button"
                            key={sec}
                            className={cfg.extraTimeSeconds === sec ? 'active' : ''}
                            onClick={() => onUpdateConfig('Metas', { extraTimeSeconds: sec })}
                          >
                            +{sec}s
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </section>

                {/* Paso 2: Representante en turno + progreso y reloj */}
                <section className="goal-studio-card">
                  <div className="goal-step-head">
                    <div className="goal-step-title">
                      <span className="goal-step-badge">2</span>
                      <div>
                        <strong>Representante y progreso en vivo</strong>
                        <small>{active.length} activas · al iniciar, TODOS los regalos van para ella (sin icono activador)</small>
                      </div>
                    </div>
                    <span
                      className={`goal-status-chip ${
                        state.collectionPaused
                          ? 'is-paused'
                          : goalWon
                            ? 'is-won'
                            : goalMissed
                              ? 'is-missed'
                              : isCollecting
                                ? 'is-collecting'
                                : 'is-waiting'
                      }`}
                    >
                      {state.collectionPaused
                        ? 'Recolección detenida'
                        : !isActive
                          ? 'Vista previa'
                          : goalWon
                            ? goalProgress.isFevertime
                              ? 'Fevertime ∞'
                              : 'Meta alcanzada'
                            : goalMissed
                              ? 'No alcanzada · suma'
                              : timer.status === 'running'
                                ? 'Recolectando'
                                : timer.status === 'paused'
                                  ? 'En pausa'
                                  : 'En espera · 0 pts'}
                    </span>
                  </div>

                  <div
                    className={`goal-collection-banner ${
                      state.collectionPaused
                        ? 'is-paused'
                        : isCollecting
                          ? goalMissed
                            ? 'is-missed'
                            : 'is-collecting'
                          : 'is-waiting'
                    }`}
                    role="status"
                  >
                    <Icon
                      name={
                        state.collectionPaused
                          ? 'pause'
                          : isCollecting
                            ? goalMissed
                              ? 'warning'
                              : 'zap'
                            : 'clock'
                      }
                      size={13}
                    />
                    <span>
                      {state.collectionPaused
                        ? 'Recolección detenida · la conexión con el LIVE y los puntajes se mantienen intactos.'
                        : !isActive
                          ? 'Vista previa · pulsa Activar competencia y luego Iniciar para recolectar desde 0 pts.'
                          : timer.status === 'finished'
                            ? `Tiempo finalizado · sigue recaudando para ${goalRep?.name ?? 'la representante'} hasta que cambies de participante o reinicies.`
                            : timer.status === 'running'
                              ? `Recolectando TODOS los regalos del LIVE para ${goalRep?.name ?? 'la representante'} (sin importar el icono activador).`
                              : timer.status === 'paused'
                                ? 'Meta en pausa · no se acumulan regalos hasta reanudar.'
                                : 'En espera · el puntaje arranca en 0 pts al pulsar Iniciar.'}
                    </span>
                  </div>

                  <div className="goal-layout">
                    <div
                      className={`goal-person goal-drop-zone ${goalDragOver ? 'is-drag-over' : ''} ${goalWon ? 'is-won' : ''} ${goalMissed ? 'is-missed' : ''}`}
                      onDragOver={(e) => {
                        e.preventDefault()
                        e.dataTransfer.dropEffect = 'move'
                        setGoalDragOver(true)
                      }}
                      onDragLeave={() => setGoalDragOver(false)}
                      onDrop={(e) => {
                        e.preventDefault()
                        setGoalDragOver(false)
                        let droppedId = goalDragParticipantRef.current
                        if (!droppedId) {
                          const raw = Number(e.dataTransfer.getData('text/plain'))
                          if (Number.isFinite(raw) && raw > 0) droppedId = raw
                        }
                        goalDragParticipantRef.current = null
                        if (droppedId) {
                          onUpdateGoals({ representativeId: droppedId })
                        }
                      }}
                    >
                      <span>{goalDragOver ? 'SOLTAR AQUÍ' : 'REPRESENTANTE'}</span>
                      {goalRep && (
                        <button
                          type="button"
                          className="person-adjust"
                          disabled={!isActive}
                          onClick={() => onAdjust(goalRep)}
                          title={
                            isActive
                              ? `Clic para ajustar puntos de ${goalRep.name}`
                              : 'Activa Metas para ajustar puntos'
                          }
                        >
                          <Avatar person={goalRep} size={82} />
                        </button>
                      )}
                      <select
                        aria-label="Seleccionar representante de Metas"
                        className="goal-rep-select"
                        value={goalRep?.id ?? ''}
                        disabled={active.length === 0}
                        onChange={(e) => onUpdateGoals({ representativeId: Number(e.target.value) })}
                      >
                        {active.length === 0 && <option value="">Sin participantes</option>}
                        {active.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <b>{(goalRep?.score ?? 0).toLocaleString('es-CO')} pts</b>
                      <small className="goal-all-gifts-note">
                        Recibe todos los regalos al iniciar
                      </small>
                      {goalRep && (
                        <button
                          type="button"
                          className={`goal-eliminate-btn ${goalRep.eliminatedFromGoals ? 'is-restore' : ''} ${goalMissed && !goalRep.eliminatedFromGoals ? 'is-suggested' : ''}`}
                          onClick={() => onToggleGoalEliminated(goalRep.id)}
                          title="Oculta en la tabla y overlay de Activaciones sin dar de baja ni borrar sus puntos para el final"
                        >
                          <Icon name={goalRep.eliminatedFromGoals ? 'rotate' : 'x'} size={12} />
                          {goalRep.eliminatedFromGoals
                            ? 'Restaurar en Activaciones'
                            : 'Eliminar de Activaciones'}
                        </button>
                      )}
                    </div>

                    <div className="goal-main">
                      <EditableTimer
                        label={`${goalProgress.label} · TIEMPO RESTANTE`}
                        timer={timer}
                        variant="horizontal"
                        onUpdateSeconds={(sec, alsoDef) => onUpdateTimerSeconds('Metas', sec, alsoDef)}
                        onSaveDefaultDuration={(dur) => onUpdateDefaultDuration('Metas', dur)}
                      />

                      <div className="goal-copy">
                        <span>
                          {state.goals.mode === 'escenario'
                            ? `Meta progresiva · +${cfg.extraTimeSeconds}s al completar`
                            : 'Meta libre directa'}
                        </span>
                        <strong>
                          {(goalRep?.score ?? 0).toLocaleString('es-CO')} /{' '}
                          {goalProgress.target.toLocaleString('es-CO')} pts ({goalProgress.percent}%)
                        </strong>
                      </div>

                      <div className={`thick-progress ${goalWon ? 'is-won' : ''} ${goalMissed ? 'is-missed' : ''}`}>
                        <span style={{ width: `${goalProgress.percent}%` }} />
                      </div>

                      <div className="boost-row">
                        <button type="button" disabled={!isActive} onClick={() => onActivateMultiplier('Metas')}>
                          x{mech.multiplierFactor} · {mech.multiplierTargetGifts} regalos
                        </button>
                        {state.goals.mode === 'escenario' && state.goals.scenarioLevel > 1 && (
                          <button type="button" disabled={!isActive} onClick={onRewindGoalLevel}>
                            − Nivel
                          </button>
                        )}
                        {state.goals.mode === 'escenario' && state.goals.scenarioLevel < 4 && (
                          <button type="button" disabled={!isActive} onClick={onAdvanceGoalLevel}>
                            Completar nivel (+{cfg.extraTimeSeconds}s)
                          </button>
                        )}
                        <span>{goalProgress.nextLabel}</span>
                      </div>

                      <div className={`goal-result ${goalWon ? 'is-won' : ''} ${goalMissed ? 'is-missed' : ''}`}>
                        <span>TOP MVP</span>
                        <span className="goal-result-icon" aria-hidden="true">
                          <Icon name="crown" size={14} />
                        </span>
                        <strong>
                          {topMvp.donor} · {topMvp.points.toLocaleString('es-CO')} pts
                        </strong>
                        <b>
                          {goalProgress.isFevertime
                            ? 'FEVER ∞'
                            : goalProgress.completed
                              ? 'WIN'
                              : goalMissed
                                ? 'NO ALCANZÓ'
                                : `${goalProgress.percent}%`}
                        </b>
                      </div>
                    </div>
                  </div>

                  {/* Selector compacto con buscador para cambiar de representante rápido */}
                  <div className="goal-picker-bar">
                    <div className="search compact">
                      <Icon name="search" size={14} />
                      <input
                        value={goalRosterQuery}
                        onChange={(e) => setGoalRosterQuery(e.target.value)}
                        placeholder="Buscar y cambiar representante…"
                        aria-label="Buscar participante para Metas"
                      />
                    </div>
                    <small>Cambiar de representante tras finalizar inicia la nueva meta en 0 pts</small>
                  </div>

                  {active.length === 0 ? (
                    <p className="vs-empty-note">
                      No hay participantes activos. Habilita participantes para asignarlos a Metas.
                    </p>
                  ) : (
                    <div className="vs-roster-pool">
                      {filteredRoster.length === 0 ? (
                        <p className="vs-empty-note">
                          Ninguna participante coincide con «{goalRosterQuery.trim()}».
                        </p>
                      ) : (
                        filteredRoster.map((p) => {
                          const isRep = goalRep?.id === p.id
                          return (
                            <div
                              key={p.id}
                              draggable
                              onDragStart={(e) => {
                                goalDragParticipantRef.current = p.id
                                e.dataTransfer.effectAllowed = 'move'
                                e.dataTransfer.setData('text/plain', String(p.id))
                              }}
                              onDragEnd={() => {
                                goalDragParticipantRef.current = null
                                setGoalDragOver(false)
                              }}
                              className={`vs-drag-chip goal-drag-chip ${isRep ? 'is-left' : ''}`}
                              title={`Arrastrar o hacer clic para asignar a ${p.name} en Metas`}
                            >
                              <button
                                type="button"
                                className="goal-chip-main"
                                onClick={() => onUpdateGoals({ representativeId: p.id })}
                              >
                                <Avatar person={p} size={28} />
                                <div className="vs-drag-chip-meta">
                                  <strong>{p.name}</strong>
                                  <small>{p.score.toLocaleString('es-CO')} pts</small>
                                </div>
                              </button>
                              {isRep && <em className="goal-rep-badge">En turno</em>}
                              {p.eliminatedFromGoals && <em className="goal-elim-tag">Eliminada</em>}
                            </div>
                          )
                        })
                      )}
                    </div>
                  )}
                </section>

                {/* Paso 3: Controles de tiempo y efectos */}
                <section className="goal-studio-card">
                  <div className="goal-step-head">
                    <div className="goal-step-title">
                      <span className="goal-step-badge">3</span>
                      <div>
                        <strong>Controles de tiempo y efectos OBS</strong>
                        <small>Al finalizar el reloj, la representante sigue sumando hasta cambiarla</small>
                      </div>
                    </div>
                  </div>
                  <GameControls
                    event="Metas"
                    isActive={isActive}
                    status={timer.status}
                    mech={mech}
                    onTimerControl={onTimerControl}
                    onResetEventScores={onResetEventScores}
                    onToggleFog={onToggleFog}
                    onToggleFreeze={onToggleFreeze}
                    onActivateMultiplier={onActivateMultiplier}
                  />
                </section>

                {/* Paso 4: Regalos en vivo */}
                <LiveGiftsMiniPanel
                  state={state}
                  modeLabel="Metas"
                  isActive={isActive}
                  priorityParticipantIds={goalRep ? [goalRep.id] : []}
                  remoteGifts={remoteGifts}
                  onAssignGift={onAssignGift}
                  onAutoAssignRoomGifts={onAutoAssignRoomGifts}
                  onLinkAllFromDonor={onLinkAllFromDonor}
                  onRemoveDonorRule={onRemoveDonorRule}
                />
              </div>
            )
          })()}

          {mode === 'Papa Quemada' && (
            <>
              <div className="potato-heading-bar">
                <div className="potato-heading">
                  <span>
                    TURNO ACTUAL · RONDA {state.potato.currentRound} · META AUTOMÁTICA{' '}
                    {state.potato.roundGoal}
                  </span>
                  <strong>
                    {potatoChampion
                      ? `Campeón/a: ${potatoChampion.name}`
                      : `Turno de ${potatoCurrent?.name ?? '—'}`}
                  </strong>
                </div>
                <EditableTimer
                  label="TIEMPO DE TURNO"
                  timer={timer}
                  variant="small"
                  onUpdateSeconds={(sec, alsoDef) =>
                    onUpdateTimerSeconds('Papa Quemada', sec, alsoDef)
                  }
                  onSaveDefaultDuration={(dur) => onUpdateDefaultDuration('Papa Quemada', dur)}
                />
              </div>

              <div className="potato-people">
                {active.slice(0, 10).map((p) => {
                  const isCurrent = potatoCurrent?.id === p.id && !potatoChampion
                  const isEliminated = p.potatoStatus === 'eliminado'
                  return (
                    <div
                      key={p.id}
                      className={`${isCurrent ? 'current' : ''} ${isEliminated ? 'eliminated-card' : ''}`}
                    >
                      {isCurrent && <span className="turn-marker" />}
                      <button
                        type="button"
                        className="person-adjust"
                        onClick={() => onAdjust(p)}
                      >
                        <WidgetPerson person={p} muted={!isCurrent} />
                      </button>
                      <small>
                        {p.potatoStatus === 'eliminado'
                          ? 'ELIMINADO'
                          : p.potatoStatus === 'salvado'
                            ? 'SALVADO'
                            : isCurrent
                              ? 'EN TURNO'
                              : 'EN ESPERA'}
                      </small>
                      {!isEliminated && !potatoChampion && (
                        <button
                          type="button"
                          className="potato-set-turn"
                          onClick={() => onPotatoAction('setTurn', p.id)}
                        >
                          Dar turno
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>

              <div className="potato-goal">
                <div>
                  <span>
                    Ronda {state.potato.currentRound} · siguiente meta{' '}
                    {state.potato.roundGoal + cfg.potatoStepGoal}
                  </span>
                  <strong>
                    {state.potato.turnScore} / {state.potato.roundGoal} pts
                  </strong>
                </div>
                <div className="thick-progress">
                  <span style={{ width: `${potatoPct}%` }} />
                </div>
                <b>{timer.remainingSeconds}s</b>
              </div>

              <div className="players-mini">
                {active.map((p) => (
                  <span
                    key={p.id}
                    className={
                      p.potatoStatus === 'salvado'
                        ? 'saved'
                        : p.potatoStatus === 'eliminado'
                          ? 'eliminated'
                          : ''
                    }
                  >
                    {p.name} ·{' '}
                    {p.potatoStatus === 'salvado'
                      ? 'Salvado'
                      : p.potatoStatus === 'eliminado'
                        ? 'Eliminado'
                        : potatoCurrent?.id === p.id
                          ? 'En juego'
                          : 'En espera'}
                  </span>
                ))}
              </div>

              <div className="champion-preview">
                <Icon name="trophy" />
                <div>
                  <span>{potatoChampion ? 'CAMPEÓN/A DECLARADO' : 'FINAL AUTOMÁTICA'}</span>
                  <strong>
                    {potatoChampion
                      ? `${potatoChampion.name} ganó la partida · MVP: ${topMvp.donor} (${topMvp.points.toLocaleString('es-CO')} pts)`
                      : 'Al quedar uno se mostrará Campeón/a, MVP y reinicio listo'}
                  </strong>
                </div>
              </div>

              {timer.status === 'finished' && (
                <div className="round-finished-banner" role="status">
                  <div>
                    <strong>Tiempo finalizado · Papa Quemada</strong>
                    <span>
                      Todo lo recaudado ya quedó guardado en la tabla de clasificación de Activaciones.
                    </span>
                  </div>
                  <Button
                    tone="primary"
                    icon="rotate"
                    disabled={!isActive}
                    onClick={() => onResetEventScores('Papa Quemada')}
                  >
                    Reiniciar Papa Quemada a 0
                  </Button>
                </div>
              )}

              <div className="control-buttons compact-controls">
                <Button
                  disabled={!isActive}
                  onClick={() =>
                    onTimerControl(
                      'Papa Quemada',
                      timer.status === 'running' ? 'paused' : 'running',
                    )
                  }
                >
                  {timer.status === 'running' ? 'Pausar' : 'Iniciar'}
                </Button>
                <Button
                  disabled={!isActive || Boolean(potatoChampion)}
                  onClick={() => onPotatoAction('save')}
                >
                  Marcar salvado
                </Button>
                <Button
                  tone="primary"
                  disabled={!isActive || Boolean(potatoChampion)}
                  onClick={() => onPotatoAction('next')}
                >
                  Siguiente turno
                </Button>
                <Button
                  tone="danger"
                  disabled={!isActive || Boolean(potatoChampion)}
                  onClick={() => onPotatoAction('eliminate')}
                >
                  Eliminar
                </Button>
                <Button onClick={() => onPotatoAction('reset')}>Nueva partida</Button>
              </div>
            </>
          )}
        </section>

        <aside className="competition-side">
          <section className="panel detail-card">
            <div className="panel-head">
              <div>
                <h2>Detalle de ronda</h2>
                <p>
                  {mode} · Ronda {timer.round}
                </p>
              </div>
              <span className={isActive ? 'live-pill' : 'inactive-pill'}>
                {isActive ? 'EN CURSO' : 'NO ACTIVA'}
              </span>
            </div>
            <div className="detail-stats">
              <div>
                <span>Participantes</span>
                <strong>{active.length}</strong>
              </div>
              <div>
                <span>Regalos</span>
                <strong>{roomEvents.length}</strong>
              </div>
              <div>
                <span>Total</span>
                <strong>{totalScore.toLocaleString('es-CO')} pts</strong>
              </div>
            </div>
          </section>

          <section className="panel ranking-card" aria-label="Tabla de clasificación general en vivo">
            <div className="ranking-card-head">
              <div>
                <span>Clasificación en vivo</span>
                <small>Tabla acumulada · {state.room}</small>
              </div>
              <span className="ranking-card-badge">
                {active.length} {active.length === 1 ? 'activa' : 'activas'}
              </span>
            </div>
            <div className="ranking-card-list">
              {(() => {
                const generalRanking = [...state.participants]
                  .filter((p) => p.active)
                  .sort((a, b) => b.score - a.score || a.id - b.id)

                if (generalRanking.length === 0) {
                  return (
                    <div className="empty-state" style={{ padding: 20 }}>
                      <Icon name="users" size={18} />
                      <strong>Sin participantes activos</strong>
                      <span>Agrega participantes para ver la clasificación.</span>
                    </div>
                  )
                }

                return generalRanking.map((p, i) => {
                  const modeScore = getParticipantEventScore(state, mode, p)
                  return (
                    <button
                      type="button"
                      className="ranking-row"
                      key={p.id}
                      onClick={() => onAdjust(p)}
                      title={`Ajustar puntos de ${p.name}`}
                    >
                      <span className={`place place-${i + 1}`}>{i + 1}</span>
                      <Avatar person={p} size={34} />
                      <div className="ranking-row-copy">
                        <strong>
                          {p.name}
                          {p.eliminatedFromGoals && <em className="goal-elim-tag">Eliminada</em>}
                        </strong>
                        <small>{p.user}</small>
                      </div>
                      <div className="ranking-row-scores">
                        <strong>{p.score.toLocaleString('es-CO')} pts</strong>
                        <small>
                          {mode}: {modeScore.toLocaleString('es-CO')}
                        </small>
                      </div>
                    </button>
                  )
                })
              })()}
            </div>
          </section>
        </aside>
      </div>

      {showOverlayPreview && (
        <div className="modal-backdrop" onMouseDown={() => setShowOverlayPreview(false)}>
          <div
            className="overlay-preview-modal is-wide"
            role="dialog"
            aria-modal="true"
            aria-label={`Vista previa del overlay ${mode} para TikTok Studio`}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="gift-picker-modal-head">
              <div>
                <span>
                  OVERLAY TRANSPARENTE {mode.toUpperCase()} · {state.room}
                </span>
                <h3>Vista previa {mode} para TikTok Studio</h3>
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
                  onClick={() => onToggleFog(mode)}
                >
                  <Icon name="fog" size={13} /> Niebla
                </button>
                <button
                  type="button"
                  className={`mini-mech-btn mech-freeze ${mech.frozen ? 'enabled' : ''}`}
                  disabled={!isActive}
                  onClick={() => onToggleFreeze(mode)}
                >
                  <Icon name="snow" size={13} /> Congelados
                </button>
                <Button
                  tone={mech.multiplierActive ? 'primary' : 'default'}
                  icon="zap"
                  disabled={!isActive}
                  onClick={() => onActivateMultiplier(mode)}
                >
                  {mech.multiplierActive
                    ? `x${mech.multiplierFactor} (${mech.multiplierSecondsLeft}s)`
                    : `x${mech.multiplierFactor}`}
                </Button>
                {mode === 'VS' && (
                  <Button
                    icon="trophy"
                    disabled={!isActive || !cfg.revanchaEnabled}
                    onClick={onVsRematch}
                  >
                    Revancha ({state.vs.revanchasCount})
                  </Button>
                )}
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
              <LivePreviewStage
                room={state.room}
                defaultAspect={mode === 'VS' || mode === 'Multi PK' ? '16:9' : '9:16'}
              >
                <ObsWidgetRenderer
                  event={mode}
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

      {/* Selector de iconos activadores de TikTok reutilizable desde VS y Multi PK */}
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

      {/* Modal reutilizable de historial disponible en VS, Multi PK, Equipos, Metas y Papa Quemada */}
      {showHistoryModal && (
        <HistoryModal
          state={state}
          contextMode={mode}
          onClose={() => setShowHistoryModal(false)}
          onSaveSnapshot={onSaveSnapshot}
          onRestoreSnapshot={onRestoreSnapshot}
          onRestoreParticipantScore={onRestoreParticipantScore}
          onRestoreManyScores={onRestoreManyScores}
        />
      )}
    </>
  )
}

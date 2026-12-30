'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { LivePreviewStage } from '@/components/obs/LivePreviewStage'
import {
  DEFAULT_TEAM_NAMES,
  computeGoalProgress,
  computeTopMvp,
  computeVsMetrics,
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
import { Avatar, Button, EditableTimer, Icon, ObsUrl, WidgetPerson } from './ui'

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
  onUpdateConfig,
  onUpdateGoals,
  onAdvanceGoalLevel,
  onPotatoAction,
  remoteGifts = [],
  onAssignGift,
  onAutoAssignRoomGifts,
  onLinkAllFromDonor,
  onRemoveDonorRule,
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
  onUpdateConfig: (event: EventName, patch: Partial<WowmediaLiveState['configs'][EventName]>) => void
  onUpdateGoals: (patch: Partial<WowmediaLiveState['goals']>) => void
  onAdvanceGoalLevel: () => void
  onPotatoAction: (action: 'next' | 'eliminate' | 'save' | 'reset' | 'setTurn', targetId?: number) => void
  remoteGifts?: TikTokRemoteGift[]
  onAssignGift: (eventId: number, participantId: number) => void
  onAutoAssignRoomGifts: () => void
  onLinkAllFromDonor: (donorHandle: string, participantId: number) => void
  onRemoveDonorRule: (donorKey: string) => void
}) {
  const [customGoalInput, setCustomGoalInput] = useState(String(state.goals.libreTarget))
  const [showOverlayPreview, setShowOverlayPreview] = useState(false)
  const [showHistoryModal, setShowHistoryModal] = useState(false)
  const [simulateTikTokView, setSimulateTikTokView] = useState(false)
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
    if (!showOverlayPreview) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowOverlayPreview(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showOverlayPreview])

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
          {mode === 'VS' && (
            <>
              <EditableTimer
                label={`TIEMPO DE RONDA · RONDA ${timer.round}`}
                timer={timer}
                variant="center"
                onUpdateSeconds={(sec, alsoDef) => onUpdateTimerSeconds('VS', sec, alsoDef)}
                onSaveDefaultDuration={(dur) => onUpdateDefaultDuration('VS', dur)}
              />

              {/* Lista arrastrable de participantes para colocarlos en Competidor 1 o Competidor 2 */}
              <div className="vs-roster-section">
                <div className="vs-roster-head">
                  <strong>Arrastra un participante hacia el bloque VS</strong>
                  <span>También puedes arrastrar entre lados o usar los botones 1 / 2</span>
                </div>

                {active.length === 0 ? (
                  <p className="vs-empty-note">
                    No hay participantes activos en esta sala. Agrega al menos 2 en Editar
                    participantes.
                  </p>
                ) : (
                  <div className="vs-roster-pool">
                    {active.map((p) => {
                      const inLeft = vsLeft?.id === p.id
                      const inRight = vsRight?.id === p.id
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
                            <small>{p.score.toLocaleString('es-CO')} pts</small>
                          </div>
                          <div className="vs-chip-side-btns">
                            <button
                              type="button"
                              className={inLeft ? 'active' : ''}
                              disabled={inRight}
                              onClick={() => assignVsWithValidation('left', p.id, 'roster')}
                              title={
                                inRight
                                  ? 'Ya está en Competidor 2 — no puede enfrentarse consigo mismo'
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
                                  ? 'Ya está en Competidor 1 — no puede enfrentarse consigo mismo'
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
                        <WidgetPerson person={vsLeft} rank={vsMetrics.leader === 'left' ? 1 : 2} />
                      </button>
                      <span>
                        {vsLeft.wins} {vsLeft.wins === 1 ? 'win' : 'wins'} ·{' '}
                        {Math.floor(vsLeft.wins / Math.max(1, cfg.extraLifeWinsThreshold))} vida extra
                      </span>
                      <div className="wins-mini-controls">
                        <button type="button" onClick={() => onAdjustWins(vsLeft.id, -1)}>
                          -1 win
                        </button>
                        <button type="button" onClick={() => onAdjustWins(vsLeft.id, 1)}>
                          +1 win
                        </button>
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
                        <WidgetPerson person={vsRight} rank={vsMetrics.leader === 'right' ? 1 : 2} />
                      </button>
                      <span>
                        {vsRight.wins} {vsRight.wins === 1 ? 'win' : 'wins'} ·{' '}
                        {Math.floor(vsRight.wins / Math.max(1, cfg.extraLifeWinsThreshold))} vida extra
                      </span>
                      <div className="wins-mini-controls">
                        <button type="button" onClick={() => onAdjustWins(vsRight.id, -1)}>
                          -1 win
                        </button>
                        <button type="button" onClick={() => onAdjustWins(vsRight.id, 1)}>
                          +1 win
                        </button>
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

              <div className="revancha-row">
                <Button
                  icon="trophy"
                  disabled={!isActive || !cfg.revanchaEnabled || !vsLeft || !vsRight}
                  onClick={onVsRematch}
                >
                  Revancha ({state.vs.revanchasCount})
                </Button>
                <span>
                  Vida extra al alcanzar {cfg.extraLifeWinsThreshold} wins · clic en cada tarjeta para ajustar puntos
                </span>
              </div>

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
            </>
          )}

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

          {mode === 'Equipos' && (
            <>
              <div className="team-top-bar">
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
              </div>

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
                <small>Edita los nombres de cada grupo arriba o mueve miembros con Cambiar equipo</small>
              </div>

              <div className="team-grid" style={{ gridTemplateColumns: `repeat(${teamsData.length}, 1fr)` }}>
                {teamsData.map((team, index) => (
                  <div className={`team-card team-${index}`} key={team.id}>
                    <h3>
                      <Icon name="shield" size={13} />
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
                      <span>{team.wins} wins</span>
                      <b>{team.score.toLocaleString('es-CO')} pts</b>
                    </h3>
                    <div>
                      {team.members.map((p) => (
                        <div className="team-member-box" key={p.id}>
                          <button
                            type="button"
                            className="person-adjust"
                            onClick={() => onAdjust(p)}
                          >
                            <WidgetPerson person={p} />
                          </button>
                          <div className="team-member-actions">
                            <button type="button" onClick={() => onCycleTeam(p.id)}>
                              Cambiar equipo
                            </button>
                            <button type="button" onClick={() => onAdjustWins(p.id, 1)}>
                              +1 win
                            </button>
                          </div>
                        </div>
                      ))}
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
            </>
          )}

          {mode === 'Metas' && (
            <>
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

              {state.goals.mode === 'libre' && (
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
              )}

              <div className="vs-roster-section goal-roster-section">
                <div className="vs-roster-head">
                  <strong>Arrastra a la participante que le toca hacia Representante</strong>
                  <span>También puedes hacer clic directo sobre una participante para asignarla</span>
                </div>
                {active.length === 0 ? (
                  <p className="vs-empty-note">
                    No hay participantes activos. Habilita participantes para asignarlos a Metas.
                  </p>
                ) : (
                  <div className="vs-roster-pool">
                    {active.map((p) => {
                      const isRep = goalRep?.id === p.id
                      return (
                        <button
                          type="button"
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
                          onClick={() => onUpdateGoals({ representativeId: p.id })}
                          className={`vs-drag-chip goal-drag-chip ${isRep ? 'is-left' : ''}`}
                          title={`Arrastrar o hacer clic para asignar a ${p.name} en Metas`}
                        >
                          <Avatar person={p} size={28} />
                          <div className="vs-drag-chip-meta">
                            <strong>{p.name}</strong>
                            <small>{p.score.toLocaleString('es-CO')} pts</small>
                          </div>
                          {isRep && <em className="goal-rep-badge">En turno</em>}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              <div className="goal-layout">
                <div
                  className={`goal-person goal-drop-zone ${goalDragOver ? 'is-drag-over' : ''}`}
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
                  <span>{goalDragOver ? 'SOLTAR PARTICIPANTE AQUÍ' : 'REPRESENTANTE'}</span>
                  {goalRep && (
                    <button
                      type="button"
                      className="person-adjust"
                      onClick={() => onAdjust(goalRep)}
                    >
                      <Avatar person={goalRep} size={82} />
                    </button>
                  )}
                  <select
                    aria-label="Seleccionar representante de Metas"
                    className="goal-rep-select"
                    value={goalRep?.id ?? 1}
                    onChange={(e) => onUpdateGoals({ representativeId: Number(e.target.value) })}
                  >
                    {active.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <b>{(goalRep?.score ?? 0).toLocaleString('es-CO')} pts</b>
                </div>

                <div className="goal-main">
                  <EditableTimer
                    label={`${goalProgress.label} · TIEMPO RESTANTE`}
                    timer={timer}
                    variant="horizontal"
                    onUpdateSeconds={(sec, alsoDef) => onUpdateTimerSeconds('Metas', sec, alsoDef)}
                    onSaveDefaultDuration={(dur) => onUpdateDefaultDuration('Metas', dur)}
                  />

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

                  <div className="goal-copy">
                    <span>
                      {state.goals.mode === 'escenario'
                        ? `Meta progresiva · +${cfg.extraTimeSeconds} s al completar`
                        : 'Meta libre directa'}
                    </span>
                    <strong>
                      {(goalRep?.score ?? 0).toLocaleString('es-CO')} /{' '}
                      {goalProgress.target.toLocaleString('es-CO')} pts ({goalProgress.percent}%)
                    </strong>
                  </div>

                  <div className="thick-progress">
                    <span style={{ width: `${goalProgress.percent}%` }} />
                  </div>

                  <div className="boost-row">
                    <button type="button" disabled={!isActive} onClick={() => onActivateMultiplier('Metas')}>
                      x{mech.multiplierFactor} · {mech.multiplierTargetGifts} regalos
                    </button>
                    {state.goals.mode === 'escenario' && state.goals.scenarioLevel < 4 && (
                      <button type="button" onClick={onAdvanceGoalLevel}>
                        Completar nivel (+{cfg.extraTimeSeconds}s)
                      </button>
                    )}
                    <span>{goalProgress.nextLabel}</span>
                  </div>

                  <div className="goal-result">
                    <span>TOP MVP</span>
                    {goalRep && <Avatar person={goalRep} size={30} />}
                    <strong>
                      {topMvp.donor} · {topMvp.points.toLocaleString('es-CO')} pts
                    </strong>
                    <b>{goalProgress.completed ? 'WIN' : `${goalProgress.percent}%`}</b>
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
            </>
          )}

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
                        <strong>{p.name}</strong>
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

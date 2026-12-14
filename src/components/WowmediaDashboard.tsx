'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { logoutAction } from '@/app/(frontend)/actions'
import {
  EVENT_NAMES,
  TIKTOK_ROOMS,
  createInitialLiveState,
  formatClock,
} from '@/lib/wowmedia-defaults'
import type {
  DashboardUser,
  EventConfigItem,
  EventName,
  GiftCatalogItem,
  ManagedUser,
  ObsWidgetConfig,
  Participant,
  Tab,
  TeamId,
  TimerStatus,
  WidgetStyle,
  WowmediaLiveState,
} from '@/types/wowmedia'
import { ActivationsView } from './dashboard/ActivationsView'
import { CompetitionView } from './dashboard/CompetitionView'
import { ConfigurationView } from './dashboard/ConfigurationView'
import {
  AdjustmentPanel,
  GiftCatalogDrawer,
  ParticipantDrawer,
  RegisterGiftModal,
} from './dashboard/Drawers'
import { ReportsView } from './dashboard/ReportsView'
import { UserView } from './dashboard/UserView'
import { WidgetsView } from './dashboard/WidgetsView'
import { Button, Icon, type IconName } from './dashboard/ui'

const TABS: { name: Tab; icon: IconName }[] = [
  { name: 'En vivo', icon: 'live' },
  { name: 'Configuración', icon: 'settings' },
  { name: 'Widgets OBS', icon: 'monitor' },
  { name: 'Reportes', icon: 'report' },
  { name: 'Usuario', icon: 'users' },
]

/**
 * Panel principal de WOWMEDIA LIVE con persistencia SQLite y sincronización en tiempo real hacia OBS.
 */
export default function WowmediaDashboard({
  user,
  managedUsers,
  initialState,
}: {
  user: DashboardUser
  managedUsers: ManagedUser[]
  initialState: WowmediaLiveState
}) {
  const router = useRouter()
  const [isLoggingOut, startLogout] = useTransition()
  const [tab, setTab] = useState<Tab>('En vivo')
  const [state, setState] = useState<WowmediaLiveState>(initialState)
  const [pendingEvent, setPendingEvent] = useState<EventName | null>(null)
  const [adjusting, setAdjusting] = useState<Participant | null>(null)
  const [editingParticipants, setEditingParticipants] = useState(false)
  const [editingCatalog, setEditingCatalog] = useState(false)
  const [registeringGift, setRegisteringGift] = useState(false)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [syncStatus, setSyncStatus] = useState<'saved' | 'saving' | 'error'>('saved')

  const isFirstRender = useRef(true)
  const lastSavedJson = useRef(JSON.stringify(initialState))
  const channelRef = useRef<BroadcastChannel | null>(null)

  const visibleTabs = useMemo(
    () => TABS.filter((t) => user.role === 'administrador' || t.name !== 'Reportes'),
    [user.role],
  )

  const selectedActive = state.selectedEvent === state.activeEvent

  function showToast(msg: string) {
    setToastMessage(msg)
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr))
    }, 2800)
  }

  // Inicializar BroadcastChannel para reflejo inmediato en ventanas OBS locales
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel('wowmedia-live')
    channelRef.current = channel
    return () => {
      channel.close()
      channelRef.current = null
    }
  }, [])

  // Emitir BroadcastChannel al instante y guardar cambios en SQLite con debounce
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false
      return
    }

    channelRef.current?.postMessage({ state })

    const serialized = JSON.stringify(state)
    if (serialized === lastSavedJson.current) return

    setSyncStatus('saving')
    const timeout = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/wowmedia/state', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state }),
        })
        if (!res.ok) {
          setSyncStatus('error')
          return
        }
        lastSavedJson.current = serialized
        setSyncStatus('saved')
      } catch {
        setSyncStatus('error')
      }
    }, 550)

    return () => window.clearTimeout(timeout)
  }, [state])

  // Reloj de sesión y temporizadores en vivo (1 segundo)
  useEffect(() => {
    const interval = window.setInterval(() => {
      setState((prev) => {
        const activeEv = prev.activeEvent
        const activeTimer = prev.timers[activeEv]
        const activeMech = prev.mechanics[activeEv]

        const shouldTickSession = prev.connected
        const shouldTickTimer = activeTimer.status === 'running' && activeTimer.remainingSeconds > 0
        const shouldTickMult = activeMech.multiplierActive && activeMech.multiplierSecondsLeft > 0

        if (!shouldTickSession && !shouldTickTimer && !shouldTickMult) {
          return prev
        }

        let nextTimer = activeTimer
        if (shouldTickTimer) {
          const nextRem = Math.max(0, activeTimer.remainingSeconds - 1)
          nextTimer = {
            ...activeTimer,
            remainingSeconds: nextRem,
            status: nextRem === 0 ? 'finished' : 'running',
          }
        }

        let nextMech = activeMech
        if (shouldTickMult) {
          const nextLeft = Math.max(0, activeMech.multiplierSecondsLeft - 1)
          nextMech = {
            ...activeMech,
            multiplierSecondsLeft: nextLeft,
            multiplierActive: nextLeft > 0,
          }
        }

        return {
          ...prev,
          sessionSeconds: shouldTickSession ? prev.sessionSeconds + 1 : prev.sessionSeconds,
          timers: shouldTickTimer ? { ...prev.timers, [activeEv]: nextTimer } : prev.timers,
          mechanics: shouldTickMult ? { ...prev.mechanics, [activeEv]: nextMech } : prev.mechanics,
        }
      })
    }, 1000)

    return () => window.clearInterval(interval)
  }, [])

  function checkAndAdvanceGoalLevel(prev: WowmediaLiveState, nextParticipants: Participant[]): WowmediaLiveState {
    if (prev.goals.mode !== 'escenario' || prev.goals.scenarioLevel >= 4) {
      return { ...prev, participants: nextParticipants }
    }
    const rep = nextParticipants.find((p) => p.id === prev.goals.representativeId) ?? nextParticipants[0]
    if (!rep) return { ...prev, participants: nextParticipants }

    const [lv1, lv2, lv3] = prev.configs.Metas.scenarioLevels
    const thresholds = [lv1, lv1 + lv2, lv1 + lv2 + lv3]
    let level = prev.goals.scenarioLevel
    let extraAdded = 0

    while (level <= 3 && rep.score >= thresholds[level - 1]) {
      level = (level + 1) as 1 | 2 | 3 | 4
      extraAdded += prev.configs.Metas.extraTimeSeconds
    }

    if (level === prev.goals.scenarioLevel) {
      return { ...prev, participants: nextParticipants }
    }

    const prevTimer = prev.timers.Metas
    return {
      ...prev,
      participants: nextParticipants,
      goals: {
        ...prev.goals,
        scenarioLevel: level,
        extraTimeAddedSeconds: prev.goals.extraTimeAddedSeconds + extraAdded,
      },
      timers: {
        ...prev.timers,
        Metas: {
          ...prevTimer,
          remainingSeconds: prevTimer.remainingSeconds + extraAdded,
        },
      },
    }
  }

  function handleAdjustParticipantScore(delta: number, _reason: string) {
    if (!adjusting) return
    const targetId = adjusting.id

    setState((prev) => {
      const nextParticipants = prev.participants.map((p) =>
        p.id === targetId ? { ...p, score: Math.max(0, p.score + delta) } : p,
      )
      const isPotatoCurrent =
        prev.activeEvent === 'Papa Quemada' && prev.potato.currentTurnParticipantId === targetId
      const nextTurnScore = isPotatoCurrent
        ? Math.max(0, prev.potato.turnScore + delta)
        : prev.potato.turnScore

      const updated = checkAndAdvanceGoalLevel(prev, nextParticipants)
      return {
        ...updated,
        totalEventsCount: prev.totalEventsCount + 1,
        potato: {
          ...updated.potato,
          turnScore: nextTurnScore,
        },
      }
    })

    setAdjusting(null)
  }

  function handleToggleParticipant(id: number) {
    setState((prev) => ({
      ...prev,
      participants: prev.participants.map((p) =>
        p.id === id ? { ...p, active: !p.active } : p,
      ),
    }))
  }

  function handleAddParticipant(userHandle: string, customName?: string, teamId: TeamId = 'rosa') {
    const cleanHandle = userHandle.trim().startsWith('@')
      ? userHandle.trim()
      : `@${userHandle.trim()}`
    if (cleanHandle.length < 2) return

    setState((prev) => {
      const existing = prev.participants.find(
        (p) => p.user.toLowerCase() === cleanHandle.toLowerCase(),
      )
      if (existing) {
        return {
          ...prev,
          participants: prev.participants.map((p) =>
            p.id === existing.id ? { ...p, active: true, name: customName || p.name } : p,
          ),
        }
      }

      const id = Math.max(0, ...prev.participants.map((p) => p.id)) + 1
      const derivedName =
        customName?.trim() ||
        cleanHandle
          .slice(1)
          .replace(/[._-]+/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase()) ||
        `Talento ${id}`

      return {
        ...prev,
        participants: [
          ...prev.participants,
          {
            id,
            name: derivedName,
            user: cleanHandle,
            gift: prev.giftCatalog[0]?.name ?? 'Rosa',
            score: 0,
            active: true,
            wins: 0,
            teamId,
            potatoStatus: 'espera',
          },
        ],
      }
    })
    showToast(`Participante ${cleanHandle} agregado sin detener la recolección.`)
  }

  function handleUpdateParticipant(id: number, patch: Partial<Participant>) {
    setState((prev) => ({
      ...prev,
      participants: prev.participants.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }))
  }

  function handleRemoveParticipant(id: number) {
    setState((prev) => ({
      ...prev,
      participants: prev.participants.filter((p) => p.id !== id),
      giftEvents: prev.giftEvents.map((g) =>
        g.participantId === id ? { ...g, participantId: 0 } : g,
      ),
    }))
  }

  function handleAssignGift(eventId: number, nextParticipantId: number) {
    setState((prev) => {
      const currentEvent = prev.giftEvents.find((e) => e.id === eventId)
      if (!currentEvent || currentEvent.participantId === nextParticipantId) return prev

      const activeMech = prev.mechanics[prev.activeEvent]
      const factor = activeMech.multiplierActive ? activeMech.multiplierFactor : 1
      const deltaPoints = currentEvent.points * factor

      const nextParticipants = prev.participants.map((p) => {
        if (p.id === currentEvent.participantId) {
          return { ...p, score: Math.max(0, p.score - currentEvent.points) }
        }
        if (p.id === nextParticipantId) {
          return {
            ...p,
            score: p.score + deltaPoints,
            gift: currentEvent.gift,
          }
        }
        return p
      })

      const nextEvents = prev.giftEvents.map((e) =>
        e.id === eventId ? { ...e, participantId: nextParticipantId } : e,
      )

      const updated = checkAndAdvanceGoalLevel(prev, nextParticipants)
      return {
        ...updated,
        giftEvents: nextEvents,
        mechanics: {
          ...prev.mechanics,
          [prev.activeEvent]: {
            ...activeMech,
            multiplierGiftProgress:
              nextParticipantId > 0
                ? activeMech.multiplierGiftProgress + 1
                : activeMech.multiplierGiftProgress,
          },
        },
      }
    })
  }

  function handleCreateGiftEvent(payload: { donor: string; giftId: number; participantId: number }) {
    setState((prev) => {
      const giftItem = prev.giftCatalog.find((g) => g.id === payload.giftId) ?? prev.giftCatalog[0]
      if (!giftItem) return prev

      const now = new Date()
      const timeStr = [now.getHours(), now.getMinutes(), now.getSeconds()]
        .map((n) => String(n).padStart(2, '0'))
        .join(':')

      const nextEventId = Math.max(0, ...prev.giftEvents.map((g) => g.id)) + 1
      const mech = prev.mechanics[prev.activeEvent]
      const effectivePoints = mech.multiplierActive
        ? giftItem.points * mech.multiplierFactor
        : giftItem.points

      const nextParticipants =
        payload.participantId > 0
          ? prev.participants.map((p) =>
              p.id === payload.participantId
                ? { ...p, score: p.score + effectivePoints, gift: giftItem.name }
                : p,
            )
          : prev.participants

      const updated = checkAndAdvanceGoalLevel(prev, nextParticipants)

      return {
        ...updated,
        totalEventsCount: prev.totalEventsCount + 1,
        giftEvents: [
          {
            id: nextEventId,
            donor: payload.donor,
            gift: giftItem.name,
            points: effectivePoints,
            time: timeStr,
            participantId: payload.participantId,
            room: prev.room,
          },
          ...prev.giftEvents,
        ],
        mechanics: {
          ...prev.mechanics,
          [prev.activeEvent]: {
            ...mech,
            multiplierGiftProgress: mech.multiplierGiftProgress + 1,
          },
        },
        potato:
          prev.activeEvent === 'Papa Quemada' &&
          payload.participantId === prev.potato.currentTurnParticipantId
            ? { ...prev.potato, turnScore: prev.potato.turnScore + effectivePoints }
            : prev.potato,
      }
    })
  }

  function handleUpdateTimerSeconds(
    event: EventName,
    nextRemaining: number,
    alsoUpdateDefault = false,
  ) {
    setState((prev) => {
      const curr = prev.timers[event]
      const nextDuration = alsoUpdateDefault ? nextRemaining : curr.durationSeconds
      return {
        ...prev,
        timers: {
          ...prev.timers,
          [event]: {
            ...curr,
            remainingSeconds: nextRemaining,
            durationSeconds: nextDuration,
            status: nextRemaining > 0 && curr.status === 'finished' ? 'paused' : curr.status,
          },
        },
        configs: alsoUpdateDefault
          ? {
              ...prev.configs,
              [event]: { ...prev.configs[event], durationSeconds: nextRemaining },
            }
          : prev.configs,
      }
    })
    showToast(`Tiempo de ${event} actualizado a ${formatClock(nextRemaining)}.`)
  }

  function handleUpdateDefaultDuration(event: EventName, nextDuration: number) {
    setState((prev) => {
      const currTimer = prev.timers[event]
      return {
        ...prev,
        configs: {
          ...prev.configs,
          [event]: { ...prev.configs[event], durationSeconds: nextDuration },
        },
        timers: {
          ...prev.timers,
          [event]: {
            ...currTimer,
            durationSeconds: nextDuration,
            remainingSeconds:
              currTimer.status === 'idle' || currTimer.status === 'finished'
                ? nextDuration
                : currTimer.remainingSeconds,
          },
        },
      }
    })
  }

  function handleTimerControl(event: EventName, action: TimerStatus) {
    setState((prev) => {
      const curr = prev.timers[event]
      const cfgDur = prev.configs[event].durationSeconds

      if (action === 'idle') {
        return {
          ...prev,
          timers: {
            ...prev.timers,
            [event]: { ...curr, status: 'idle', remainingSeconds: cfgDur },
          },
        }
      }

      if (action === 'finished') {
        const activePlayers = prev.participants
          .filter((p) => p.active)
          .sort((a, b) => b.score - a.score)
        const totalDiamonds = activePlayers.reduce((sum, p) => sum + p.score, 0)
        const topWinner = activePlayers[0]?.name ?? 'Sin ganadora'
        const newSession = {
          id: `ses-${Date.now()}`,
          dateLabel: 'Hoy, en vivo',
          room: prev.room,
          mode: event,
          durationLabel: formatClock(Math.max(1, cfgDur - curr.remainingSeconds), true),
          diamonds: totalDiamonds,
          winner: topWinner,
          status: 'Completada' as const,
          unassignedCount: prev.giftEvents.filter((g) => g.participantId === 0).length,
        }
        return {
          ...prev,
          timers: {
            ...prev.timers,
            [event]: { ...curr, status: 'finished' },
          },
          sessions: [newSession, ...prev.sessions.slice(0, 19)],
        }
      }

      const nextRem =
        action === 'running' && curr.remainingSeconds === 0 ? cfgDur : curr.remainingSeconds
      return {
        ...prev,
        timers: {
          ...prev.timers,
          [event]: { ...curr, status: action, remainingSeconds: nextRem },
        },
      }
    })
  }

  function handleChangeRound(event: EventName, delta: number) {
    setState((prev) => ({
      ...prev,
      timers: {
        ...prev.timers,
        [event]: {
          ...prev.timers[event],
          round: Math.max(1, prev.timers[event].round + delta),
        },
      },
    }))
  }

  function handleToggleFog(event: EventName) {
    setState((prev) => ({
      ...prev,
      mechanics: {
        ...prev.mechanics,
        [event]: {
          ...prev.mechanics[event],
          fog: !prev.mechanics[event].fog,
        },
      },
    }))
  }

  function handleToggleFreeze(event: EventName) {
    setState((prev) => {
      const curr = prev.mechanics[event]
      const nextFrozen = !curr.frozen
      const snapshot = nextFrozen
        ? Object.fromEntries(prev.participants.map((p) => [p.id, p.score]))
        : {}

      return {
        ...prev,
        mechanics: {
          ...prev.mechanics,
          [event]: {
            ...curr,
            frozen: nextFrozen,
            frozenScores: snapshot,
          },
        },
      }
    })
  }

  function handleActivateMultiplier(event: EventName) {
    setState((prev) => {
      const curr = prev.mechanics[event]
      return {
        ...prev,
        mechanics: {
          ...prev.mechanics,
          [event]: {
            ...curr,
            multiplierActive: true,
            multiplierSecondsLeft: 10,
          },
        },
      }
    })
  }

  function handleSetVsCompetitor(side: 'left' | 'right', participantId: number) {
    setState((prev) => ({
      ...prev,
      vs: {
        ...prev.vs,
        [side === 'left' ? 'leftParticipantId' : 'rightParticipantId']: participantId,
      },
    }))
  }

  function handleAdjustWins(participantId: number, delta: number) {
    setState((prev) => ({
      ...prev,
      participants: prev.participants.map((p) =>
        p.id === participantId ? { ...p, wins: Math.max(0, p.wins + delta) } : p,
      ),
    }))
  }

  function handleVsRematch() {
    setState((prev) => ({
      ...prev,
      vs: {
        ...prev.vs,
        revanchasCount: prev.vs.revanchasCount + 1,
      },
      timers: {
        ...prev.timers,
        VS: {
          ...prev.timers.VS,
          remainingSeconds: prev.configs.VS.durationSeconds,
          status: 'running',
          round: prev.timers.VS.round + 1,
        },
      },
    }))
    showToast('Revancha iniciada y temporizador restablecido.')
  }

  function handleSetWidgetStyle(event: EventName, style: WidgetStyle) {
    setState((prev) => ({
      ...prev,
      obsWidgets: {
        ...prev.obsWidgets,
        [event]: { ...prev.obsWidgets[event], style },
      },
    }))
  }

  function handleCycleTeam(participantId: number) {
    const order: TeamId[] = ['rosa', 'azul', 'morado']
    setState((prev) => {
      const maxTeams = prev.configs.Equipos.teamCount
      const allowed = order.slice(0, maxTeams)
      return {
        ...prev,
        participants: prev.participants.map((p) => {
          if (p.id !== participantId) return p
          const idx = allowed.indexOf(p.teamId)
          const nextTeam = allowed[(idx + 1) % allowed.length]
          return { ...p, teamId: nextTeam }
        }),
      }
    })
  }

  function handleUpdateConfig(event: EventName, patch: Partial<EventConfigItem>) {
    setState((prev) => {
      const updatedConfig = { ...prev.configs[event], ...patch }
      const updatedMech = {
        ...prev.mechanics[event],
        multiplierTargetGifts:
          patch.multiplierGiftThreshold ?? prev.mechanics[event].multiplierTargetGifts,
      }
      return {
        ...prev,
        configs: { ...prev.configs, [event]: updatedConfig },
        mechanics: { ...prev.mechanics, [event]: updatedMech },
      }
    })
  }

  function handleUpdateGoals(patch: Partial<WowmediaLiveState['goals']>) {
    setState((prev) => ({
      ...prev,
      goals: { ...prev.goals, ...patch },
    }))
  }

  function handleAdvanceGoalLevel() {
    setState((prev) => {
      if (prev.goals.scenarioLevel >= 4) return prev
      const nextLevel = (prev.goals.scenarioLevel + 1) as 1 | 2 | 3 | 4
      const extra = prev.configs.Metas.extraTimeSeconds
      const currTimer = prev.timers.Metas
      return {
        ...prev,
        goals: {
          ...prev.goals,
          scenarioLevel: nextLevel,
          extraTimeAddedSeconds: prev.goals.extraTimeAddedSeconds + extra,
        },
        timers: {
          ...prev.timers,
          Metas: {
            ...currTimer,
            remainingSeconds: currTimer.remainingSeconds + extra,
          },
        },
      }
    })
    showToast('Nivel completado: se sumó el tiempo extra configurado.')
  }

  function handlePotatoAction(
    action: 'next' | 'eliminate' | 'save' | 'reset' | 'setTurn',
    targetId?: number,
  ) {
    setState((prev) => {
      const active = prev.participants.filter((p) => p.active)
      const playable = active.filter((p) => p.potatoStatus !== 'eliminado')
      const turnDuration = prev.configs['Papa Quemada'].durationSeconds

      if (action === 'reset') {
        const firstId = active[0]?.id ?? 1
        return {
          ...prev,
          participants: prev.participants.map((p) =>
            p.active
              ? { ...p, potatoStatus: p.id === firstId ? 'turno' : 'espera' }
              : p,
          ),
          potato: {
            currentTurnParticipantId: firstId,
            currentRound: 1,
            roundGoal: prev.configs['Papa Quemada'].potatoStepGoal,
            turnScore: 0,
            championParticipantId: null,
          },
          timers: {
            ...prev.timers,
            'Papa Quemada': {
              ...prev.timers['Papa Quemada'],
              remainingSeconds: turnDuration,
              status: 'running',
              round: 1,
            },
          },
        }
      }

      if (action === 'setTurn' && targetId) {
        return {
          ...prev,
          participants: prev.participants.map((p) =>
            p.id === targetId
              ? { ...p, potatoStatus: 'turno' }
              : p.potatoStatus === 'turno'
                ? { ...p, potatoStatus: 'espera' }
                : p,
          ),
          potato: { ...prev.potato, currentTurnParticipantId: targetId, turnScore: 0 },
          timers: {
            ...prev.timers,
            'Papa Quemada': {
              ...prev.timers['Papa Quemada'],
              remainingSeconds: turnDuration,
            },
          },
        }
      }

      const currentIdx = playable.findIndex((p) => p.id === prev.potato.currentTurnParticipantId)
      const currentPlayer = playable[currentIdx] ?? playable[0]
      if (!currentPlayer) return prev

      const nextParticipants = prev.participants.map((p) => {
        if (p.id !== currentPlayer.id) return p
        if (action === 'eliminate') return { ...p, potatoStatus: 'eliminado' as const }
        if (action === 'save') return { ...p, potatoStatus: 'salvado' as const }
        return { ...p, potatoStatus: 'espera' as const }
      })

      const remainingPlayable = nextParticipants.filter(
        (p) => p.active && p.potatoStatus !== 'eliminado',
      )

      if (remainingPlayable.length === 1) {
        const winner = remainingPlayable[0]
        return {
          ...prev,
          participants: nextParticipants.map((p) =>
            p.id === winner.id ? { ...p, wins: p.wins + 1, potatoStatus: 'salvado' } : p,
          ),
          potato: {
            ...prev.potato,
            championParticipantId: winner.id,
          },
          timers: {
            ...prev.timers,
            'Papa Quemada': { ...prev.timers['Papa Quemada'], status: 'finished' },
          },
        }
      }

      const nextCandidate =
        remainingPlayable[(Math.max(0, currentIdx) + (action === 'eliminate' ? 0 : 1)) % remainingPlayable.length] ??
        remainingPlayable[0]

      const nextRound =
        action === 'next' && currentIdx === playable.length - 1
          ? prev.potato.currentRound + 1
          : prev.potato.currentRound
      const nextGoal =
        nextRound > prev.potato.currentRound
          ? prev.potato.roundGoal + prev.configs['Papa Quemada'].potatoStepGoal
          : prev.potato.roundGoal

      return {
        ...prev,
        participants: nextParticipants.map((p) =>
          p.id === nextCandidate.id ? { ...p, potatoStatus: 'turno' } : p,
        ),
        potato: {
          ...prev.potato,
          currentTurnParticipantId: nextCandidate.id,
          currentRound: nextRound,
          roundGoal: nextGoal,
          turnScore: 0,
        },
        timers: {
          ...prev.timers,
          'Papa Quemada': {
            ...prev.timers['Papa Quemada'],
            remainingSeconds: turnDuration,
            round: nextRound,
          },
        },
      }
    })
  }

  function handleApplyToAll(sourceEvent: EventName) {
    setState((prev) => {
      const source = prev.configs[sourceEvent]
      const updatedConfigs = { ...prev.configs }
      for (const name of EVENT_NAMES) {
        updatedConfigs[name] = {
          ...prev.configs[name],
          tapTapEnabled: source.tapTapEnabled,
          tapTapLikesPerPoint: source.tapTapLikesPerPoint,
          tapTapPointsValue: source.tapTapPointsValue,
          cooldownSeconds: source.cooldownSeconds,
          keywords: source.keywords,
          visualEffectMode: source.visualEffectMode,
          manualLiveAdjustments: source.manualLiveAdjustments,
          obsEffectsEnabled: source.obsEffectsEnabled,
        }
      }
      return { ...prev, configs: updatedConfigs }
    })
    showToast(`Reglas, participantes y catálogo de ${sourceEvent} aplicados a todas las dinámicas.`)
  }

  function handleUpdateObsWidget(event: EventName, patch: Partial<ObsWidgetConfig>) {
    setState((prev) => ({
      ...prev,
      obsWidgets: {
        ...prev.obsWidgets,
        [event]: { ...prev.obsWidgets[event], ...patch },
      },
    }))
    showToast(`Ajustes OBS de ${event} guardados.`)
  }

  function handleResetObsWidget(event: EventName) {
    const defaults = createInitialLiveState().obsWidgets[event]
    handleUpdateObsWidget(event, defaults)
  }

  function handleSaveCatalog(nextCatalog: GiftCatalogItem[]) {
    setState((prev) => ({ ...prev, giftCatalog: nextCatalog }))
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button type="button" className="brand" onClick={() => setTab('En vivo')}>
          <span className="brand-mark">W</span>
          <span>WOWMEDIA</span>
          <small>LIVE</small>
        </button>

        <nav>
          {visibleTabs.map((t) => (
            <button
              type="button"
              key={t.name}
              className={tab === t.name ? 'active' : ''}
              onClick={() => setTab(t.name)}
            >
              <Icon name={t.icon} size={17} />
              {t.name}
            </button>
          ))}
        </nav>

        <div className="header-live">
          <i />
          <span>EVENTO ACTIVO</span>
          <strong>
            {state.activeEvent} · {formatClock(state.timers[state.activeEvent].remainingSeconds)}
          </strong>
        </div>

        <button type="button" className="user" onClick={() => setTab('Usuario')}>
          <div className="user-copy">
            <strong>{user.name}</strong>
            <span>{user.role === 'administrador' ? 'Administrador' : 'Operador'}</span>
          </div>
          <div className="user-avatar">
            {user.name
              .split(' ')
              .map((x) => x[0])
              .slice(0, 2)
              .join('')}
          </div>
          <Icon name="chevron" size={14} />
        </button>
      </header>

      <main className="main-content">
        {toastMessage && <div className="sync-success global-toast">{toastMessage}</div>}

        {tab === 'En vivo' && (
          <>
            <div className="modebar">
              <span className="mode-label">Vista de evento</span>
              {EVENT_NAMES.map((name) => (
                <button
                  type="button"
                  key={name}
                  className={`${state.selectedEvent === name ? 'mode-active' : ''} ${
                    state.activeEvent === name ? 'event-running' : ''
                  }`}
                  onClick={() => setState((prev) => ({ ...prev, selectedEvent: name }))}
                >
                  {name}
                  {state.activeEvent === name && <i />}
                </button>
              ))}
              <span className="round-status">
                <i />
                Activo: {state.activeEvent}
              </span>
            </div>

            <div className={`event-context ${selectedActive ? 'is-active' : ''}`}>
              <div>
                <span>{selectedActive ? 'EVENTO ACTIVO' : 'VISTA PREVIA'}</span>
                <strong>
                  {selectedActive
                    ? `${state.selectedEvent} está operando en ${state.room}`
                    : `${state.activeEvent} continúa activo sin interrupción`}
                </strong>
              </div>
              <Button
                tone="primary"
                icon="copy"
                onClick={() => handleApplyToAll(state.selectedEvent)}
              >
                Aplicar a todos
              </Button>
              {!selectedActive && (
                <Button
                  tone="primary"
                  onClick={() => setPendingEvent(state.selectedEvent)}
                >
                  Activar {state.selectedEvent}
                </Button>
              )}
            </div>

            {state.selectedEvent === 'Activaciones' ? (
              <ActivationsView
                state={state}
                isActive={selectedActive}
                onAdjust={setAdjusting}
                onEditParticipants={() => setEditingParticipants(true)}
                onOpenCatalog={() => setEditingCatalog(true)}
                onOpenRegisterGift={() => setRegisteringGift(true)}
                onActivate={() => setPendingEvent('Activaciones')}
                onAssignGift={handleAssignGift}
                onUpdateTimerSeconds={handleUpdateTimerSeconds}
                onUpdateDefaultDuration={handleUpdateDefaultDuration}
                onTimerControl={handleTimerControl}
                onToggleFog={handleToggleFog}
                onToggleFreeze={handleToggleFreeze}
                onActivateMultiplier={handleActivateMultiplier}
              />
            ) : (
              <CompetitionView
                mode={state.selectedEvent}
                state={state}
                isActive={selectedActive}
                onActivate={() => setPendingEvent(state.selectedEvent)}
                onAdjust={setAdjusting}
                onEditParticipants={() => setEditingParticipants(true)}
                onUpdateTimerSeconds={handleUpdateTimerSeconds}
                onUpdateDefaultDuration={handleUpdateDefaultDuration}
                onTimerControl={handleTimerControl}
                onChangeRound={handleChangeRound}
                onToggleFog={handleToggleFog}
                onToggleFreeze={handleToggleFreeze}
                onActivateMultiplier={handleActivateMultiplier}
                onSetVsCompetitor={handleSetVsCompetitor}
                onAdjustWins={handleAdjustWins}
                onVsRematch={handleVsRematch}
                onSetWidgetStyle={handleSetWidgetStyle}
                onCycleTeam={handleCycleTeam}
                onUpdateConfig={handleUpdateConfig}
                onUpdateGoals={handleUpdateGoals}
                onAdvanceGoalLevel={handleAdvanceGoalLevel}
                onPotatoAction={handlePotatoAction}
              />
            )}
          </>
        )}

        {tab === 'Configuración' && (
          <ConfigurationView
            state={state}
            onEditParticipants={() => setEditingParticipants(true)}
            onOpenCatalog={() => setEditingCatalog(true)}
            onAddParticipant={(handle) => handleAddParticipant(handle)}
            onUpdateParticipant={handleUpdateParticipant}
            onToggleParticipant={handleToggleParticipant}
            onUpdateConfig={handleUpdateConfig}
            onUpdateDefaultDuration={handleUpdateDefaultDuration}
            onApplyToAll={handleApplyToAll}
          />
        )}

        {tab === 'Widgets OBS' && (
          <WidgetsView
            state={state}
            onUpdateObsWidget={handleUpdateObsWidget}
            onResetObsWidget={handleResetObsWidget}
          />
        )}

        {tab === 'Reportes' && user.role === 'administrador' && <ReportsView state={state} />}

        {tab === 'Usuario' && (
          <UserView
            user={user}
            managedUsers={managedUsers}
            onLogout={() =>
              startLogout(async () => {
                await logoutAction()
                router.refresh()
              })
            }
            isLoggingOut={isLoggingOut}
          />
        )}
      </main>

      <footer className="connectionbar">
        <div className="room-select">
          <span>Sala</span>
          <div>
            <span className="room-avatar">{state.room.slice(1, 2).toUpperCase() || 'W'}</span>
            <input
              aria-label="Usuario de TikTok de la sala"
              list="tiktok-rooms"
              value={state.room}
              onChange={(e) =>
                setState((prev) => ({
                  ...prev,
                  room: e.target.value.startsWith('@') ? e.target.value : `@${e.target.value}`,
                }))
              }
            />
            <Icon name="search" size={14} />
          </div>
          <datalist id="tiktok-rooms">
            {TIKTOK_ROOMS.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </div>

        <span className="divider" />

        <Button
          tone={state.connected ? 'default' : 'primary'}
          onClick={() => setState((prev) => ({ ...prev, connected: true }))}
        >
          {state.connected ? 'Reconectar' : 'Conectar'}
        </Button>

        <div className={`connection-status ${state.connected ? 'connected' : ''}`}>
          <i />
          {state.connected ? 'Conectado · Ruta 2' : 'Sin conexión'}
        </div>

        <span className={`sync-pill ${syncStatus}`}>
          {syncStatus === 'saving'
            ? 'Guardando…'
            : syncStatus === 'error'
              ? 'Error al guardar'
              : 'Guardado en SQLite'}
        </span>

        <div className="session-time">
          <span>Tiempo de sesión</span>
          <strong>{formatClock(state.sessionSeconds, true)}</strong>
        </div>

        <div className="live-data">
          <span>EVENTOS</span>
          <strong>{state.totalEventsCount}</strong>
        </div>

        <Button
          tone="danger"
          disabled={!state.connected}
          onClick={() => setState((prev) => ({ ...prev, connected: false }))}
        >
          Detener recolección
        </Button>
      </footer>

      {pendingEvent && (
        <div className="modal-backdrop">
          <section className="confirm-modal" role="dialog" aria-modal="true">
            <span className="confirm-icon">
              <Icon name="live" />
            </span>
            <h2>¿Reemplazar el evento activo?</h2>
            <p>
              <strong>{state.activeEvent}</strong> continuará recolectando hasta confirmar. Al activar{' '}
              <strong>{pendingEvent}</strong>, participantes y puntos se conservarán.
            </p>
            <div>
              <Button onClick={() => setPendingEvent(null)}>Cancelar</Button>
              <Button
                tone="primary"
                onClick={() => {
                  setState((prev) => ({
                    ...prev,
                    activeEvent: pendingEvent,
                    selectedEvent: pendingEvent,
                  }))
                  setPendingEvent(null)
                }}
              >
                Reemplazar y activar
              </Button>
            </div>
          </section>
        </div>
      )}

      {adjusting && (
        <AdjustmentPanel
          participant={state.participants.find((p) => p.id === adjusting.id) || adjusting}
          multiplierActive={state.mechanics[state.activeEvent].multiplierActive}
          multiplierFactor={state.mechanics[state.activeEvent].multiplierFactor}
          onClose={() => setAdjusting(null)}
          onApply={handleAdjustParticipantScore}
        />
      )}

      {editingParticipants && (
        <ParticipantDrawer
          participants={state.participants}
          onClose={() => setEditingParticipants(false)}
          onToggle={handleToggleParticipant}
          onAdd={handleAddParticipant}
          onUpdateParticipant={handleUpdateParticipant}
          onRemove={handleRemoveParticipant}
        />
      )}

      {editingCatalog && (
        <GiftCatalogDrawer
          catalog={state.giftCatalog}
          onClose={() => setEditingCatalog(false)}
          onSaveCatalog={handleSaveCatalog}
        />
      )}

      {registeringGift && (
        <RegisterGiftModal
          catalog={state.giftCatalog}
          participants={state.participants}
          onClose={() => setRegisteringGift(false)}
          onCreate={handleCreateGiftEvent}
        />
      )}
    </div>
  )
}

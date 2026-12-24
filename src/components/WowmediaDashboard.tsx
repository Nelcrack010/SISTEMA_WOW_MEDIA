'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { logoutAction } from '@/app/(frontend)/actions'
import {
  EVENT_NAMES,
  appendCollectionHistory,
  buildParticipantBreakdown,
  createInitialLiveState,
  createInitialRooms,
  formatClock,
  pickSimulatedGiftSample,
} from '@/lib/wowmedia-defaults'
import type {
  DashboardUser,
  EventConfigItem,
  EventName,
  GiftCatalogItem,
  ManagedUser,
  ObsWidgetConfig,
  Participant,
  RoomInfo,
  Tab,
  TeamId,
  TikTokRemoteGift,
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
  RoomManagerDrawer,
} from './dashboard/Drawers'
import { ReportsView } from './dashboard/ReportsView'
import { HistoryView } from './dashboard/HistoryView'
import { UserView } from './dashboard/UserView'
import { WidgetsView } from './dashboard/WidgetsView'
import { TikTokConnector } from './dashboard/TikTokConnector'
import { Button, Icon, normalizeGiftKey, type IconName } from './dashboard/ui'

const TABS: { name: Tab; icon: IconName }[] = [
  { name: 'En vivo', icon: 'live' },
  { name: 'Historial', icon: 'history' },
  { name: 'Configuración', icon: 'settings' },
  { name: 'Widgets OBS', icon: 'monitor' },
  { name: 'Reportes', icon: 'report' },
  { name: 'Usuario', icon: 'users' },
]

const EVENT_ICONS: Record<EventName, IconName> = {
  Activaciones: 'sparkles',
  VS: 'zap',
  'Multi PK': 'users',
  Equipos: 'trophy',
  Metas: 'report',
  'Papa Quemada': 'clock',
}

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
  const [sessionSeconds, setSessionSeconds] = useState(initialState.sessionSeconds)
  const [pendingEvent, setPendingEvent] = useState<EventName | null>(null)
  const [adjusting, setAdjusting] = useState<Participant | null>(null)
  const [editingParticipants, setEditingParticipants] = useState(false)
  const [editingCatalog, setEditingCatalog] = useState(false)
  const [registeringGift, setRegisteringGift] = useState(false)
  const [managingRooms, setManagingRooms] = useState(false)
  const [syncingParticipantId, setSyncingParticipantId] = useState<number | null>(null)
  const [syncingAllParticipants, setSyncingAllParticipants] = useState(false)
  const [syncingRoomId, setSyncingRoomId] = useState<string | null>(null)
  const [syncingAllRooms, setSyncingAllRooms] = useState(false)
  const [remoteGifts, setRemoteGifts] = useState<TikTokRemoteGift[]>([])
  const [loadingRemoteGifts, setLoadingRemoteGifts] = useState(false)
  const [flashParticipantId, setFlashParticipantId] = useState<number | null>(null)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [syncStatus, setSyncStatus] = useState<'saved' | 'saving' | 'error'>('saved')
  const [simConfig, setSimConfig] = useState<{
    active: boolean
    speed: 'normal' | 'fast'
    mode: 'direct' | 'mixed'
    sentCount: number
  }>({
    active: false,
    speed: 'normal',
    mode: 'mixed',
    sentCount: 0,
  })

  function syncRoomMembers(
    roomsList: RoomInfo[] | undefined,
    roomHandle: string,
    currentParticipants: Participant[],
  ): RoomInfo[] {
    const base =
      roomsList && roomsList.length > 0 ? roomsList : createInitialRooms(currentParticipants)
    const id = roomHandle.trim().toLowerCase()
    const exists = base.some((r) => r.id.toLowerCase() === id)
    if (exists) {
      return base.map((r) =>
        r.id.toLowerCase() === id ? { ...r, participants: currentParticipants } : r,
      )
    }
    return [
      ...base,
      {
        id,
        handle: roomHandle,
        name: roomHandle.replace(/^@+/, ''),
        tiktokUrl: `https://www.tiktok.com/${roomHandle}`,
        participants: currentParticipants,
      },
    ]
  }

  /**
   * Genera una huella estable del estado persistible ignorando contadores que avanzan cada segundo.
   */
  function buildSyncFingerprint(s: WowmediaLiveState): string {
    const ev = s.activeEvent
    const activeTimer = s.timers[ev]
    const activeMech = s.mechanics[ev]
    const normalizedRooms = syncRoomMembers(s.rooms, s.room, s.participants)

    return JSON.stringify({
      ...s,
      rooms: normalizedRooms,
      version: 0,
      updatedAt: '',
      sessionSeconds: 0,
      timers:
        activeTimer.status === 'running'
          ? { ...s.timers, [ev]: { ...activeTimer, remainingSeconds: -1 } }
          : s.timers,
      mechanics: activeMech.multiplierActive
        ? { ...s.mechanics, [ev]: { ...activeMech, multiplierSecondsLeft: -1 } }
        : s.mechanics,
    })
  }

  const isFirstRender = useRef(true)
  const lastSavedJson = useRef(buildSyncFingerprint(initialState))
  const lastServerVersionRef = useRef(initialState.version ?? 0)
  const clientVersionRef = useRef(initialState.version ?? 0)
  const sessionSecondsRef = useRef(initialState.sessionSeconds)
  const stateRef = useRef(state)
  const isSavingRef = useRef(false)
  const pendingSaveRef = useRef(false)
  const forceImmediateSaveRef = useRef(false)
  const saveTimerRef = useRef<number | null>(null)
  const lastBgCheckpointRef = useRef(Date.now())
  const skipNextPutRef = useRef(false)
  const channelRef = useRef<BroadcastChannel | null>(null)
  const burstTimersRef = useRef<number[]>([])

  sessionSecondsRef.current = sessionSeconds
  stateRef.current = state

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

  // Extraer iconos reales de regalos desde TikTok y vincularlos automáticamente al catálogo y participantes
  async function loadTikTokGiftIcons(notify = false) {
    setLoadingRemoteGifts(true)
    try {
      const res = await fetch('/api/wowmedia/tiktok-gifts?limit=160', { cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as {
        gifts?: TikTokRemoteGift[]
        matchedByName?: Record<string, TikTokRemoteGift>
      }
      if (Array.isArray(data.gifts) && data.gifts.length > 0) {
        setRemoteGifts(data.gifts)
      }
      const matched = data.matchedByName ?? {}
      if (Object.keys(matched).length === 0) return

      setState((prev) => {
        let changed = false
        const nextCatalog = prev.giftCatalog.map((item) => {
          const hit = matched[normalizeGiftKey(item.name)]
          if (!hit) return item
          if (
            item.iconUrl === hit.iconUrl &&
            item.tiktokGiftId === hit.id &&
            item.diamonds === hit.diamonds
          ) {
            return item
          }
          changed = true
          return {
            ...item,
            iconUrl: hit.iconUrl,
            tiktokGiftId: hit.id,
            diamonds: hit.diamonds,
          }
        })

        const iconForGift = (giftName: string) => {
          const key = normalizeGiftKey(giftName)
          return (
            matched[key]?.iconUrl ??
            nextCatalog.find((g) => normalizeGiftKey(g.name) === key)?.iconUrl
          )
        }

        const nextParticipants = prev.participants.map((p) => {
          const resolvedIcon = iconForGift(p.gift)
          if (!resolvedIcon || resolvedIcon === p.giftIconUrl) return p
          changed = true
          return { ...p, giftIconUrl: resolvedIcon }
        })

        const nextRooms = prev.rooms?.map((r) => ({
          ...r,
          participants: r.participants.map((p) => {
            const resolvedIcon = iconForGift(p.gift)
            if (!resolvedIcon || resolvedIcon === p.giftIconUrl) return p
            changed = true
            return { ...p, giftIconUrl: resolvedIcon }
          }),
        }))

        if (!changed) return prev

        return {
          ...prev,
          giftCatalog: nextCatalog,
          participants: nextParticipants,
          rooms: nextRooms,
        }
      })

      if (notify) {
        showToast(`${data.gifts?.length ?? 0} iconos oficiales de TikTok extraídos y vinculados.`)
      }
    } catch {
      if (notify) {
        showToast('No se pudieron cargar los iconos de TikTok en este momento.')
      }
    } finally {
      setLoadingRemoteGifts(false)
    }
  }

  useEffect(() => {
    void loadTikTokGiftIcons(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleAssignParticipantGift(participantId: number, giftName: string, iconUrl?: string) {
    setState((prev) => ({
      ...prev,
      participants: prev.participants.map((p) =>
        p.id === participantId ? { ...p, gift: giftName, giftIconUrl: iconUrl ?? p.giftIconUrl } : p,
      ),
    }))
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

  function triggerFlash(participantId: number) {
    setFlashParticipantId(participantId)
    window.setTimeout(() => {
      setFlashParticipantId((curr) => (curr === participantId ? null : curr))
    }, 950)
  }

  /**
   * Envía el estado persistible a SQLite sin bloquear ni pisar eventos más recientes de TikTok.
   */
  async function persistStateToServer(snapshot: WowmediaLiveState, silent = false) {
    if (isSavingRef.current) return
    isSavingRef.current = true
    if (!silent) setSyncStatus('saving')

    try {
      const payloadState: WowmediaLiveState = {
        ...snapshot,
        version: clientVersionRef.current,
        sessionSeconds: sessionSecondsRef.current,
        rooms: syncRoomMembers(snapshot.rooms, snapshot.room, snapshot.participants),
      }
      const res = await fetch('/api/wowmedia/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: payloadState }),
      })
      if (!res.ok) {
        if (!silent) setSyncStatus('error')
        return
      }
      const data = (await res.json().catch(() => null)) as { state?: WowmediaLiveState } | null
      const saved = data?.state
      if (saved) {
        clientVersionRef.current = saved.version
        lastServerVersionRef.current = saved.version
        lastSavedJson.current = buildSyncFingerprint(saved)
        lastBgCheckpointRef.current = Date.now()

        // Si el servidor fusionó regalos nuevos de TikTok durante el PUT, reflejarlos de inmediato
        const latestLocal = stateRef.current
        if (
          saved.totalEventsCount > latestLocal.totalEventsCount ||
          saved.giftEvents.length > latestLocal.giftEvents.length
        ) {
          skipNextPutRef.current = true
          setState((prev) => ({
            ...prev,
            version: saved.version,
            updatedAt: saved.updatedAt,
            giftEvents: saved.giftEvents,
            collectionHistory: saved.collectionHistory ?? prev.collectionHistory,
            totalEventsCount: Math.max(prev.totalEventsCount, saved.totalEventsCount),
            participants: saved.participants,
            rooms: saved.rooms ?? prev.rooms,
          }))
        }
      } else {
        lastSavedJson.current = buildSyncFingerprint(payloadState)
      }
      if (!silent) setSyncStatus('saved')
    } catch {
      if (!silent) setSyncStatus('error')
    } finally {
      isSavingRef.current = false
    }
  }

  function scheduleCoreSave(delayMs = 450) {
    pendingSaveRef.current = true
    setSyncStatus('saving')

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
    }
    saveTimerRef.current = window.setTimeout(() => {
      if (isSavingRef.current) {
        // Reintentar brevemente si hay una escritura en curso para no perder cambios recientes
        scheduleCoreSave(180)
        return
      }
      saveTimerRef.current = null
      pendingSaveRef.current = false
      void persistStateToServer(stateRef.current, false)
    }, delayMs)
  }

  // Emitir BroadcastChannel al instante y guardar cambios reales en SQLite con debounce
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false
      return
    }

    const stateToPersist: WowmediaLiveState = {
      ...state,
      sessionSeconds: sessionSecondsRef.current,
      rooms: syncRoomMembers(state.rooms, state.room, state.participants),
    }

    channelRef.current?.postMessage({ state: stateToPersist })

    if (skipNextPutRef.current) {
      skipNextPutRef.current = false
      lastSavedJson.current = buildSyncFingerprint(stateToPersist)
      return
    }

    const fingerprint = buildSyncFingerprint(stateToPersist)
    const wasImmediate = forceImmediateSaveRef.current
    const coreChanged = fingerprint !== lastSavedJson.current || wasImmediate

    if (!coreChanged) {
      // Guardar silenciosamente el progreso de reloj activo cada 5 segundos para OBS externo
      const activeTimer = state.timers[state.activeEvent]
      const activeMech = state.mechanics[state.activeEvent]
      const hasActiveTick = activeTimer.status === 'running' || activeMech.multiplierActive
      if (
        hasActiveTick &&
        !isSavingRef.current &&
        !pendingSaveRef.current &&
        Date.now() - lastBgCheckpointRef.current >= 5000
      ) {
        lastBgCheckpointRef.current = Date.now()
        void persistStateToServer(stateToPersist, true)
      }
      return
    }

    forceImmediateSaveRef.current = false
    scheduleCoreSave(wasImmediate ? 50 : 450)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

  // Guardar respaldo inmediato si se cierra la pestaña o se apaga el equipo
  useEffect(() => {
    const flushEmergencySave = () => {
      const snapshot: WowmediaLiveState = {
        ...stateRef.current,
        version: clientVersionRef.current,
        sessionSeconds: sessionSecondsRef.current,
        rooms: syncRoomMembers(
          stateRef.current.rooms,
          stateRef.current.room,
          stateRef.current.participants,
        ),
      }
      try {
        void fetch('/api/wowmedia/state', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: snapshot }),
          keepalive: true,
        })
      } catch {
        // Ignorar errores al cerrar la pestaña
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushEmergencySave()
      }
    }

    window.addEventListener('pagehide', flushEmergencySave)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      window.removeEventListener('pagehide', flushEmergencySave)
      document.removeEventListener('visibilitychange', onVisibility)
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
      }
    }
  }, [])

  // Sincronizar automáticamente regalos/likes reales de TikTok escritos en SQLite por el servidor
  useEffect(() => {
    const interval = window.setInterval(async () => {
      // No pisar ediciones locales que estén pendientes o guardándose en este instante
      if (isSavingRef.current || pendingSaveRef.current) return
      try {
        const tiktokRes = await fetch('/api/wowmedia/tiktok', { cache: 'no-store' })
        if (!tiktokRes.ok) return
        const tiktokData = (await tiktokRes.json()) as { tiktok?: { status?: string } }
        if (tiktokData.tiktok?.status !== 'connected') return

        const stateRes = await fetch('/api/wowmedia/state', { cache: 'no-store' })
        if (!stateRes.ok) return
        const data = (await stateRes.json()) as { state?: WowmediaLiveState }
        const remote = data.state
        if (!remote) return
        if ((remote.version ?? 0) <= lastServerVersionRef.current) return
        if (isSavingRef.current || pendingSaveRef.current) return

        lastServerVersionRef.current = remote.version ?? lastServerVersionRef.current
        clientVersionRef.current = remote.version ?? clientVersionRef.current
        skipNextPutRef.current = true

        setState((prev) => {
          const nextMerged: WowmediaLiveState = {
            ...prev,
            version: remote.version,
            updatedAt: remote.updatedAt,
            room: remote.room || prev.room,
            giftEvents: remote.giftEvents,
            collectionHistory: remote.collectionHistory ?? prev.collectionHistory,
            totalEventsCount: Math.max(prev.totalEventsCount, remote.totalEventsCount),
            participants: remote.participants,
            rooms: remote.rooms ?? prev.rooms,
            mechanics: remote.mechanics ?? prev.mechanics,
            connected: remote.connected,
          }
          lastSavedJson.current = buildSyncFingerprint(nextMerged)
          return nextMerged
        })
      } catch {
        // Ignorar errores momentáneos de red local
      }
    }, 2000)

    return () => window.clearInterval(interval)
  }, [])

  // Reloj de sesión (aislado del estado persistido) y temporizadores en vivo (1 segundo)
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (stateRef.current.connected) {
        setSessionSeconds((prev) => prev + 1)
      }

      setState((prev) => {
        const activeEv = prev.activeEvent
        const activeTimer = prev.timers[activeEv]
        const activeMech = prev.mechanics[activeEv]

        const shouldTickTimer = activeTimer.status === 'running' && activeTimer.remainingSeconds > 0
        const shouldTickMult = activeMech.multiplierActive && activeMech.multiplierSecondsLeft > 0

        if (!shouldTickTimer && !shouldTickMult) {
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

  function handleQuickAdjust(participantId: number, delta: number, sourceEvent?: EventName) {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const target = prev.participants.find((p) => p.id === participantId)
      if (!target) return prev
      const eventKey = sourceEvent ?? prev.activeEvent
      const mech = prev.mechanics[eventKey]
      const appliedDelta = delta > 0 && mech.multiplierActive ? delta * mech.multiplierFactor : delta
      const nextScore = Math.max(0, target.score + appliedDelta)
      const nextParticipants = prev.participants.map((p) =>
        p.id === participantId ? { ...p, score: nextScore } : p,
      )
      const isPotatoCurrent =
        prev.activeEvent === 'Papa Quemada' && prev.potato.currentTurnParticipantId === participantId
      const nextTurnScore = isPotatoCurrent
        ? Math.max(0, prev.potato.turnScore + appliedDelta)
        : prev.potato.turnScore
      const updated = checkAndAdvanceGoalLevel(prev, nextParticipants)
      const nextHistory = appendCollectionHistory(prev.collectionHistory, {
        room: prev.room,
        mode: eventKey,
        round: prev.timers[eventKey]?.round ?? 1,
        kind: 'adjust_manual',
        participantId: target.id,
        participantName: target.name,
        participantUser: target.user,
        donorOrActor: user.name || 'Operador',
        detail: appliedDelta >= 0 ? 'Suma rápida en vivo' : 'Descuento rápido en vivo',
        pointsDelta: appliedDelta,
        resultingScore: nextScore,
        multiplierApplied: delta > 0 && mech.multiplierActive ? mech.multiplierFactor : undefined,
      })
      return {
        ...updated,
        totalEventsCount: prev.totalEventsCount + 1,
        collectionHistory: nextHistory,
        potato: { ...updated.potato, turnScore: nextTurnScore },
      }
    })
    if (delta > 0) triggerFlash(participantId)
  }

  function handleResetActivationsRound() {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const activePlayers = prev.participants
        .filter((p) => p.active)
        .sort((a, b) => b.score - a.score)
      const totalDiamonds = activePlayers.reduce((sum, p) => sum + p.score, 0)
      const topWinner = activePlayers[0]?.name ?? 'Sin ganadora'
      const cfgDur = prev.configs.Activaciones.durationSeconds
      const currTimer = prev.timers.Activaciones
      const breakdown = buildParticipantBreakdown(prev.participants)
      const nowLabel = new Date().toLocaleTimeString('es-CO', {
        hour: '2-digit',
        minute: '2-digit',
      })
      const newSession = {
        id: `ses-${Date.now()}`,
        dateLabel: `Hoy ${nowLabel} · Ronda ${currTimer.round}`,
        room: prev.room,
        mode: 'Activaciones' as const,
        durationLabel: formatClock(Math.max(1, cfgDur - currTimer.remainingSeconds), true),
        diamonds: totalDiamonds,
        winner: topWinner,
        status: 'Completada' as const,
        unassignedCount: prev.giftEvents.filter(
          (g) => g.participantId === 0 && g.room.toLowerCase() === prev.room.toLowerCase(),
        ).length,
        eventsCount: prev.totalEventsCount,
        reason: `Reinicio a Ronda ${currTimer.round + 1}`,
        participantBreakdown: breakdown,
      }

      const nextHistory = appendCollectionHistory(prev.collectionHistory, {
        room: prev.room,
        mode: 'Activaciones',
        round: currTimer.round,
        kind: 'round_reset',
        participantId: activePlayers[0]?.id ?? 0,
        participantName: topWinner,
        participantUser: activePlayers[0]?.user ?? '—',
        donorOrActor: user.name || 'Operador',
        detail: `Cierre de Ronda ${currTimer.round} (${totalDiamonds.toLocaleString('es-CO')} pts) e inicio de Ronda ${currTimer.round + 1}`,
        pointsDelta: 0,
        resultingScore: totalDiamonds,
      })

      const resetParticipants = prev.participants.map((p) => ({ ...p, score: 0 }))
      return {
        ...prev,
        participants: resetParticipants,
        rooms: syncRoomMembers(prev.rooms, prev.room, resetParticipants),
        collectionHistory: nextHistory,
        timers: {
          ...prev.timers,
          Activaciones: {
            ...currTimer,
            remainingSeconds: cfgDur,
            status: 'idle',
            round: currTimer.round + 1,
          },
        },
        mechanics: {
          ...prev.mechanics,
          Activaciones: {
            ...prev.mechanics.Activaciones,
            frozen: false,
            frozenScores: {},
            multiplierActive: false,
            multiplierSecondsLeft: 0,
            multiplierGiftProgress: 0,
          },
        },
        sessions: totalDiamonds > 0 ? [newSession, ...prev.sessions.slice(0, 39)] : prev.sessions,
      }
    })
    showToast('Nueva ronda de Activaciones lista. Desglose guardado en Historial y Reportes.')
  }

  function handleCreateBackupSnapshot(reason: string) {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const ev = prev.activeEvent
      const currTimer = prev.timers[ev]
      const cfgDur = prev.configs[ev].durationSeconds
      const activePlayers = prev.participants
        .filter((p) => p.active)
        .sort((a, b) => b.score - a.score)
      const totalDiamonds = activePlayers.reduce((sum, p) => sum + p.score, 0)
      const topWinner = activePlayers[0]?.name ?? 'Sin líder'
      const breakdown = buildParticipantBreakdown(prev.participants)
      const nowLabel = new Date().toLocaleTimeString('es-CO', {
        hour: '2-digit',
        minute: '2-digit',
      })

      const snapshotSession = {
        id: `ses-bak-${Date.now()}`,
        dateLabel: `Hoy ${nowLabel} · Respaldo`,
        room: prev.room,
        mode: ev,
        durationLabel: formatClock(Math.max(1, cfgDur - currTimer.remainingSeconds), true),
        diamonds: totalDiamonds,
        winner: topWinner,
        status: 'Respaldo' as const,
        unassignedCount: prev.giftEvents.filter(
          (g) => g.participantId === 0 && g.room.toLowerCase() === prev.room.toLowerCase(),
        ).length,
        eventsCount: prev.totalEventsCount,
        reason,
        participantBreakdown: breakdown,
      }

      const nextHistory = appendCollectionHistory(prev.collectionHistory, {
        room: prev.room,
        mode: ev,
        round: currTimer.round,
        kind: 'backup_snapshot',
        participantId: activePlayers[0]?.id ?? 0,
        participantName: topWinner,
        participantUser: activePlayers[0]?.user ?? '—',
        donorOrActor: user.name || 'Operador',
        detail: `${reason} · Total guardado: ${totalDiamonds.toLocaleString('es-CO')} pts`,
        pointsDelta: 0,
        resultingScore: totalDiamonds,
      })

      return {
        ...prev,
        collectionHistory: nextHistory,
        sessions: [snapshotSession, ...prev.sessions.slice(0, 39)],
      }
    })
    showToast('Corte de respaldo guardado en SQLite. Puedes verlo en Historial.')
  }

  function handleAutoAssignRoomGifts() {
    let matchedCount = 0
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const activePlayers = prev.participants.filter((p) => p.active)
      const bonusById = new Map<number, { points: number; gift: string; iconUrl?: string }>()
      const matchedItems: Array<{ donor: string; gift: string; points: number; matchId: number; matchName: string; matchUser: string }> = []

      const nextEvents = prev.giftEvents.map((e) => {
        if (e.participantId !== 0) return e
        if (e.room && e.room.toLowerCase() !== prev.room.toLowerCase()) return e
        const donorKey = e.donor.trim().toLowerCase()
        const match = activePlayers.find((p) => p.user.trim().toLowerCase() === donorKey)
        if (!match) return e

        matchedCount += 1
        const catalogIcon = prev.giftCatalog.find(
          (g) => normalizeGiftKey(g.name) === normalizeGiftKey(e.gift),
        )?.iconUrl
        const prevBonus = bonusById.get(match.id) ?? { points: 0, gift: e.gift, iconUrl: catalogIcon }
        bonusById.set(match.id, {
          points: prevBonus.points + e.points,
          gift: e.gift,
          iconUrl: catalogIcon ?? prevBonus.iconUrl,
        })
        matchedItems.push({
          donor: e.donor,
          gift: e.gift,
          points: e.points,
          matchId: match.id,
          matchName: match.name,
          matchUser: match.user,
        })
        return { ...e, participantId: match.id }
      })

      if (matchedCount === 0) return prev

      const nextParticipants = prev.participants.map((p) => {
        const b = bonusById.get(p.id)
        if (!b) return p
        return {
          ...p,
          score: p.score + b.points,
          gift: b.gift,
          giftIconUrl: b.iconUrl ?? p.giftIconUrl,
        }
      })

      let nextHistory = prev.collectionHistory
      for (const m of matchedItems) {
        const afterScore = nextParticipants.find((p) => p.id === m.matchId)?.score
        nextHistory = appendCollectionHistory(nextHistory, {
          room: prev.room,
          mode: prev.activeEvent,
          round: prev.timers[prev.activeEvent]?.round ?? 1,
          kind: 'assign_gift',
          participantId: m.matchId,
          participantName: m.matchName,
          participantUser: m.matchUser,
          donorOrActor: m.donor,
          detail: `Auto-asignación regalo ${m.gift}`,
          pointsDelta: m.points,
          resultingScore: afterScore,
        })
      }

      const activeMech = prev.mechanics[prev.activeEvent]
      const updated = checkAndAdvanceGoalLevel(prev, nextParticipants)
      return {
        ...updated,
        giftEvents: nextEvents,
        collectionHistory: nextHistory,
        mechanics: {
          ...prev.mechanics,
          [prev.activeEvent]: {
            ...activeMech,
            multiplierGiftProgress: activeMech.multiplierGiftProgress + matchedCount,
          },
        },
      }
    })

    showToast(
      matchedCount > 0
        ? `${matchedCount} ${matchedCount === 1 ? 'regalo auto-asignado' : 'regalos auto-asignados'} por @usuario.`
        : 'Ningún regalo pendiente coincide con el @usuario de un participante activo.',
    )
  }

  function handleAdjustParticipantScore(delta: number, reason: string) {
    if (!adjusting) return
    const targetId = adjusting.id
    forceImmediateSaveRef.current = true

    setState((prev) => {
      const target = prev.participants.find((p) => p.id === targetId)
      const nextScore = Math.max(0, (target?.score ?? 0) + delta)
      const nextParticipants = prev.participants.map((p) =>
        p.id === targetId ? { ...p, score: Math.max(0, p.score + delta) } : p,
      )
      const isPotatoCurrent =
        prev.activeEvent === 'Papa Quemada' && prev.potato.currentTurnParticipantId === targetId
      const nextTurnScore = isPotatoCurrent
        ? Math.max(0, prev.potato.turnScore + delta)
        : prev.potato.turnScore

      const updated = checkAndAdvanceGoalLevel(prev, nextParticipants)
      const nextHistory = appendCollectionHistory(prev.collectionHistory, {
        room: prev.room,
        mode: prev.activeEvent,
        round: prev.timers[prev.activeEvent]?.round ?? 1,
        kind: 'adjust_manual',
        participantId: targetId,
        participantName: target?.name ?? adjusting.name,
        participantUser: target?.user ?? adjusting.user,
        donorOrActor: user.name || 'Operador',
        detail: reason || 'Ajuste manual en vivo',
        pointsDelta: delta,
        resultingScore: nextScore,
      })

      return {
        ...updated,
        totalEventsCount: prev.totalEventsCount + 1,
        collectionHistory: nextHistory,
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

  function handleAddParticipant(
    userHandle: string,
    customName?: string,
    teamId: TeamId = 'rosa',
    meta?: { avatarUrl?: string; verified?: boolean },
  ) {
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
            p.id === existing.id
              ? {
                  ...p,
                  active: true,
                  name: customName || p.name,
                  avatarUrl: meta?.avatarUrl ?? p.avatarUrl,
                  verified: meta?.verified ?? p.verified,
                }
              : p,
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
            avatarUrl: meta?.avatarUrl,
            verified: meta?.verified,
            tiktokLinked: Boolean(meta?.avatarUrl || meta?.verified),
            tiktokUrl: `https://www.tiktok.com/${cleanHandle}`,
          },
        ],
      }
    })
    showToast(
      meta?.avatarUrl
        ? `Cuenta real ${cleanHandle} vinculada con foto y nombre.`
        : `Participante ${cleanHandle} agregado sin detener la recolección.`,
    )
  }

  function handleUpdateParticipant(id: number, patch: Partial<Participant>) {
    setState((prev) => ({
      ...prev,
      participants: prev.participants.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }))
  }

  async function fetchTikTokProfile(rawHandle: string) {
    const clean = rawHandle.trim().replace(/^@+/, '')
    if (clean.length < 2) return null
    try {
      const res = await fetch(
        `/api/wowmedia/tiktok-profile?username=${encodeURIComponent(clean)}`,
        { cache: 'no-store' },
      )
      if (!res.ok) return null
      const data = (await res.json()) as {
        profile?: {
          found: boolean
          username: string
          displayName: string
          avatarUrl?: string
          verified?: boolean
          followers?: number
          isLive: boolean
          profileUrl: string
        }
      }
      return data.profile ?? null
    } catch {
      return null
    }
  }

  async function handleSyncParticipantTikTok(participantId: number, handleOverride?: string) {
    const target = state.participants.find((p) => p.id === participantId)
    if (!target) return
    const nextHandle = (handleOverride ?? target.user).trim().replace(/^@+/, '')
    if (nextHandle.length < 2) {
      showToast('Ingresa un @usuario válido de TikTok para vincular.')
      return
    }

    setSyncingParticipantId(participantId)
    try {
      const profile = await fetchTikTokProfile(nextHandle)
      if (profile?.found) {
        setState((prev) => ({
          ...prev,
          participants: prev.participants.map((p) =>
            p.id === participantId
              ? {
                  ...p,
                  user: `@${profile.username}`,
                  avatarUrl: profile.avatarUrl ?? p.avatarUrl,
                  verified: Boolean(profile.verified),
                  tiktokLinked: true,
                  tiktokUrl: profile.profileUrl,
                  isLive: profile.isLive,
                  followers: profile.followers ?? p.followers,
                }
              : p,
          ),
        }))
        showToast(
          `${target.name} vinculado/a con @${profile.username}${profile.isLive ? ' · ¡EN VIVO!' : ' en TikTok.'}`,
        )
      } else {
        setState((prev) => ({
          ...prev,
          participants: prev.participants.map((p) =>
            p.id === participantId
              ? {
                  ...p,
                  user: `@${nextHandle}`,
                  tiktokLinked: false,
                  tiktokUrl: `https://www.tiktok.com/@${nextHandle}`,
                  isLive: false,
                }
              : p,
          ),
        }))
        showToast(`No se encontró la cuenta pública @${nextHandle} en TikTok. Verifica el usuario.`)
      }
    } finally {
      setSyncingParticipantId(null)
    }
  }

  function handleSwitchRoom(nextRoomHandle: string) {
    const normalizedHandle = nextRoomHandle.trim().startsWith('@')
      ? nextRoomHandle.trim()
      : `@${nextRoomHandle.trim()}`
    if (!normalizedHandle || normalizedHandle.length < 2) return

    setState((prev) => {
      if (normalizedHandle.toLowerCase() === prev.room.toLowerCase()) return prev
      const syncedRooms = syncRoomMembers(prev.rooms, prev.room, prev.participants)
      let targetRoom = syncedRooms.find(
        (r) => r.id.toLowerCase() === normalizedHandle.toLowerCase(),
      )
      let nextRooms = syncedRooms
      if (!targetRoom) {
        targetRoom = {
          id: normalizedHandle.toLowerCase(),
          handle: normalizedHandle,
          name: normalizedHandle.replace(/^@+/, ''),
          tiktokUrl: `https://www.tiktok.com/${normalizedHandle}`,
          participants: [],
        }
        nextRooms = [...syncedRooms, targetRoom]
      }

      const nextParticipants = targetRoom.participants
      const activeIds = nextParticipants.filter((p) => p.active).map((p) => p.id)
      const fallbackLeft = activeIds[0] ?? 1
      const fallbackRight = activeIds[1] ?? fallbackLeft

      return {
        ...prev,
        room: targetRoom.handle,
        rooms: nextRooms,
        participants: nextParticipants,
        vs: {
          ...prev.vs,
          leftParticipantId: activeIds.includes(prev.vs.leftParticipantId)
            ? prev.vs.leftParticipantId
            : fallbackLeft,
          rightParticipantId: activeIds.includes(prev.vs.rightParticipantId)
            ? prev.vs.rightParticipantId
            : fallbackRight,
        },
        goals: {
          ...prev.goals,
          representativeId: activeIds.includes(prev.goals.representativeId)
            ? prev.goals.representativeId
            : fallbackLeft,
        },
        potato: {
          ...prev.potato,
          currentTurnParticipantId: activeIds.includes(prev.potato.currentTurnParticipantId)
            ? prev.potato.currentTurnParticipantId
            : fallbackLeft,
        },
      }
    })
    showToast(`Cambiaste a la sala ${normalizedHandle} con sus propios miembros.`)
  }

  function handleAddRoom(payload: {
    handle: string
    name?: string
    avatarUrl?: string
    verified?: boolean
    isLive?: boolean
    addHostAsMember: boolean
  }) {
    const cleanHandle = payload.handle.trim().startsWith('@')
      ? payload.handle.trim()
      : `@${payload.handle.trim()}`
    const roomId = cleanHandle.toLowerCase()

    setState((prev) => {
      const syncedRooms = syncRoomMembers(prev.rooms, prev.room, prev.participants)
      if (syncedRooms.some((r) => r.id.toLowerCase() === roomId)) {
        const existing = syncedRooms.find((r) => r.id.toLowerCase() === roomId)!
        return {
          ...prev,
          room: existing.handle,
          rooms: syncedRooms,
          participants: existing.participants,
        }
      }

      const displayName = payload.name?.trim() || cleanHandle.replace(/^@+/, '')
      const initialMembers: Participant[] = payload.addHostAsMember
        ? [
            {
              id: 1,
              name: displayName,
              user: cleanHandle,
              gift: prev.giftCatalog[0]?.name ?? 'Rosa',
              score: 0,
              active: true,
              wins: 0,
              teamId: 'rosa',
              potatoStatus: 'turno',
              avatarUrl: payload.avatarUrl,
              verified: payload.verified,
              tiktokLinked: Boolean(payload.avatarUrl || payload.verified),
              tiktokUrl: `https://www.tiktok.com/${cleanHandle}`,
              isLive: payload.isLive,
            },
          ]
        : []

      const newRoom: RoomInfo = {
        id: roomId,
        handle: cleanHandle,
        name: displayName,
        avatarUrl: payload.avatarUrl,
        verified: payload.verified,
        tiktokLinked: Boolean(payload.avatarUrl || payload.verified),
        tiktokUrl: `https://www.tiktok.com/${cleanHandle}`,
        isLive: payload.isLive,
        participants: initialMembers,
      }

      return {
        ...prev,
        room: newRoom.handle,
        rooms: [...syncedRooms, newRoom],
        participants: initialMembers,
        vs: { ...prev.vs, leftParticipantId: 1, rightParticipantId: 1 },
        goals: { ...prev.goals, representativeId: 1 },
        potato: { ...prev.potato, currentTurnParticipantId: 1, turnScore: 0, championParticipantId: null },
      }
    })
    showToast(`Sala ${cleanHandle} añadida y activada con sus propios miembros.`)
  }

  async function handleSyncRoomTikTok(roomId: string) {
    const roomsList = state.rooms ?? createInitialRooms(state.participants)
    const target = roomsList.find((r) => r.id.toLowerCase() === roomId.toLowerCase())
    if (!target) return

    setSyncingRoomId(roomId)
    try {
      const profile = await fetchTikTokProfile(target.handle)
      if (profile?.found) {
        setState((prev) => {
          const synced = syncRoomMembers(prev.rooms, prev.room, prev.participants)
          return {
            ...prev,
            rooms: synced.map((r) =>
              r.id.toLowerCase() === roomId.toLowerCase()
                ? {
                    ...r,
                    name: profile.displayName || r.name,
                    avatarUrl: profile.avatarUrl ?? r.avatarUrl,
                    verified: Boolean(profile.verified),
                    tiktokLinked: true,
                    tiktokUrl: profile.profileUrl,
                    isLive: profile.isLive,
                  }
                : r,
            ),
          }
        })
        showToast(
          `Sala ${target.handle} vinculada con TikTok${profile.isLive ? ' · ¡EN VIVO!' : '.'}`,
        )
      } else {
        showToast(`No se encontró la cuenta pública ${target.handle} en TikTok.`)
      }
    } finally {
      setSyncingRoomId(null)
    }
  }

  async function handleSyncAllRoomsTikTok() {
    const roomsList = state.rooms ?? createInitialRooms(state.participants)
    setSyncingAllRooms(true)
    try {
      const results = await Promise.all(
        roomsList.map(async (r) => ({
          id: r.id,
          profile: await fetchTikTokProfile(r.handle),
        })),
      )
      const map = new Map(results.map((x) => [x.id.toLowerCase(), x.profile]))
      let linked = 0
      setState((prev) => {
        const synced = syncRoomMembers(prev.rooms, prev.room, prev.participants)
        return {
          ...prev,
          rooms: synced.map((r) => {
            const p = map.get(r.id.toLowerCase())
            if (p?.found) {
              linked += 1
              return {
                ...r,
                name: p.displayName || r.name,
                avatarUrl: p.avatarUrl ?? r.avatarUrl,
                verified: Boolean(p.verified),
                tiktokLinked: true,
                tiktokUrl: p.profileUrl,
                isLive: p.isLive,
              }
            }
            return r
          }),
        }
      })
      showToast(
        linked > 0
          ? `${linked} de ${roomsList.length} salas vinculadas con cuentas reales de TikTok.`
          : 'No se pudieron verificar las cuentas de las salas en este momento.',
      )
    } finally {
      setSyncingAllRooms(false)
    }
  }

  function handleDeleteRoom(roomId: string) {
    setState((prev) => {
      const synced = syncRoomMembers(prev.rooms, prev.room, prev.participants)
      if (synced.length <= 1) return prev
      const nextRooms = synced.filter((r) => r.id.toLowerCase() !== roomId.toLowerCase())
      return { ...prev, rooms: nextRooms }
    })
    showToast('Sala eliminada del listado.')
  }

  async function handleSyncAllParticipantsTikTok() {
    const activeList = state.participants.filter((p) => p.active)
    if (activeList.length === 0) return
    setSyncingAllParticipants(true)
    try {
      const results = await Promise.all(
        activeList.map(async (p) => ({
          id: p.id,
          handle: p.user.replace(/^@+/, ''),
          profile: await fetchTikTokProfile(p.user),
        })),
      )

      let linkedCount = 0
      const resultMap = new Map(results.map((r) => [r.id, r]))

      setState((prev) => ({
        ...prev,
        participants: prev.participants.map((p) => {
          const entry = resultMap.get(p.id)
          if (!entry) return p
          if (entry.profile?.found) {
            linkedCount += 1
            return {
              ...p,
              user: `@${entry.profile.username}`,
              avatarUrl: entry.profile.avatarUrl ?? p.avatarUrl,
              verified: Boolean(entry.profile.verified),
              tiktokLinked: true,
              tiktokUrl: entry.profile.profileUrl,
              isLive: entry.profile.isLive,
              followers: entry.profile.followers ?? p.followers,
            }
          }
          return {
            ...p,
            tiktokUrl: `https://www.tiktok.com/@${entry.handle}`,
          }
        }),
      }))

      showToast(
        linkedCount > 0
          ? `${linkedCount} de ${activeList.length} participantes vinculados con cuentas reales de TikTok.`
          : 'No se pudieron verificar cuentas públicas. Revisa los @usuario de cada participante.',
      )
    } finally {
      setSyncingAllParticipants(false)
    }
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
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const currentEvent = prev.giftEvents.find((e) => e.id === eventId)
      if (!currentEvent || currentEvent.participantId === nextParticipantId) return prev

      // Usar los puntos exactos ya registrados del evento para evitar doble multiplicación al reasignar
      const exactPoints = currentEvent.points
      const giftIcon = prev.giftCatalog.find(
        (g) => normalizeGiftKey(g.name) === normalizeGiftKey(currentEvent.gift),
      )?.iconUrl

      const nextParticipants = prev.participants.map((p) => {
        if (p.id === currentEvent.participantId) {
          return { ...p, score: Math.max(0, p.score - exactPoints) }
        }
        if (p.id === nextParticipantId) {
          return {
            ...p,
            score: p.score + exactPoints,
            gift: currentEvent.gift,
            giftIconUrl: giftIcon ?? p.giftIconUrl,
          }
        }
        return p
      })

      const nextEvents = prev.giftEvents.map((e) =>
        e.id === eventId ? { ...e, participantId: nextParticipantId } : e,
      )

      const targetPerson = nextParticipants.find((p) => p.id === nextParticipantId)
      const prevPerson = nextParticipants.find((p) => p.id === currentEvent.participantId)
      const nextHistory = appendCollectionHistory(prev.collectionHistory, {
        room: currentEvent.room || prev.room,
        mode: prev.activeEvent,
        round: prev.timers[prev.activeEvent]?.round ?? 1,
        kind: 'assign_gift',
        participantId: nextParticipantId,
        participantName: targetPerson?.name ?? 'Sin asignar',
        participantUser: targetPerson?.user ?? '—',
        donorOrActor: currentEvent.donor,
        detail:
          nextParticipantId > 0
            ? `Asignación de regalo ${currentEvent.gift}${prevPerson ? ` (antes: ${prevPerson.name})` : ''}`
            : `Regalo ${currentEvent.gift} marcado sin asignar`,
        pointsDelta: nextParticipantId > 0 ? exactPoints : -exactPoints,
        resultingScore: targetPerson?.score,
      })

      const activeMech = prev.mechanics[prev.activeEvent]
      const wasUnassigned = currentEvent.participantId === 0
      const nowUnassigned = nextParticipantId === 0
      const progressDelta = wasUnassigned && !nowUnassigned ? 1 : !wasUnassigned && nowUnassigned ? -1 : 0

      const updated = checkAndAdvanceGoalLevel(prev, nextParticipants)
      return {
        ...updated,
        giftEvents: nextEvents,
        collectionHistory: nextHistory,
        mechanics: {
          ...prev.mechanics,
          [prev.activeEvent]: {
            ...activeMech,
            multiplierGiftProgress: Math.max(0, activeMech.multiplierGiftProgress + progressDelta),
          },
        },
      }
    })
    if (nextParticipantId > 0) triggerFlash(nextParticipantId)
  }

  function applyGiftRegistration(
    prev: WowmediaLiveState,
    payload: {
      donor: string
      giftItem: GiftCatalogItem
      participantId: number
      detailNote: string
      source: 'manual' | 'tiktok'
    },
  ): WowmediaLiveState {
    const now = new Date()
    const timeStr = [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((n) => String(n).padStart(2, '0'))
      .join(':')

    const nextEventId = Math.max(0, ...prev.giftEvents.map((g) => g.id)) + 1
    const mech = prev.mechanics[prev.activeEvent]
    const effectivePoints = mech.multiplierActive
      ? payload.giftItem.points * mech.multiplierFactor
      : payload.giftItem.points

    const nextParticipants =
      payload.participantId > 0
        ? prev.participants.map((p) =>
            p.id === payload.participantId
              ? {
                  ...p,
                  score: p.score + effectivePoints,
                  gift: payload.giftItem.name,
                  giftIconUrl: payload.giftItem.iconUrl ?? p.giftIconUrl,
                }
              : p,
          )
        : prev.participants

    const targetPerson = nextParticipants.find((p) => p.id === payload.participantId)
    const updated = checkAndAdvanceGoalLevel(prev, nextParticipants)
    const nextHistory = appendCollectionHistory(prev.collectionHistory, {
      timeLabel: timeStr,
      room: prev.room,
      mode: prev.activeEvent,
      round: prev.timers[prev.activeEvent]?.round ?? 1,
      kind: payload.source === 'tiktok' ? 'gift_tiktok' : 'gift_manual',
      participantId: payload.participantId,
      participantName: targetPerson?.name ?? 'Sin asignar',
      participantUser: targetPerson?.user ?? '—',
      donorOrActor: payload.donor,
      detail: `${payload.giftItem.name} (${payload.detailNote})`,
      pointsDelta: effectivePoints,
      resultingScore: targetPerson?.score,
      multiplierApplied: mech.multiplierActive ? mech.multiplierFactor : undefined,
    })

    return {
      ...updated,
      totalEventsCount: prev.totalEventsCount + 1,
      collectionHistory: nextHistory,
      giftEvents: [
        {
          id: nextEventId,
          donor: payload.donor,
          gift: payload.giftItem.name,
          points: effectivePoints,
          time: timeStr,
          participantId: payload.participantId,
          room: prev.room,
          source: payload.source,
        },
        ...prev.giftEvents.slice(0, 199),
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
  }

  function handleCreateGiftEvent(payload: { donor: string; giftId: number; participantId: number }) {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const giftItem = prev.giftCatalog.find((g) => g.id === payload.giftId) ?? prev.giftCatalog[0]
      if (!giftItem) return prev
      return applyGiftRegistration(prev, {
        donor: payload.donor,
        giftItem,
        participantId: payload.participantId,
        detailNote: 'registro manual',
        source: 'manual',
      })
    })
    if (payload.participantId > 0) triggerFlash(payload.participantId)
  }

  function dispatchSimulatedGift(mode: 'direct' | 'mixed') {
    let flashedId = 0
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const activePlayers = prev.participants.filter((p) => p.active)
      const { gift, donor } = pickSimulatedGiftSample(prev.giftCatalog)
      const leaveUnassigned =
        activePlayers.length === 0 || (mode === 'mixed' && Math.random() < 0.2)
      const chosenParticipant = leaveUnassigned
        ? null
        : activePlayers[Math.floor(Math.random() * activePlayers.length)]
      const targetId = chosenParticipant?.id ?? 0
      flashedId = targetId

      return applyGiftRegistration(prev, {
        donor,
        giftItem: gift,
        participantId: targetId,
        detailNote: 'simulación en vivo',
        source: 'tiktok',
      })
    })
    setSimConfig((prev) => ({ ...prev, sentCount: prev.sentCount + 1 }))
    if (flashedId > 0) triggerFlash(flashedId)
  }

  function handleStartSimulation(
    speed: 'normal' | 'fast',
    mode: 'direct' | 'mixed',
    autoStartTimer = true,
  ) {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const currTimer = prev.timers.Activaciones
      const cfgDur = prev.configs.Activaciones.durationSeconds
      return {
        ...prev,
        activeEvent: 'Activaciones',
        selectedEvent: 'Activaciones',
        timers: autoStartTimer
          ? {
              ...prev.timers,
              Activaciones: {
                ...currTimer,
                status: 'running',
                remainingSeconds: currTimer.remainingSeconds === 0 ? cfgDur : currTimer.remainingSeconds,
              },
            }
          : prev.timers,
      }
    })
    setSimConfig({ active: true, speed, mode, sentCount: 0 })
    dispatchSimulatedGift(mode)
    showToast('Simulación en tiempo real iniciada en Activaciones.')
  }

  function clearBurstTimers() {
    for (const tid of burstTimersRef.current) {
      window.clearTimeout(tid)
    }
    burstTimersRef.current = []
  }

  function handleStopSimulation() {
    clearBurstTimers()
    setSimConfig((prev) => {
      if (prev.active) {
        showToast(`Simulación detenida (${prev.sentCount} envíos de prueba registrados).`)
      }
      return { ...prev, active: false }
    })
  }

  function handleSimulateBurst(count: number, mode: 'direct' | 'mixed') {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const currTimer = prev.timers.Activaciones
      const cfgDur = prev.configs.Activaciones.durationSeconds
      return {
        ...prev,
        activeEvent: 'Activaciones',
        selectedEvent: 'Activaciones',
        timers:
          currTimer.status === 'idle'
            ? {
                ...prev.timers,
                Activaciones: {
                  ...currTimer,
                  status: 'running',
                  remainingSeconds: currTimer.remainingSeconds === 0 ? cfgDur : currTimer.remainingSeconds,
                },
              }
            : prev.timers,
      }
    })

    clearBurstTimers()
    // Escalonar cada envío para simular llegada real en el overlay y tabla
    for (let i = 0; i < count; i++) {
      const tid = window.setTimeout(() => {
        dispatchSimulatedGift(mode)
      }, i * 280)
      burstTimersRef.current.push(tid)
    }
    showToast(`Enviando ráfaga de ${count} regalos en tiempo real…`)
  }

  function handleSimulateTapTap() {
    let flashedId = 0
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const activePlayers = prev.participants.filter((p) => p.active)
      if (activePlayers.length === 0) return prev
      const target = activePlayers[Math.floor(Math.random() * activePlayers.length)]
      const cfg = prev.configs.Activaciones
      const likesSimulated = Math.max(100, cfg.tapTapLikesPerPoint * 3)
      const pts = Math.max(
        10,
        Math.floor(likesSimulated / Math.max(1, cfg.tapTapLikesPerPoint)) * cfg.tapTapPointsValue,
      )
      const mech = prev.mechanics.Activaciones
      const appliedPts = mech.multiplierActive ? pts * mech.multiplierFactor : pts
      const nextScore = target.score + appliedPts
      flashedId = target.id

      const nextParticipants = prev.participants.map((p) =>
        p.id === target.id ? { ...p, score: nextScore } : p,
      )
      const updated = checkAndAdvanceGoalLevel(prev, nextParticipants)
      const nextHistory = appendCollectionHistory(prev.collectionHistory, {
        room: prev.room,
        mode: 'Activaciones',
        round: prev.timers.Activaciones.round,
        kind: 'tap_tap',
        participantId: target.id,
        participantName: target.name,
        participantUser: target.user,
        donorOrActor: '@likes_audiencia',
        detail: `Tap-Tap simulado (${likesSimulated} likes)`,
        pointsDelta: appliedPts,
        resultingScore: nextScore,
        multiplierApplied: mech.multiplierActive ? mech.multiplierFactor : undefined,
      })

      return {
        ...updated,
        totalEventsCount: prev.totalEventsCount + 1,
        collectionHistory: nextHistory,
      }
    })
    if (flashedId > 0) triggerFlash(flashedId)
    showToast('Tap-Tap de prueba enviado.')
  }

  useEffect(() => {
    if (!simConfig.active) return
    const delayMs = simConfig.speed === 'fast' ? 650 : 1600
    const intervalId = window.setInterval(() => {
      dispatchSimulatedGift(simConfig.mode)
    }, delayMs)
    return () => {
      window.clearInterval(intervalId)
      clearBurstTimers()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simConfig.active, simConfig.speed, simConfig.mode])

  function handleUpdateTimerSeconds(
    event: EventName,
    nextRemaining: number,
    alsoUpdateDefault = false,
  ) {
    forceImmediateSaveRef.current = true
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
    forceImmediateSaveRef.current = true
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
        const breakdown = buildParticipantBreakdown(prev.participants)
        const nowLabel = new Date().toLocaleTimeString('es-CO', {
          hour: '2-digit',
          minute: '2-digit',
        })
        const newSession = {
          id: `ses-${Date.now()}`,
          dateLabel: `Hoy ${nowLabel} · Fin ${event}`,
          room: prev.room,
          mode: event,
          durationLabel: formatClock(Math.max(1, cfgDur - curr.remainingSeconds), true),
          diamonds: totalDiamonds,
          winner: topWinner,
          status: 'Completada' as const,
          unassignedCount: prev.giftEvents.filter((g) => g.participantId === 0).length,
          eventsCount: prev.totalEventsCount,
          reason: `Finalización de ${event} (Ronda ${curr.round})`,
          participantBreakdown: breakdown,
        }
        const nextHistory = appendCollectionHistory(prev.collectionHistory, {
          room: prev.room,
          mode: event,
          round: curr.round,
          kind: 'round_finish',
          participantId: activePlayers[0]?.id ?? 0,
          participantName: topWinner,
          participantUser: activePlayers[0]?.user ?? '—',
          donorOrActor: user.name || 'Operador',
          detail: `Finalizó ${event} · Total: ${totalDiamonds.toLocaleString('es-CO')} pts`,
          pointsDelta: 0,
          resultingScore: totalDiamonds,
        })
        return {
          ...prev,
          collectionHistory: nextHistory,
          timers: {
            ...prev.timers,
            [event]: { ...curr, status: 'finished' },
          },
          sessions: [newSession, ...prev.sessions.slice(0, 39)],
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
    forceImmediateSaveRef.current = true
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
    forceImmediateSaveRef.current = true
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
    forceImmediateSaveRef.current = true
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
    forceImmediateSaveRef.current = true
    setState((prev) => ({
      ...prev,
      vs: {
        ...prev.vs,
        [side === 'left' ? 'leftParticipantId' : 'rightParticipantId']: participantId,
      },
    }))
  }

  function handleAdjustWins(participantId: number, delta: number) {
    forceImmediateSaveRef.current = true
    setState((prev) => ({
      ...prev,
      participants: prev.participants.map((p) =>
        p.id === participantId ? { ...p, wins: Math.max(0, p.wins + delta) } : p,
      ),
    }))
  }

  function handleVsRematch() {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const nextRevancha = prev.vs.revanchasCount + 1
      const nextRound = prev.timers.VS.round + 1
      const left = prev.participants.find((p) => p.id === prev.vs.leftParticipantId)
      const right = prev.participants.find((p) => p.id === prev.vs.rightParticipantId)
      const nextHistory = appendCollectionHistory(prev.collectionHistory, {
        room: prev.room,
        mode: 'VS',
        round: nextRound,
        kind: 'round_reset',
        participantId: left?.id ?? 0,
        participantName: `${left?.name ?? 'C1'} vs ${right?.name ?? 'C2'}`,
        participantUser: `${left?.user ?? ''} / ${right?.user ?? ''}`.trim(),
        donorOrActor: user.name || 'Operador',
        detail: `Revancha #${nextRevancha} en VS · Ronda ${nextRound}`,
        pointsDelta: 0,
      })

      return {
        ...prev,
        collectionHistory: nextHistory,
        vs: {
          ...prev.vs,
          revanchasCount: nextRevancha,
        },
        timers: {
          ...prev.timers,
          VS: {
            ...prev.timers.VS,
            remainingSeconds: prev.configs.VS.durationSeconds,
            status: 'running',
            round: nextRound,
          },
        },
      }
    })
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
        multiplierFactor:
          patch.multiplierFactor ?? prev.mechanics[event].multiplierFactor,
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
        {toastMessage && (
          <div className="global-toast" role="status" aria-live="polite">
            <span className="global-toast-icon">
              <Icon name="check" size={14} />
            </span>
            <span>{toastMessage}</span>
            <button type="button" onClick={() => setToastMessage(null)} aria-label="Cerrar notificación">
              <Icon name="x" size={13} />
            </button>
          </div>
        )}

        {tab === 'En vivo' && (
          <>
            <div className="modebar">
              <span className="mode-label">Dinámicas</span>
              <div className="modebar-pills">
                {EVENT_NAMES.map((name) => (
                  <button
                    type="button"
                    key={name}
                    className={`${state.selectedEvent === name ? 'mode-active' : ''} ${
                      state.activeEvent === name ? 'event-running' : ''
                    }`}
                    onClick={() => setState((prev) => ({ ...prev, selectedEvent: name }))}
                  >
                    <Icon name={EVENT_ICONS[name]} size={14} />
                    <span>{name}</span>
                    {state.activeEvent === name && <i title="Activo en sala" />}
                  </button>
                ))}
              </div>
              <span className="round-status">
                <i />
                En vivo: <strong>{state.activeEvent}</strong>
              </span>
            </div>

            <div className={`event-context ${selectedActive ? 'is-active' : ''}`}>
              <span className="event-context-dot" aria-hidden="true" />
              <div className="event-context-copy">
                <span>{selectedActive ? 'OPERANDO EN SALA' : 'MODO VISTA PREVIA'}</span>
                <strong>
                  {selectedActive
                    ? `${state.selectedEvent} en ${state.room} · ${state.participants.filter((p) => p.active).length} miembros activos`
                    : `${state.activeEvent} sigue recolectando en segundo plano mientras revisas ${state.selectedEvent}`}
                </strong>
              </div>
              <div className="event-context-actions">
                <Button
                  icon="users"
                  onClick={() => setManagingRooms(true)}
                >
                  Salas ({(state.rooms ?? []).length})
                </Button>
                <Button
                  icon="copy"
                  onClick={() => handleApplyToAll(state.selectedEvent)}
                >
                  Aplicar reglas a todos
                </Button>
                {!selectedActive && (
                  <Button
                    tone="primary"
                    icon="play"
                    onClick={() => setPendingEvent(state.selectedEvent)}
                  >
                    Activar {state.selectedEvent}
                  </Button>
                )}
              </div>
            </div>

            {state.selectedEvent === 'Activaciones' ? (
              <ActivationsView
                state={state}
                isActive={selectedActive}
                flashParticipantId={flashParticipantId}
                simulation={simConfig}
                onStartSimulation={handleStartSimulation}
                onStopSimulation={handleStopSimulation}
                onSimulateBurst={handleSimulateBurst}
                onSimulateTapTap={handleSimulateTapTap}
                onAdjust={setAdjusting}
                onQuickAdjust={(id, delta) => handleQuickAdjust(id, delta, 'Activaciones')}
                onAssignParticipantGift={handleAssignParticipantGift}
                onAutoAssignRoomGifts={handleAutoAssignRoomGifts}
                onResetRound={handleResetActivationsRound}
                onSyncParticipant={handleSyncParticipantTikTok}
                onSyncAllParticipants={handleSyncAllParticipantsTikTok}
                syncingParticipantId={syncingParticipantId}
                syncingAllParticipants={syncingAllParticipants}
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

        {tab === 'Historial' && (
          <HistoryView
            state={state}
            sessionSeconds={sessionSeconds}
            onCreateBackupSnapshot={handleCreateBackupSnapshot}
          />
        )}

        {tab === 'Configuración' && (
          <ConfigurationView
            state={state}
            onEditParticipants={() => setEditingParticipants(true)}
            onOpenCatalog={() => setEditingCatalog(true)}
            onAddParticipant={(handle, name, meta) =>
              handleAddParticipant(handle, name, 'rosa', meta)
            }
            onUpdateParticipant={handleUpdateParticipant}
            onToggleParticipant={handleToggleParticipant}
            onSyncParticipant={handleSyncParticipantTikTok}
            onSyncAllParticipants={handleSyncAllParticipantsTikTok}
            syncingParticipantId={syncingParticipantId}
            syncingAllParticipants={syncingAllParticipants}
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
            <select
              aria-label="Seleccionar sala de TikTok"
              className="room-switcher-select"
              value={state.room}
              onChange={(e) => handleSwitchRoom(e.target.value)}
            >
              {(state.rooms && state.rooms.length > 0
                ? state.rooms
                : createInitialRooms(state.participants)
              ).map((r) => (
                <option key={r.id} value={r.handle}>
                  {r.handle} ({r.participants.length})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="room-add-chip"
              onClick={() => setManagingRooms(true)}
              title="Gestionar o añadir otra sala de TikTok"
            >
              + Sala
            </button>
          </div>
        </div>

        <span className="divider" />

        <TikTokConnector
          room={state.room}
          onRoomLinked={(handle, profile) => {
            if (handle.toLowerCase() !== state.room.toLowerCase()) {
              handleSwitchRoom(handle)
            }
            if (profile?.found) {
              showToast(
                `Conectando a ${profile.displayName} (${handle})${
                  profile.isLive ? ' · ¡En vivo!' : ''
                }`,
              )
            }
          }}
        />

        <span className={`sync-pill ${syncStatus}`}>
          {syncStatus === 'saving'
            ? 'Guardando…'
            : syncStatus === 'error'
              ? 'Error al guardar'
              : 'Guardado en SQLite'}
        </span>

        <div className="session-time">
          <span>Tiempo de sesión</span>
          <strong>{formatClock(sessionSeconds, true)}</strong>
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
          onSyncParticipant={handleSyncParticipantTikTok}
          onSyncAllParticipants={handleSyncAllParticipantsTikTok}
          syncingParticipantId={syncingParticipantId}
          syncingAllParticipants={syncingAllParticipants}
          onRemove={handleRemoveParticipant}
        />
      )}

      {editingCatalog && (
        <GiftCatalogDrawer
          catalog={state.giftCatalog}
          remoteGifts={remoteGifts}
          loadingRemote={loadingRemoteGifts}
          onRefreshRemote={() => void loadTikTokGiftIcons(true)}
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

      {managingRooms && (
        <RoomManagerDrawer
          rooms={syncRoomMembers(state.rooms, state.room, state.participants)}
          activeRoomHandle={state.room}
          onClose={() => setManagingRooms(false)}
          onSelectRoom={handleSwitchRoom}
          onAddRoom={handleAddRoom}
          onSyncRoom={handleSyncRoomTikTok}
          onSyncAllRooms={handleSyncAllRoomsTikTok}
          onDeleteRoom={handleDeleteRoom}
          syncingRoomId={syncingRoomId}
          syncingAllRooms={syncingAllRooms}
        />
      )}
    </div>
  )
}

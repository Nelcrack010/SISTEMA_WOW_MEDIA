'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { logoutAction } from '@/app/(frontend)/actions'
import {
  EVENT_NAMES,
  addToEventScores,
  advanceGoalLevelIfReached,
  appendCollectionHistory,
  buildParticipantBreakdown,
  classifyGiftCategory,
  createInitialExtrasState,
  createInitialLiveState,
  createInitialRooms,
  formatClock,
  getGiftBundleMultiplier,
  getLiveRemainingSeconds,
  getParticipantEventScore,
  getTeamNames,
  isGiftTriggerIconForParticipant,
  isMetasCollecting,
  normalizeDonorHandleKey,
  pickUnusedActivationGift,
  resetEventScoreBoard,
  resolveGiftRouting,
  resolveMultiPkParticipants,
} from '@/lib/wowmedia-defaults'
import type {
  DashboardUser,
  EventConfigItem,
  EventName,
  ExtrasState,
  GiftCatalogItem,
  ManagedUser,
  ObsWidgetConfig,
  Participant,
  RoomInfo,
  SessionReportRecord,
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
import { UserView } from './dashboard/UserView'
import { WidgetsView } from './dashboard/WidgetsView'
import { ExtrasView } from './dashboard/ExtrasView'
import { TikTokConnector } from './dashboard/TikTokConnector'
import { Avatar, Button, Icon, normalizeGiftKey, type IconName } from './dashboard/ui'

const TABS: { name: Tab; icon: IconName }[] = [
  { name: 'En vivo', icon: 'live' },
  { name: 'Configuración', icon: 'settings' },
  { name: 'Widgets OBS', icon: 'monitor' },
  { name: 'Extras', icon: 'sparkles' },
  { name: 'Reportes', icon: 'report' },
  { name: 'Usuario', icon: 'users' },
]

const EVENT_ICONS: Record<EventName, IconName> = {
  Activaciones: 'sparkles',
  VS: 'swords',
  'Multi PK': 'users',
  Equipos: 'shield',
  Metas: 'target',
  'Papa Quemada': 'flame',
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
      const roomParam = encodeURIComponent(stateRef.current.room.replace(/^@+/, ''))
      const res = await fetch(
        `/api/wowmedia/tiktok-gifts?limit=2000&username=${roomParam}${notify ? '&refresh=1' : ''}`,
        { cache: 'no-store' },
      )
      if (!res.ok) return
      const data = (await res.json()) as {
        gifts?: TikTokRemoteGift[]
        matchedByName?: Record<string, TikTokRemoteGift>
      }
      if (Array.isArray(data.gifts) && data.gifts.length > 0) {
        setRemoteGifts(data.gifts)
      }
      const matched = data.matchedByName ?? {}
      const remoteById = new Map((data.gifts ?? []).map((g) => [g.id, g]))
      if (Object.keys(matched).length === 0 && remoteById.size === 0) return

      setState((prev) => {
        let changed = false
        const nextCatalog = prev.giftCatalog.map((item) => {
          const hit =
            matched[normalizeGiftKey(item.name)] ??
            (item.tiktokGiftId ? remoteById.get(item.tiktokGiftId) : undefined)
          if (!hit) return item
          const multiplier = getGiftBundleMultiplier(item.name)
          const realCoins = hit.diamonds > 0 ? hit.diamonds * multiplier : item.points
          const nextCategory = classifyGiftCategory(realCoins)
          if (
            item.iconUrl === hit.iconUrl &&
            item.tiktokGiftId === hit.id &&
            item.diamonds === realCoins &&
            item.points === realCoins &&
            item.category === nextCategory
          ) {
            return item
          }
          changed = true
          return {
            ...item,
            iconUrl: hit.iconUrl,
            tiktokGiftId: hit.id,
            diamonds: realCoins,
            points: realCoins,
            category: nextCategory,
          }
        })

        const iconForGift = (giftName: string, tiktokGiftId?: number) => {
          const key = normalizeGiftKey(giftName)
          return (
            (tiktokGiftId ? remoteById.get(tiktokGiftId)?.iconUrl : undefined) ??
            matched[key]?.iconUrl ??
            nextCatalog.find((g) => normalizeGiftKey(g.name) === key)?.iconUrl ??
            (data.gifts ?? []).find((g) => normalizeGiftKey(g.name) === key)?.iconUrl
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

        const nextGiftEvents = prev.giftEvents.map((ev) => {
          if (ev.giftIconUrl) return ev
          const resolvedIcon = iconForGift(ev.gift, ev.tiktokGiftId)
          if (!resolvedIcon) return ev
          changed = true
          return { ...ev, giftIconUrl: resolvedIcon }
        })

        if (!changed) return prev

        return {
          ...prev,
          giftCatalog: nextCatalog,
          participants: nextParticipants,
          rooms: nextRooms,
          giftEvents: nextGiftEvents,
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

  function handleAssignParticipantGift(
    participantId: number,
    giftName: string,
    iconUrl?: string,
    meta?: { tiktokGiftId?: number; diamonds?: number },
  ) {
    const snapPerson = stateRef.current.participants.find((p) => p.id === participantId)
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const key = normalizeGiftKey(giftName)
      const existingCatalog =
        (meta?.tiktokGiftId
          ? prev.giftCatalog.find((g) => g.tiktokGiftId === meta.tiktokGiftId)
          : undefined) ?? prev.giftCatalog.find((g) => normalizeGiftKey(g.name) === key)

      let nextCatalog = prev.giftCatalog
      let resolvedIcon = iconUrl ?? existingCatalog?.iconUrl

      // Si el regalo vino de la lista global de TikTok y aún no estaba en el catálogo local, añadirlo
      if (!existingCatalog && (iconUrl || meta?.tiktokGiftId)) {
        const nextId = Math.max(0, ...prev.giftCatalog.map((g) => g.id)) + 1
        const coins = Math.max(1, meta?.diamonds ?? 1)
        nextCatalog = [
          ...prev.giftCatalog,
          {
            id: nextId,
            name: giftName,
            points: coins,
            diamonds: coins,
            category: classifyGiftCategory(coins),
            iconUrl,
            tiktokGiftId: meta?.tiktokGiftId,
          },
        ]
      } else if (existingCatalog && (iconUrl || meta?.tiktokGiftId)) {
        nextCatalog = prev.giftCatalog.map((g) =>
          g.id === existingCatalog.id
            ? {
                ...g,
                iconUrl: iconUrl ?? g.iconUrl,
                tiktokGiftId: meta?.tiktokGiftId ?? g.tiktokGiftId,
                diamonds:
                  meta?.diamonds && meta.diamonds > 0 ? meta.diamonds : g.diamonds,
              }
            : g,
        )
        resolvedIcon = iconUrl ?? existingCatalog.iconUrl
      }

      return {
        ...prev,
        giftCatalog: nextCatalog,
        participants: prev.participants.map((p) =>
          p.id === participantId
            ? {
                ...p,
                gift: giftName,
                giftIconUrl: resolvedIcon,
              }
            : p,
        ),
      }
    })

    if (snapPerson) {
      const coinsLabel =
        typeof meta?.diamonds === 'number' && meta.diamonds > 0
          ? ` (${meta.diamonds.toLocaleString('es-CO')} ${meta.diamonds === 1 ? 'moneda' : 'monedas'})`
          : ''
      showToast(`${giftName}${coinsLabel} asignado a ${snapPerson.name}.`)
    }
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

        // Si el servidor fusionó regalos/likes nuevos de TikTok durante el PUT, reflejarlos de inmediato
        const latestLocal = stateRef.current
        if (
          saved.totalEventsCount > latestLocal.totalEventsCount ||
          saved.giftEvents.length > latestLocal.giftEvents.length ||
          (saved.collectionHistory?.length ?? 0) > (latestLocal.collectionHistory?.length ?? 0)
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
            eventScores: saved.eventScores ?? prev.eventScores,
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
      version: Math.max(state.version ?? 0, clientVersionRef.current),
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
      // Checkpoint espaciado (endsAt ya está fijado en SQLite al iniciar el reloj)
      const activeTimer = state.timers[state.activeEvent]
      const activeMech = state.mechanics[state.activeEvent]
      const hasActiveTick = activeTimer.status === 'running' || activeMech.multiplierActive
      if (
        hasActiveTick &&
        !isSavingRef.current &&
        !pendingSaveRef.current &&
        Date.now() - lastBgCheckpointRef.current >= 15000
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
      // Evitar escrituras redundantes si no hay cambios pendientes ni diferencias reales
      const hasPendingChanges =
        pendingSaveRef.current || buildSyncFingerprint(snapshot) !== lastSavedJson.current
      if (!hasPendingChanges || isSavingRef.current) return

      try {
        const body = JSON.stringify({ state: snapshot })
        const bodyBytes =
          typeof TextEncoder !== 'undefined'
            ? new TextEncoder().encode(body).byteLength
            : body.length
        // El navegador rechaza fetch(..., { keepalive: true }) si el payload supera ~64 KB
        const canUseKeepalive = bodyBytes <= 60_000
        void fetch('/api/wowmedia/state', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body,
          keepalive: canUseKeepalive,
        }).catch(() => {
          // Ignorar errores de red al ocultar o cerrar la pestaña
        })
      } catch {
        // Ignorar errores al serializar o cerrar la pestaña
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
          const extraDelta =
            remote.goals && typeof remote.goals.extraTimeAddedSeconds === 'number'
              ? Math.max(0, remote.goals.extraTimeAddedSeconds - prev.goals.extraTimeAddedSeconds)
              : 0
          const prevMetasTimer = prev.timers.Metas
          const nowMs = Date.now()
          const nextMetasTimer =
            extraDelta > 0
              ? {
                  ...prevMetasTimer,
                  remainingSeconds: getLiveRemainingSeconds(prevMetasTimer, nowMs) + extraDelta,
                  endsAt:
                    prevMetasTimer.status === 'running'
                      ? Math.max(nowMs, prevMetasTimer.endsAt ?? nowMs) + extraDelta * 1000
                      : prevMetasTimer.endsAt,
                }
              : prevMetasTimer
          const nextMerged: WowmediaLiveState = {
            ...prev,
            version: remote.version,
            updatedAt: remote.updatedAt,
            room: remote.room || prev.room,
            giftEvents: remote.giftEvents,
            collectionHistory: remote.collectionHistory ?? prev.collectionHistory,
            totalEventsCount: Math.max(prev.totalEventsCount, remote.totalEventsCount),
            participants: remote.participants,
            donorIconActivations: remote.donorIconActivations ?? prev.donorIconActivations,
            eventScores: remote.eventScores ?? prev.eventScores,
            goals: remote.goals ?? prev.goals,
            // Nunca revertir el reloj local hacia atrás desde un snapshot guardado
            timers: extraDelta > 0 ? { ...prev.timers, Metas: nextMetasTimer } : prev.timers,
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

  function finalizeCompetitionRound(
    prev: WowmediaLiveState,
    event: EventName,
    remainingSecondsOverride?: number,
  ): WowmediaLiveState {
    const curr = prev.timers[event]
    if (curr.status === 'finished') return prev

    const cfgDur = prev.configs[event].durationSeconds
    const effectiveRemaining =
      typeof remainingSecondsOverride === 'number'
        ? remainingSecondsOverride
        : curr.remainingSeconds

    const activeAll = prev.participants.filter((p) => p.active)
    const contenders =
      event === 'VS'
        ? activeAll.filter(
            (p) =>
              p.id === prev.vs.leftParticipantId ||
              p.id === prev.vs.rightParticipantId,
          )
        : event === 'Multi PK'
          ? resolveMultiPkParticipants(prev).assigned
          : activeAll

    const scoredContenders = (contenders.length > 0 ? contenders : activeAll)
      .map((p) => ({ person: p, score: getParticipantEventScore(prev, event, p) }))
      .sort((a, b) => b.score - a.score || a.person.id - b.person.id)

    const topScore = scoredContenders[0]?.score ?? 0
    const isTie =
      scoredContenders.length > 1 && scoredContenders[1].score === topScore
    const winnerPerson =
      (event === 'VS' || event === 'Multi PK') && topScore > 0 && !isTie
        ? scoredContenders[0].person
        : null

    // Sumar +1 partida ganada automáticamente al ganador único de VS / Multi PK
    const nextParticipants = winnerPerson
      ? prev.participants.map((p) =>
          p.id === winnerPerson.id ? { ...p, wins: p.wins + 1 } : p,
        )
      : prev.participants

    const totalDiamonds = scoredContenders.reduce((sum, item) => sum + item.score, 0)
    const topWinner = winnerPerson
      ? winnerPerson.name
      : isTie && topScore > 0
        ? 'Empate'
        : scoredContenders[0]?.person.name ?? 'Sin ganadora'

    const breakdown = scoredContenders.map(({ person, score }) => ({
      id: person.id,
      name: person.name,
      user: person.user,
      score,
      wins: winnerPerson && winnerPerson.id === person.id ? person.wins + 1 : person.wins,
    }))

    const nowLabel = new Date().toLocaleTimeString('es-CO', {
      hour: '2-digit',
      minute: '2-digit',
    })
    const roomKey = prev.room.trim().toLowerCase()
    const newSession = {
      id: `ses-${Date.now()}`,
      dateLabel: `Hoy ${nowLabel} · Fin ${event}`,
      room: prev.room,
      mode: event,
      durationLabel: formatClock(Math.max(1, cfgDur - effectiveRemaining), true),
      diamonds: totalDiamonds,
      winner: topWinner,
      status: 'Completada' as const,
      unassignedCount: prev.giftEvents.filter(
        (g) =>
          g.participantId === 0 &&
          (!g.room || g.room.trim().toLowerCase() === roomKey),
      ).length,
      eventsCount: prev.totalEventsCount,
      reason: `Finalización de ${event} (Ronda ${curr.round})`,
      participantBreakdown: breakdown,
    }

    const nextHistory = appendCollectionHistory(prev.collectionHistory, {
      room: prev.room,
      mode: event,
      round: curr.round,
      kind: 'round_finish',
      participantId: winnerPerson?.id ?? scoredContenders[0]?.person.id ?? 0,
      participantName: topWinner,
      participantUser: winnerPerson?.user ?? scoredContenders[0]?.person.user ?? '—',
      donorOrActor: user.name || 'Operador',
      detail: winnerPerson
        ? `Finalizó ${event} · Ganó ${winnerPerson.name} (+1 partida ganada) · ${totalDiamonds.toLocaleString('es-CO')} pts`
        : `Finalizó ${event} · ${topWinner} · Total: ${totalDiamonds.toLocaleString('es-CO')} pts`,
      pointsDelta: 0,
      resultingScore: totalDiamonds,
    })

    return {
      ...prev,
      participants: nextParticipants,
      collectionHistory: nextHistory,
      timers: {
        ...prev.timers,
        [event]: { ...curr, remainingSeconds: effectiveRemaining, status: 'finished', endsAt: undefined },
      },
      sessions: [newSession, ...prev.sessions.slice(0, 39)],
    }
  }

  // Reloj de sesión (aislado del estado persistido) y temporizadores en vivo (1 segundo)
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (stateRef.current.connected && !stateRef.current.collectionPaused) {
        setSessionSeconds((prev) => prev + 1)
      }

      setState((prev) => {
        const activeEv = prev.activeEvent
        const activeTimer = prev.timers[activeEv]
        const activeMech = prev.mechanics[activeEv]

        const shouldTickTimer =
          activeEv !== 'Activaciones' &&
          activeTimer.status === 'running' &&
          activeTimer.remainingSeconds > 0
        const isPaused = activeEv !== 'Activaciones' && activeTimer.status === 'paused'
        const shouldTickMult =
          !isPaused && activeMech.multiplierActive && activeMech.multiplierSecondsLeft > 0

        if (!shouldTickTimer && !shouldTickMult) {
          return prev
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

        if (shouldTickTimer) {
          const nowMs = Date.now()
          const hasFixedEnd = typeof activeTimer.endsAt === 'number' && Number.isFinite(activeTimer.endsAt)
          const nextRem = hasFixedEnd
            ? getLiveRemainingSeconds(activeTimer, nowMs)
            : Math.max(0, activeTimer.remainingSeconds - 1)
          const nextEndsAt = hasFixedEnd ? activeTimer.endsAt : nowMs + nextRem * 1000
          if (nextRem <= 0) {
            const withMech = shouldTickMult
              ? { ...prev, mechanics: { ...prev.mechanics, [activeEv]: nextMech } }
              : prev
            return finalizeCompetitionRound(withMech, activeEv, 0)
          }
          if (nextRem === activeTimer.remainingSeconds && !shouldTickMult && hasFixedEnd) {
            return prev
          }
          return {
            ...prev,
            timers: {
              ...prev.timers,
              [activeEv]: { ...activeTimer, remainingSeconds: nextRem, status: 'running', endsAt: nextEndsAt },
            },
            mechanics: shouldTickMult ? { ...prev.mechanics, [activeEv]: nextMech } : prev.mechanics,
          }
        }

        return {
          ...prev,
          mechanics: shouldTickMult ? { ...prev.mechanics, [activeEv]: nextMech } : prev.mechanics,
        }
      })
    }, 1000)

    return () => window.clearInterval(interval)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function checkAndAdvanceGoalLevel(
    prev: WowmediaLiveState,
    nextParticipants: Participant[],
    nextEventScores = prev.eventScores,
  ): WowmediaLiveState {
    return advanceGoalLevelIfReached(prev, nextParticipants, nextEventScores).state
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
      const nextEventScores =
        prev.activeEvent !== 'Activaciones'
          ? addToEventScores(prev.eventScores, prev.activeEvent, participantId, appliedDelta)
          : prev.eventScores
      const isPotatoCurrent =
        prev.activeEvent === 'Papa Quemada' && prev.potato.currentTurnParticipantId === participantId
      const nextTurnScore = isPotatoCurrent
        ? Math.max(0, prev.potato.turnScore + appliedDelta)
        : prev.potato.turnScore
      const updated = checkAndAdvanceGoalLevel(prev, nextParticipants, nextEventScores)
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
      const currTimer = prev.timers.Activaciones
      const breakdown = buildParticipantBreakdown(prev.participants)
      const nowLabel = new Date().toLocaleTimeString('es-CO', {
        hour: '2-digit',
        minute: '2-digit',
      })
      const newSession = {
        id: `ses-${Date.now()}`,
        dateLabel: `Hoy ${nowLabel} · Activaciones`,
        room: prev.room,
        mode: 'Activaciones' as const,
        durationLabel: 'Sin límite',
        diamonds: totalDiamonds,
        winner: topWinner,
        status: 'Completada' as const,
        unassignedCount: prev.giftEvents.filter(
          (g) => g.participantId === 0 && g.room.toLowerCase() === prev.room.toLowerCase(),
        ).length,
        eventsCount: prev.totalEventsCount,
        reason: 'Guardado y reinicio de puntajes en Activaciones',
        participantBreakdown: breakdown,
      }

      const nextHistory = appendCollectionHistory(prev.collectionHistory, {
        room: prev.room,
        mode: 'Activaciones',
        round: 1,
        kind: 'round_reset',
        participantId: activePlayers[0]?.id ?? 0,
        participantName: topWinner,
        participantUser: activePlayers[0]?.user ?? '—',
        donorOrActor: user.name || 'Operador',
        detail: `Guardado y reinicio de puntajes en Activaciones (${totalDiamonds.toLocaleString('es-CO')} pts)`,
        pointsDelta: 0,
        resultingScore: totalDiamonds,
      })

      const resetParticipants = prev.participants.map((p) => ({
        ...p,
        score: 0,
        eliminatedFromGoals: false,
      }))
      return {
        ...prev,
        participants: resetParticipants,
        donorIconActivations: {},
        rooms: syncRoomMembers(prev.rooms, prev.room, resetParticipants),
        collectionHistory: nextHistory,
        timers: {
          ...prev.timers,
          Activaciones: {
            ...currTimer,
            remainingSeconds: prev.configs.Activaciones.durationSeconds,
            status: 'idle',
            round: 1,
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
    const currentTotal = stateRef.current.participants
      .filter((p) => p.active)
      .reduce((sum, p) => sum + p.score, 0)
    if (currentTotal <= 0) {
      showToast('No hay puntos mayores a 0 en Activaciones para guardar en este momento.')
      return
    }
    forceImmediateSaveRef.current = true
    setState((prev) => {
      // El historial guarda siempre la tabla persistente de Activaciones
      const ev: EventName = 'Activaciones'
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
        durationLabel:
          ev === 'Activaciones'
            ? 'Sin límite'
            : formatClock(Math.max(1, cfgDur - currTimer.remainingSeconds), true),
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
    showToast('Puntos actuales guardados en el historial de Activaciones.')
  }

  /**
   * Coloca nuevamente el puntaje histórico guardado a un único participante.
   */
  function handleRestoreParticipantScore(payload: {
    room: string
    participantId: number
    name: string
    user: string
    score: number
    wins?: number
    sourceLabel: string
  }) {
    const snap = stateRef.current
    const snapRooms = syncRoomMembers(snap.rooms, snap.room, snap.participants)
    const snapTargetRoom = snapRooms.find(
      (r) => r.handle.toLowerCase() === payload.room.toLowerCase(),
    )
    const snapParticipants = snapTargetRoom?.participants ?? snap.participants
    const userKey = payload.user.trim().toLowerCase()

    // Priorizar coincidencia exacta por @usuario para evitar colisiones de IDs reutilizados
    const resolvedTarget =
      (userKey && userKey !== '—'
        ? snapParticipants.find((p) => p.user.trim().toLowerCase() === userKey)
        : undefined) ?? snapParticipants.find((p) => p.id === payload.participantId)

    if (!resolvedTarget) {
      showToast(`No se encontró a ${payload.name} en la sala ${payload.room}.`)
      return
    }

    const matchedId = resolvedTarget.id
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const currentRooms = syncRoomMembers(prev.rooms, prev.room, prev.participants)
      const targetRoomObj = currentRooms.find(
        (r) => r.handle.toLowerCase() === payload.room.toLowerCase(),
      )
      const targetRoomHandle = targetRoomObj?.handle ?? prev.room
      const baseParticipants = targetRoomObj?.participants ?? prev.participants

      const targetIndex =
        (userKey && userKey !== '—'
          ? baseParticipants.findIndex((p) => p.user.trim().toLowerCase() === userKey)
          : -1) !== -1
          ? baseParticipants.findIndex((p) => p.user.trim().toLowerCase() === userKey)
          : baseParticipants.findIndex((p) => p.id === payload.participantId)

      if (targetIndex === -1) return prev

      const actualTargetId = baseParticipants[targetIndex].id
      const updatedParticipants = baseParticipants.map((p, idx) =>
        idx === targetIndex
          ? {
              ...p,
              score: payload.score,
              wins: typeof payload.wins === 'number' ? payload.wins : p.wins,
              active: p.active || payload.score > 0,
            }
          : p,
      )

      const restoredRooms = syncRoomMembers(currentRooms, targetRoomHandle, updatedParticipants)
      const nextHistory = appendCollectionHistory(prev.collectionHistory, {
        room: targetRoomHandle,
        mode: prev.activeEvent,
        round: prev.timers[prev.activeEvent]?.round ?? 1,
        kind: 'backup_snapshot',
        participantId: actualTargetId,
        participantName: payload.name,
        participantUser: payload.user,
        donorOrActor: user.name || 'Operador',
        detail: `Puntaje de Activaciones colocado desde ${payload.sourceLabel} (${payload.score.toLocaleString('es-CO')} pts)`,
        pointsDelta: 0,
        resultingScore: payload.score,
      })

      return {
        ...prev,
        room: targetRoomHandle,
        participants: updatedParticipants,
        rooms: restoredRooms,
        collectionHistory: nextHistory,
      }
    })

    triggerFlash(matchedId)
    showToast(
      `Activaciones · ${payload.name} restaurado/a: ${payload.score.toLocaleString('es-CO')} pts.`,
    )
  }

  /**
   * Restaura en un solo paso los puntajes guardados de varios participantes (p. ej. últimos puntajes automáticos).
   */
  function handleRestoreManyScores(
    room: string,
    rows: Array<{
      participantId: number
      name: string
      user: string
      score: number
      wins?: number
    }>,
    sourceLabel: string,
  ) {
    if (rows.length === 0) return
    forceImmediateSaveRef.current = true
    let restoredCount = 0
    const totalPts = rows.reduce((sum, r) => sum + r.score, 0)

    setState((prev) => {
      const currentRooms = syncRoomMembers(prev.rooms, prev.room, prev.participants)
      const targetRoomObj = currentRooms.find(
        (r) => r.handle.toLowerCase() === room.toLowerCase(),
      )
      const targetRoomHandle = targetRoomObj?.handle ?? prev.room
      const baseParticipants = targetRoomObj?.participants ?? prev.participants

      const byUser = new Map(
        rows
          .filter((r) => r.user && r.user !== '—')
          .map((r) => [r.user.trim().toLowerCase(), r]),
      )
      const byId = new Map(rows.map((r) => [r.participantId, r]))

      const updatedParticipants = baseParticipants.map((p) => {
        const hit = byUser.get(p.user.trim().toLowerCase()) ?? byId.get(p.id)
        if (!hit) return p
        restoredCount += 1
        return {
          ...p,
          score: hit.score,
          wins: typeof hit.wins === 'number' ? hit.wins : p.wins,
          active: p.active || hit.score > 0,
        }
      })

      if (restoredCount === 0) return prev

      const restoredRooms = syncRoomMembers(currentRooms, targetRoomHandle, updatedParticipants)
      const leader = [...updatedParticipants]
        .filter((p) => p.active)
        .sort((a, b) => b.score - a.score)[0]

      const nextHistory = appendCollectionHistory(prev.collectionHistory, {
        room: targetRoomHandle,
        mode: 'Activaciones',
        round: prev.timers.Activaciones?.round ?? 1,
        kind: 'backup_snapshot',
        participantId: leader?.id ?? 0,
        participantName: leader?.name ?? '—',
        participantUser: leader?.user ?? '—',
        donorOrActor: user.name || 'Operador',
        detail: `Restaurados ${restoredCount} participantes en Activaciones desde ${sourceLabel} (${totalPts.toLocaleString('es-CO')} pts)`,
        pointsDelta: 0,
        resultingScore: totalPts,
      })

      return {
        ...prev,
        room: targetRoomHandle,
        participants: updatedParticipants,
        rooms: restoredRooms,
        collectionHistory: nextHistory,
      }
    })

    showToast(
      `Tabla de Activaciones restaurada desde ${sourceLabel} (${totalPts.toLocaleString('es-CO')} pts).`,
    )
  }

  /**
   * Restaura los puntajes y wins de un corte o cierre guardado en el Historial,
   * creando previamente un respaldo automático del estado actual para poder revertir.
   */
  function handleRestoreSessionSnapshot(session: SessionReportRecord) {
    const savedRows = session.participantBreakdown ?? []
    if (savedRows.length === 0) {
      showToast('Este registro no tiene desglose por participante para restaurar.')
      return
    }

    forceImmediateSaveRef.current = true
    setState((prev) => {
      const currentRooms = syncRoomMembers(prev.rooms, prev.room, prev.participants)
      const currentTotal = prev.participants
        .filter((p) => p.active)
        .reduce((sum, p) => sum + p.score, 0)
      const nowLabel = new Date().toLocaleTimeString('es-CO', {
        hour: '2-digit',
        minute: '2-digit',
      })

      // Respaldo automático del estado previo antes de restaurar (solo si tiene puntos)
      const safetyBackup: SessionReportRecord | null =
        currentTotal > 0
          ? {
              id: `ses-pre-restore-${Date.now()}`,
              dateLabel: `Hoy ${nowLabel} · Pre-restauración`,
              room: prev.room,
              mode: prev.activeEvent,
              durationLabel:
                prev.activeEvent === 'Activaciones'
                  ? 'Sin límite'
                  : formatClock(
                      Math.max(
                        1,
                        prev.configs[prev.activeEvent].durationSeconds -
                          prev.timers[prev.activeEvent].remainingSeconds,
                      ),
                      true,
                    ),
              diamonds: currentTotal,
              winner:
                [...prev.participants]
                  .filter((p) => p.active)
                  .sort((a, b) => b.score - a.score)[0]?.name ?? 'Sin líder',
              status: 'Respaldo',
              unassignedCount: prev.giftEvents.filter((g) => g.participantId === 0).length,
              eventsCount: prev.totalEventsCount,
              reason: `Respaldo automático antes de restaurar "${session.dateLabel}"`,
              participantBreakdown: buildParticipantBreakdown(prev.participants),
            }
          : null

      const targetRoomObj = currentRooms.find(
        (r) => r.handle.toLowerCase() === session.room.toLowerCase(),
      )
      const targetRoomHandle = targetRoomObj?.handle ?? prev.room
      const baseParticipants = targetRoomObj?.participants ?? prev.participants

      const byUser = new Map(savedRows.map((row) => [row.user.trim().toLowerCase(), row]))
      const byId = new Map(savedRows.map((row) => [row.id, row]))

      const restoredParticipants = baseParticipants.map((p) => {
        const hit = byUser.get(p.user.trim().toLowerCase()) ?? byId.get(p.id)
        if (!hit) {
          return { ...p, score: 0 }
        }
        return {
          ...p,
          score: hit.score,
          wins: hit.wins,
          active: p.active || hit.score > 0,
        }
      })

      const restoredRooms = syncRoomMembers(currentRooms, targetRoomHandle, restoredParticipants)
      const leader = [...restoredParticipants]
        .filter((p) => p.active)
        .sort((a, b) => b.score - a.score)[0]

      const nextHistory = appendCollectionHistory(prev.collectionHistory, {
        room: targetRoomHandle,
        mode: 'Activaciones',
        round: prev.timers.Activaciones?.round ?? 1,
        kind: 'backup_snapshot',
        participantId: leader?.id ?? 0,
        participantName: leader?.name ?? session.winner,
        participantUser: leader?.user ?? '—',
        donorOrActor: user.name || 'Operador',
        detail: `Restaurado corte de Activaciones "${session.dateLabel}" (${session.diamonds.toLocaleString('es-CO')} pts)`,
        pointsDelta: 0,
        resultingScore: session.diamonds,
      })

      return {
        ...prev,
        room: targetRoomHandle,
        participants: restoredParticipants,
        rooms: restoredRooms,
        collectionHistory: nextHistory,
        sessions: safetyBackup ? [safetyBackup, ...prev.sessions.slice(0, 39)] : prev.sessions,
        mechanics: {
          ...prev.mechanics,
          Activaciones: {
            ...prev.mechanics.Activaciones,
            frozen: false,
            frozenScores: {},
          },
        },
      }
    })

    showToast(
      `Tabla de Activaciones restaurada (${session.diamonds.toLocaleString('es-CO')} pts). Las demás dinámicas no se modificaron.`,
    )
  }

  function handleSetAutoAssignTarget(targetId: number | null) {
    forceImmediateSaveRef.current = true
    setState((prev) => ({
      ...prev,
      autoAssignTargetId: targetId && targetId > 0 ? targetId : null,
    }))
    if (targetId && targetId > 0) {
      const target = stateRef.current.participants.find((p) => p.id === targetId)
      showToast(
        target
          ? `Regalos nuevos se asignarán automáticamente solo a ${target.name}.`
          : 'Auto-asignación fija activada.',
      )
    } else {
      showToast('Auto-asignación inteligente activa (destinatario, icono o @usuario).')
    }
  }

  function handleAutoAssignRoomGifts() {
    const snap = stateRef.current
    // Evaluar en orden cronológico para que un icono activador habilite los regalos más grandes posteriores
    const previewActivations: Record<string, number> = { ...(snap.donorIconActivations ?? {}) }
    let previewMatchedCount = 0
    for (let i = snap.giftEvents.length - 1; i >= 0; i -= 1) {
      const e = snap.giftEvents[i]
      if (e.participantId !== 0) continue
      if (e.room && e.room.toLowerCase() !== snap.room.toLowerCase()) continue
      const routing = resolveGiftRouting(
        { ...snap, donorIconActivations: previewActivations },
        {
          donorHandle: e.donor,
          giftName: e.gift,
          tiktokGiftId: e.tiktokGiftId,
          receiverUser: e.receiverUser,
          receiverName: e.receiverName,
        },
      )
      if (!routing.participant) continue
      previewMatchedCount += 1
      if (routing.triggeredIcon) {
        const donorKey = normalizeDonorHandleKey(e.donor)
        if (donorKey) previewActivations[donorKey] = routing.participant.id
      }
    }

    if (previewMatchedCount === 0) {
      showToast('Ningún regalo pendiente coincide con destinatario, icono activador, @usuario ni modo foco.')
      return
    }

    forceImmediateSaveRef.current = true
    setState((prev) => {
      const bonusById = new Map<number, number>()
      const workingActivations: Record<string, number> = { ...(prev.donorIconActivations ?? {}) }
      const matchedItems: Array<{
        donor: string
        gift: string
        points: number
        matchId: number
        matchName: string
        matchUser: string
        triggeredIcon: boolean
        reason: string | null
      }> = []
      let matchedCount = 0

      const nextEvents = [...prev.giftEvents]
      for (let i = nextEvents.length - 1; i >= 0; i -= 1) {
        const e = nextEvents[i]
        if (e.participantId !== 0) continue
        if (e.room && e.room.toLowerCase() !== prev.room.toLowerCase()) continue
        const routing = resolveGiftRouting(
          { ...prev, donorIconActivations: workingActivations },
          {
            donorHandle: e.donor,
            giftName: e.gift,
            tiktokGiftId: e.tiktokGiftId,
            receiverUser: e.receiverUser,
            receiverName: e.receiverName,
          },
        )
        const match = routing.participant
        if (!match) continue

        matchedCount += 1
        if (routing.triggeredIcon) {
          const donorKey = normalizeDonorHandleKey(e.donor)
          if (donorKey) workingActivations[donorKey] = match.id
        }
        bonusById.set(match.id, (bonusById.get(match.id) ?? 0) + e.points)
        matchedItems.push({
          donor: e.donorName?.trim() || e.donor,
          gift: e.gift,
          points: e.points,
          matchId: match.id,
          matchName: match.name,
          matchUser: match.user,
          triggeredIcon: routing.triggeredIcon,
          reason: routing.reason ?? null,
        })
        nextEvents[i] = {
          ...e,
          participantId: match.id,
          isTriggerIcon: routing.triggeredIcon || e.isTriggerIcon,
          activationSource: routing.reason ?? e.activationSource,
        }
      }

      if (matchedCount === 0) return prev

      // Preservar el icono activador (p.gift / p.giftIconUrl) asignado a cada participante
      const nextParticipants = prev.participants.map((p) => {
        const bonusPoints = bonusById.get(p.id)
        if (!bonusPoints) return p
        return {
          ...p,
          score: p.score + bonusPoints,
        }
      })

      let nextHistory = prev.collectionHistory
      for (const m of matchedItems) {
        const afterScore = nextParticipants.find((p) => p.id === m.matchId)?.score
        const suffix = m.triggeredIcon
          ? ' [icono activador]'
          : m.reason === 'icon_activation'
            ? ' [por icono activador]'
            : ''
        nextHistory = appendCollectionHistory(nextHistory, {
          room: prev.room,
          mode: prev.activeEvent,
          round: prev.timers[prev.activeEvent]?.round ?? 1,
          kind: 'assign_gift',
          participantId: m.matchId,
          participantName: m.matchName,
          participantUser: m.matchUser,
          donorOrActor: m.donor,
          detail: `Auto-asignación regalo ${m.gift}${suffix}`,
          pointsDelta: m.points,
          resultingScore: afterScore,
        })
      }

      const activeMech = prev.mechanics[prev.activeEvent]
      let nextEventScores = prev.eventScores
      if (prev.activeEvent !== 'Activaciones') {
        for (const [pId, bonusPoints] of bonusById.entries()) {
          nextEventScores = addToEventScores(nextEventScores, prev.activeEvent, pId, bonusPoints)
        }
      }
      const updated = checkAndAdvanceGoalLevel(prev, nextParticipants, nextEventScores)
      return {
        ...updated,
        donorIconActivations: workingActivations,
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
      `${previewMatchedCount} ${previewMatchedCount === 1 ? 'regalo auto-asignado' : 'regalos auto-asignados'} automáticamente.`,
    )
  }

  function handleAdjustParticipantScore(delta: number, reason: string) {
    if (!adjusting) return
    const targetId = adjusting.id
    forceImmediateSaveRef.current = true

    setState((prev) => {
      const target = prev.participants.find((p) => p.id === targetId)
      const editMode = prev.selectedEvent
      const isActivaciones = editMode === 'Activaciones'

      // Activaciones acumula SIEMPRE todo lo recaudado en el programa (p.score).
      // En dinámicas competitivas también se suma/resta en su marcador propio reiniciable (eventScores).
      const currentModeScore = target
        ? getParticipantEventScore(prev, editMode, target)
        : 0
      const nextModeScore = Math.max(0, currentModeScore + delta)
      const appliedModeDelta = isActivaciones
        ? delta
        : nextModeScore - currentModeScore

      const nextGeneralScore = Math.max(0, (target?.score ?? 0) + appliedModeDelta)
      const nextParticipants = prev.participants.map((p) =>
        p.id === targetId ? { ...p, score: nextGeneralScore } : p,
      )
      const nextEventScores = isActivaciones
        ? prev.eventScores
        : addToEventScores(prev.eventScores, editMode, targetId, appliedModeDelta)

      const isPotatoCurrent =
        editMode === 'Papa Quemada' && prev.potato.currentTurnParticipantId === targetId
      const nextTurnScore = isPotatoCurrent
        ? Math.max(0, prev.potato.turnScore + appliedModeDelta)
        : prev.potato.turnScore

      const updated = checkAndAdvanceGoalLevel(prev, nextParticipants, nextEventScores)
      const nextHistory = appendCollectionHistory(prev.collectionHistory, {
        room: prev.room,
        mode: editMode,
        round: prev.timers[editMode]?.round ?? 1,
        kind: 'adjust_manual',
        participantId: targetId,
        participantName: target?.name ?? adjusting.name,
        participantUser: target?.user ?? adjusting.user,
        donorOrActor: user.name || 'Operador',
        detail: `${reason || 'Ajuste manual en vivo'} (${editMode})`,
        pointsDelta: appliedModeDelta,
        resultingScore: nextGeneralScore,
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
    setState((prev) => {
      const target = prev.participants.find((p) => p.id === id)
      if (!target) return prev
      const willActivate = !target.active
      if (!willActivate) {
        const nextDonorRules = Object.fromEntries(
          Object.entries(prev.donorAutoAssignRules ?? {}).filter(([, pId]) => pId !== id),
        )
        const nextIconActivations = Object.fromEntries(
          Object.entries(prev.donorIconActivations ?? {}).filter(([, pId]) => pId !== id),
        )
        const nextMultiPk = prev.multiPk
          ? {
              ...prev.multiPk,
              participantIds: prev.multiPk.participantIds.map((pid) => (pid === id ? 0 : pid)),
            }
          : prev.multiPk
        return {
          ...prev,
          autoAssignTargetId: prev.autoAssignTargetId === id ? null : prev.autoAssignTargetId,
          donorAutoAssignRules: nextDonorRules,
          donorIconActivations: nextIconActivations,
          multiPk: nextMultiPk,
          participants: prev.participants.map((p) =>
            p.id === id ? { ...p, active: false } : p,
          ),
        }
      }

      const conflictActive = prev.participants.some(
        (p) =>
          p.id !== id &&
          p.active &&
          normalizeGiftKey(p.gift) === normalizeGiftKey(target.gift),
      )

      if (!conflictActive) {
        return {
          ...prev,
          participants: prev.participants.map((p) =>
            p.id === id ? { ...p, active: true } : p,
          ),
        }
      }

      const picked = pickUnusedActivationGift(prev.participants, prev.giftCatalog, remoteGifts, id)
      const nextCatalog = picked.newCatalogItem
        ? [...prev.giftCatalog, picked.newCatalogItem]
        : prev.giftCatalog

      return {
        ...prev,
        giftCatalog: nextCatalog,
        participants: prev.participants.map((p) =>
          p.id === id
            ? {
                ...p,
                active: true,
                gift: picked.giftName,
                giftIconUrl: picked.iconUrl,
              }
            : p,
        ),
      }
    })
  }

  function handleAddParticipant(
    userHandle: string,
    customName?: string,
    teamId: TeamId = 'rosa',
    meta?: {
      avatarUrl?: string
      verified?: boolean
      isLive?: boolean
      followers?: number
      found?: boolean
    },
  ) {
    const cleanHandle = userHandle.trim().startsWith('@')
      ? userHandle.trim()
      : `@${userHandle.trim()}`
    if (cleanHandle.length < 2) return
    const targetRoomHandle = stateRef.current.room

    setState((prev) => {
      const existing = prev.participants.find(
        (p) => p.user.toLowerCase() === cleanHandle.toLowerCase(),
      )
      if (existing) {
        const conflictActive = prev.participants.some(
          (p) =>
            p.id !== existing.id &&
            p.active &&
            normalizeGiftKey(p.gift) === normalizeGiftKey(existing.gift),
        )
        const picked = conflictActive
          ? pickUnusedActivationGift(prev.participants, prev.giftCatalog, remoteGifts, existing.id)
          : null
        const nextCatalog = picked?.newCatalogItem
          ? [...prev.giftCatalog, picked.newCatalogItem]
          : prev.giftCatalog

        return {
          ...prev,
          giftCatalog: nextCatalog,
          participants: prev.participants.map((p) =>
            p.id === existing.id
              ? {
                  ...p,
                  active: true,
                  name: customName || p.name,
                  gift: picked ? picked.giftName : p.gift,
                  giftIconUrl: picked ? picked.iconUrl : p.giftIconUrl,
                  avatarUrl: meta?.avatarUrl || p.avatarUrl,
                  verified: meta?.verified ?? p.verified,
                  tiktokLinked: Boolean(
                    meta?.avatarUrl || meta?.verified || meta?.found || p.tiktokLinked,
                  ),
                  tiktokUrl: `https://www.tiktok.com/${cleanHandle}`,
                  isLive: meta?.isLive ?? p.isLive,
                  followers: meta?.followers ?? p.followers,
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
      const picked = pickUnusedActivationGift(prev.participants, prev.giftCatalog, remoteGifts)
      const nextCatalog = picked.newCatalogItem
        ? [...prev.giftCatalog, picked.newCatalogItem]
        : prev.giftCatalog

      return {
        ...prev,
        giftCatalog: nextCatalog,
        participants: [
          ...prev.participants,
          {
            id,
            name: derivedName,
            user: cleanHandle,
            gift: picked.giftName,
            giftIconUrl: picked.iconUrl,
            score: 0,
            active: true,
            wins: 0,
            teamId,
            potatoStatus: 'espera',
            avatarUrl: meta?.avatarUrl,
            verified: meta?.verified,
            tiktokLinked: Boolean(meta?.avatarUrl || meta?.verified || meta?.found),
            tiktokUrl: `https://www.tiktok.com/${cleanHandle}`,
            isLive: meta?.isLive,
            followers: meta?.followers,
          },
        ],
      }
    })
    showToast(
      meta?.avatarUrl
        ? `Cuenta real ${cleanHandle} vinculada con foto y nombre.`
        : `Participante ${cleanHandle} agregado. Intentando obtener foto de TikTok…`,
    )

    // Si no llegó foto en el primer intento, reintentar una vez en segundo plano sin bloquear el panel
    if (!meta?.avatarUrl) {
      void fetchTikTokProfile(cleanHandle).then((profile) => {
        if (!profile?.found || !profile.avatarUrl) return
        setState((prev) => {
          const patchList = (list: Participant[]) =>
            list.map((p) =>
              p.user.toLowerCase() === cleanHandle.toLowerCase()
                ? {
                    ...p,
                    user: `@${profile.username}`,
                    name:
                      p.name.toLowerCase() === cleanHandle.slice(1).toLowerCase()
                        ? profile.displayName || p.name
                        : p.name,
                    avatarUrl: profile.avatarUrl,
                    verified: Boolean(profile.verified || p.verified),
                    tiktokLinked: true,
                    tiktokUrl: profile.profileUrl,
                    isLive: profile.isLive,
                    followers: profile.followers ?? p.followers,
                  }
                : p,
            )

          const inCurrentRoom = prev.room.toLowerCase() === targetRoomHandle.toLowerCase()
          const nextParticipants = inCurrentRoom ? patchList(prev.participants) : prev.participants
          const nextRooms = prev.rooms?.map((r) =>
            r.handle.toLowerCase() === targetRoomHandle.toLowerCase()
              ? { ...r, participants: patchList(r.participants) }
              : r,
          )
          return {
            ...prev,
            participants: nextParticipants,
            rooms: nextRooms,
          }
        })
      })
    }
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
      const fallbackLeft = activeIds[0] ?? 0
      const fallbackRight = activeIds[1] ?? 0

      const clearedMechanics = Object.fromEntries(
        Object.entries(prev.mechanics).map(([evKey, mech]) => [
          evKey,
          { ...mech, frozen: false, frozenScores: {} },
        ]),
      ) as WowmediaLiveState['mechanics']

      return {
        ...prev,
        room: targetRoom.handle,
        rooms: nextRooms,
        participants: nextParticipants,
        autoAssignTargetId: null,
        donorAutoAssignRules: {},
        donorIconActivations: {},
        multiPk: {
          slotsCount: prev.multiPk?.slotsCount ?? Math.max(2, Math.min(8, activeIds.length || 4)),
          participantIds: activeIds.slice(
            0,
            prev.multiPk?.slotsCount ?? Math.max(2, Math.min(8, activeIds.length || 4)),
          ),
        },
        eventScores: {},
        mechanics: clearedMechanics,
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
      const pickedHostGift = payload.addHostAsMember
        ? pickUnusedActivationGift([], prev.giftCatalog, remoteGifts)
        : null
      const initialMembers: Participant[] = payload.addHostAsMember
        ? [
            {
              id: 1,
              name: displayName,
              user: cleanHandle,
              gift: pickedHostGift?.giftName ?? 'Rosa',
              giftIconUrl: pickedHostGift?.iconUrl,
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
        autoAssignTargetId: null,
        donorAutoAssignRules: {},
        donorIconActivations: {},
        multiPk: {
          slotsCount: prev.multiPk?.slotsCount ?? 4,
          participantIds: initialMembers.map((m) => m.id),
        },
        eventScores: {},
        vs: { ...prev.vs, leftParticipantId: 0, rightParticipantId: 0 },
        goals: { ...prev.goals, representativeId: initialMembers[0]?.id ?? 0 },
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
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const nextParticipants = prev.participants.filter((p) => p.id !== id)
      return {
        ...prev,
        autoAssignTargetId: prev.autoAssignTargetId === id ? null : prev.autoAssignTargetId,
        donorAutoAssignRules: Object.fromEntries(
          Object.entries(prev.donorAutoAssignRules ?? {}).filter(([, pId]) => pId !== id),
        ),
        donorIconActivations: Object.fromEntries(
          Object.entries(prev.donorIconActivations ?? {}).filter(([, pId]) => pId !== id),
        ),
        multiPk: prev.multiPk
          ? {
              ...prev.multiPk,
              participantIds: prev.multiPk.participantIds.map((pid) => (pid === id ? 0 : pid)),
            }
          : prev.multiPk,
        participants: nextParticipants,
        rooms: syncRoomMembers(prev.rooms, prev.room, nextParticipants),
        giftEvents: prev.giftEvents.map((g) =>
          g.participantId === id ? { ...g, participantId: 0 } : g,
        ),
      }
    })
  }

  function handleLinkAllFromDonor(donorHandle: string, participantId: number) {
    if (!participantId || participantId <= 0) return
    const rawKey = donorHandle.trim().toLowerCase()
    const normalizedKey = rawKey.startsWith('@') ? rawKey : `@${rawKey}`

    const snap = stateRef.current
    const targetPerson = snap.participants.find((p) => p.id === participantId && p.active)
    if (!targetPerson) return

    const roomKey = snap.room.trim().toLowerCase()
    const pendingMatches = snap.giftEvents.filter((e) => {
      if (e.participantId !== 0) return false
      if (e.room && e.room.trim().toLowerCase() !== roomKey) return false
      const evKey = e.donor.trim().toLowerCase()
      const evKeyAt = evKey.startsWith('@') ? evKey : `@${evKey}`
      return evKeyAt === normalizedKey
    })
    const displayDonor =
      pendingMatches[0]?.donorName?.trim() ||
      snap.giftEvents.find((e) => {
        const evKey = e.donor.trim().toLowerCase()
        return (evKey.startsWith('@') ? evKey : `@${evKey}`) === normalizedKey
      })?.donorName?.trim() ||
      donorHandle

    forceImmediateSaveRef.current = true
    setState((prev) => {
      const target = prev.participants.find((p) => p.id === participantId && p.active)
      if (!target) return prev

      const currentRoomKey = prev.room.trim().toLowerCase()
      let linkedPoints = 0
      let linkedCount = 0
      const linkedEvents: Array<{ gift: string; points: number; donorLabel: string }> = []

      const nextEvents = prev.giftEvents.map((e) => {
        if (e.participantId !== 0) return e
        if (e.room && e.room.trim().toLowerCase() !== currentRoomKey) return e
        const evKey = e.donor.trim().toLowerCase()
        const evKeyAt = evKey.startsWith('@') ? evKey : `@${evKey}`
        if (evKeyAt !== normalizedKey) return e

        linkedPoints += e.points
        linkedCount += 1
        linkedEvents.push({
          gift: e.gift,
          points: e.points,
          donorLabel: e.donorName?.trim() || e.donor,
        })
        return { ...e, participantId }
      })

      const nextParticipants =
        linkedPoints > 0
          ? prev.participants.map((p) =>
              p.id === participantId ? { ...p, score: p.score + linkedPoints } : p,
            )
          : prev.participants

      const nextEventScores =
        linkedPoints > 0 && prev.activeEvent !== 'Activaciones'
          ? addToEventScores(prev.eventScores, prev.activeEvent, participantId, linkedPoints)
          : prev.eventScores

      let nextHistory = prev.collectionHistory
      const updatedScore = nextParticipants.find((p) => p.id === participantId)?.score
      for (const item of linkedEvents) {
        nextHistory = appendCollectionHistory(nextHistory, {
          room: prev.room,
          mode: prev.activeEvent,
          round: prev.timers[prev.activeEvent]?.round ?? 1,
          kind: 'assign_gift',
          participantId,
          participantName: target.name,
          participantUser: target.user,
          donorOrActor: item.donorLabel,
          detail: `Vinculación masiva de ${item.gift} a ${target.name}`,
          pointsDelta: item.points,
          resultingScore: updatedScore,
        })
      }

      const activeMech = prev.mechanics[prev.activeEvent]
      const updated = checkAndAdvanceGoalLevel(prev, nextParticipants, nextEventScores)

      return {
        ...updated,
        giftEvents: nextEvents,
        collectionHistory: nextHistory,
        donorAutoAssignRules: {
          ...(prev.donorAutoAssignRules ?? {}),
          [normalizedKey]: participantId,
        },
        mechanics:
          linkedCount > 0
            ? {
                ...prev.mechanics,
                [prev.activeEvent]: {
                  ...activeMech,
                  multiplierGiftProgress: activeMech.multiplierGiftProgress + linkedCount,
                },
              }
            : prev.mechanics,
      }
    })

    triggerFlash(participantId)
    if (pendingMatches.length > 0) {
      showToast(
        `${pendingMatches.length} ${pendingMatches.length === 1 ? 'regalo pendiente' : 'regalos pendientes'} de ${displayDonor} vinculado/s a ${targetPerson.name} y regla fijada para próximos envíos.`,
      )
    } else {
      showToast(
        `Regla fijada: todos los próximos regalos de ${displayDonor} irán directo a ${targetPerson.name}.`,
      )
    }
  }

  function handleRemoveDonorRule(donorKey: string) {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const nextRules = { ...(prev.donorAutoAssignRules ?? {}) }
      delete nextRules[donorKey]
      return {
        ...prev,
        donorAutoAssignRules: nextRules,
      }
    })
    showToast('Regla automática del donador eliminada.')
  }

  function handleClearDonorIconActivation(donorKey?: string) {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      if (!donorKey) {
        return { ...prev, donorIconActivations: {} }
      }
      const nextActivations = { ...(prev.donorIconActivations ?? {}) }
      delete nextActivations[donorKey]
      return { ...prev, donorIconActivations: nextActivations }
    })
    showToast(
      donorKey
        ? `Activación por icono de ${donorKey} eliminada.`
        : 'Todas las activaciones por icono fueron limpiadas.',
    )
  }

  function handleAssignGift(eventId: number, nextParticipantId: number) {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const currentEvent = prev.giftEvents.find((e) => e.id === eventId)
      if (!currentEvent || currentEvent.participantId === nextParticipantId) return prev

      // Usar los puntos exactos ya registrados del evento para evitar doble multiplicación al reasignar
      // y preservar el icono activador (p.gift / p.giftIconUrl) asignado a cada participante
      const exactPoints = currentEvent.points
      const donorKey = normalizeDonorHandleKey(currentEvent.donor)

      const nextParticipants = prev.participants.map((p) => {
        if (p.id === currentEvent.participantId) {
          return { ...p, score: Math.max(0, p.score - exactPoints) }
        }
        if (p.id === nextParticipantId) {
          return {
            ...p,
            score: p.score + exactPoints,
          }
        }
        return p
      })

      const targetPerson = nextParticipants.find((p) => p.id === nextParticipantId)
      const prevPerson = nextParticipants.find((p) => p.id === currentEvent.participantId)
      const matchesTargetIcon = Boolean(
        targetPerson &&
          isGiftTriggerIconForParticipant(targetPerson, prev.giftCatalog, {
            giftName: currentEvent.gift,
            tiktokGiftId: currentEvent.tiktokGiftId,
          }),
      )

      const nextDonorIconActivations: Record<string, number> = {
        ...(prev.donorIconActivations ?? {}),
      }
      if (donorKey) {
        if (matchesTargetIcon && nextParticipantId > 0) {
          nextDonorIconActivations[donorKey] = nextParticipantId
        } else if (
          nextParticipantId === 0 &&
          currentEvent.isTriggerIcon &&
          nextDonorIconActivations[donorKey] === currentEvent.participantId
        ) {
          delete nextDonorIconActivations[donorKey]
        }
      }

      const nextEvents = prev.giftEvents.map((e) =>
        e.id === eventId
          ? {
              ...e,
              participantId: nextParticipantId,
              isTriggerIcon: matchesTargetIcon || (nextParticipantId === 0 ? undefined : e.isTriggerIcon),
              activationSource: matchesTargetIcon ? ('trigger_icon' as const) : e.activationSource,
            }
          : e,
      )
      const nextHistory = appendCollectionHistory(prev.collectionHistory, {
        room: currentEvent.room || prev.room,
        mode: prev.activeEvent,
        round: prev.timers[prev.activeEvent]?.round ?? 1,
        kind: 'assign_gift',
        participantId: nextParticipantId,
        participantName: targetPerson?.name ?? 'Sin asignar',
        participantUser: targetPerson?.user ?? '—',
        donorOrActor: currentEvent.donorName?.trim() || currentEvent.donor,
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

      let nextEventScores = prev.eventScores
      if (prev.activeEvent !== 'Activaciones') {
        if (currentEvent.participantId > 0) {
          nextEventScores = addToEventScores(
            nextEventScores,
            prev.activeEvent,
            currentEvent.participantId,
            -exactPoints,
          )
        }
        if (nextParticipantId > 0) {
          nextEventScores = addToEventScores(
            nextEventScores,
            prev.activeEvent,
            nextParticipantId,
            exactPoints,
          )
        }
      }

      const updated = checkAndAdvanceGoalLevel(prev, nextParticipants, nextEventScores)
      return {
        ...updated,
        donorIconActivations: nextDonorIconActivations,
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

    const donorKey = normalizeDonorHandleKey(payload.donor)
    const isMetasMode = prev.activeEvent === 'Metas'
    const collectionBlocked =
      Boolean(prev.collectionPaused) || (isMetasMode && !isMetasCollecting(prev))

    const routing = collectionBlocked
      ? { participant: null, reason: null, triggeredIcon: false }
      : payload.participantId === 0 || isMetasMode
        ? resolveGiftRouting(prev, {
            donorHandle: payload.donor,
            giftName: payload.giftItem.name,
            tiktokGiftId: payload.giftItem.tiktokGiftId,
          })
        : null

    // En Metas mientras corre, TODOS los regalos van a la representante activa; fuera de Metas,
    // se respeta la selección manual o las reglas de icono activador.
    const resolvedParticipantId = collectionBlocked
      ? 0
      : isMetasMode
        ? (payload.participantId > 0 ? payload.participantId : (routing?.participant?.id ?? 0))
        : payload.participantId > 0
          ? payload.participantId
          : (routing?.participant?.id ?? 0)
    const manualTarget =
      !isMetasMode && payload.participantId > 0
        ? prev.participants.find((p) => p.id === payload.participantId)
        : undefined
    const isTriggerIcon =
      !isMetasMode &&
      !collectionBlocked &&
      Boolean(
        routing?.triggeredIcon ||
          (manualTarget &&
            isGiftTriggerIconForParticipant(manualTarget, prev.giftCatalog, {
              giftName: payload.giftItem.name,
              tiktokGiftId: payload.giftItem.tiktokGiftId,
            })),
      )

    const nextDonorIconActivations =
      !isMetasMode && isTriggerIcon && resolvedParticipantId > 0 && donorKey
        ? {
            ...(prev.donorIconActivations ?? {}),
            [donorKey]: resolvedParticipantId,
          }
        : prev.donorIconActivations

    const nextEventId = Math.max(0, ...prev.giftEvents.map((g) => g.id)) + 1
    const mech = prev.mechanics[prev.activeEvent]
    const effectivePoints = mech.multiplierActive
      ? payload.giftItem.points * mech.multiplierFactor
      : payload.giftItem.points

    // Preservar siempre el icono activador (p.gift / p.giftIconUrl) de la participante
    const nextParticipants =
      resolvedParticipantId > 0
        ? prev.participants.map((p) =>
            p.id === resolvedParticipantId
              ? {
                  ...p,
                  score: p.score + effectivePoints,
                }
              : p,
          )
        : prev.participants

    const nextEventScores =
      prev.activeEvent !== 'Activaciones' && resolvedParticipantId > 0
        ? addToEventScores(prev.eventScores, prev.activeEvent, resolvedParticipantId, effectivePoints)
        : prev.eventScores

    const targetPerson = nextParticipants.find((p) => p.id === resolvedParticipantId)
    const updated = checkAndAdvanceGoalLevel(prev, nextParticipants, nextEventScores)
    const activationSuffix = prev.collectionPaused
      ? ' · recolección detenida'
      : isMetasMode && !isMetasCollecting(prev)
        ? ' · meta en espera'
        : routing?.reason === 'metas_all_gifts'
          ? ' · meta (todos los regalos)'
          : isTriggerIcon
            ? ' · icono activador'
            : routing?.reason === 'icon_activation'
              ? ' · por icono activador'
              : ''
    const nextHistory = appendCollectionHistory(prev.collectionHistory, {
      timeLabel: timeStr,
      room: prev.room,
      mode: prev.activeEvent,
      round: prev.timers[prev.activeEvent]?.round ?? 1,
      kind: payload.source === 'tiktok' ? 'gift_tiktok' : 'gift_manual',
      participantId: resolvedParticipantId,
      participantName: targetPerson?.name ?? 'Sin asignar',
      participantUser: targetPerson?.user ?? '—',
      donorOrActor: payload.donor,
      detail: `${payload.giftItem.name} (${payload.detailNote}${activationSuffix})`,
      pointsDelta: effectivePoints,
      resultingScore: targetPerson?.score,
      multiplierApplied: mech.multiplierActive ? mech.multiplierFactor : undefined,
    })

    return {
      ...updated,
      donorIconActivations: nextDonorIconActivations,
      totalEventsCount: prev.totalEventsCount + 1,
      collectionHistory: nextHistory,
      giftEvents: [
        {
          id: nextEventId,
          donor: payload.donor,
          gift: payload.giftItem.name,
          giftIconUrl: payload.giftItem.iconUrl,
          points: effectivePoints,
          time: timeStr,
          participantId: resolvedParticipantId,
          room: prev.room,
          source: payload.source,
          tiktokGiftId: payload.giftItem.tiktokGiftId,
          isTriggerIcon: isTriggerIcon || undefined,
          activationSource: isTriggerIcon ? 'trigger_icon' : (routing?.reason ?? undefined),
        },
        ...prev.giftEvents.slice(0, 199),
      ],
      mechanics: collectionBlocked
        ? prev.mechanics
        : {
            ...prev.mechanics,
            [prev.activeEvent]: {
              ...mech,
              multiplierGiftProgress: mech.multiplierGiftProgress + 1,
            },
          },
      potato:
        prev.activeEvent === 'Papa Quemada' &&
        resolvedParticipantId === prev.potato.currentTurnParticipantId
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

  function handleUpdateTimerSeconds(
    event: EventName,
    nextRemaining: number,
    alsoUpdateDefault = false,
  ) {
    const safeRemaining = Math.max(0, Math.round(nextRemaining))
    forceImmediateSaveRef.current = true
    pendingSaveRef.current = true
    setState((prev) => {
      const curr = prev.timers[event]
      const nextDuration = alsoUpdateDefault ? safeRemaining : curr.durationSeconds
      const nextVersion = (prev.version ?? 0) + 1
      clientVersionRef.current = Math.max(clientVersionRef.current, nextVersion)
      return {
        ...prev,
        version: nextVersion,
        timers: {
          ...prev.timers,
          [event]: {
            ...curr,
            remainingSeconds: safeRemaining,
            durationSeconds: nextDuration,
            status: safeRemaining > 0 && curr.status === 'finished' ? 'paused' : curr.status,
            endsAt: curr.status === 'running' ? Date.now() + safeRemaining * 1000 : undefined,
          },
        },
        configs: alsoUpdateDefault
          ? {
              ...prev.configs,
              [event]: { ...prev.configs[event], durationSeconds: safeRemaining },
            }
          : prev.configs,
      }
    })
    showToast(`Tiempo de ${event} actualizado a ${formatClock(safeRemaining)}.`)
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
            [event]: { ...curr, status: 'idle', remainingSeconds: cfgDur, endsAt: undefined },
          },
        }
      }

      if (action === 'paused') {
        const pausedRem = getLiveRemainingSeconds(curr)
        return {
          ...prev,
          timers: {
            ...prev.timers,
            [event]: { ...curr, status: 'paused', remainingSeconds: pausedRem, endsAt: undefined },
          },
        }
      }

      if (action === 'finished') {
        return finalizeCompetitionRound(prev, event)
      }

      const nextRem =
        action === 'running' && curr.remainingSeconds === 0 ? cfgDur : getLiveRemainingSeconds(curr)
      // Al iniciar Metas desde idle/finished, asegurar marcador en 0 y nivel 1 antes de recolectar
      const isFreshMetasStart =
        event === 'Metas' &&
        action === 'running' &&
        (curr.status === 'idle' || curr.status === 'finished')
      const startSeconds = isFreshMetasStart ? cfgDur : nextRem
      return {
        ...prev,
        collectionPaused: action === 'running' ? false : prev.collectionPaused,
        eventScores: isFreshMetasStart
          ? resetEventScoreBoard(prev.eventScores, 'Metas')
          : prev.eventScores,
        goals: isFreshMetasStart
          ? { ...prev.goals, scenarioLevel: 1, extraTimeAddedSeconds: 0 }
          : prev.goals,
        timers: {
          ...prev.timers,
          [event]: {
            ...curr,
            status: action,
            remainingSeconds: startSeconds,
            endsAt: action === 'running' ? Date.now() + startSeconds * 1000 : undefined,
          },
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
        ? Object.fromEntries(
            prev.participants.map((p) => [p.id, getParticipantEventScore(prev, event, p)]),
          )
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
    const otherSideId =
      side === 'left' ? stateRef.current.vs.rightParticipantId : stateRef.current.vs.leftParticipantId
    if (participantId > 0 && otherSideId === participantId) {
      showToast(
        'Un participante no puede enfrentarse consigo mismo. Usa Intercambiar para cambiar de lado.',
      )
      return
    }
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const other = side === 'left' ? prev.vs.rightParticipantId : prev.vs.leftParticipantId
      if (participantId > 0 && other === participantId) return prev
      return {
        ...prev,
        vs: {
          ...prev.vs,
          [side === 'left' ? 'leftParticipantId' : 'rightParticipantId']: participantId,
        },
      }
    })
  }

  function handleSwapVsCompetitors() {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const activeIds = prev.participants.filter((p) => p.active).map((p) => p.id)
      const leftId = activeIds.includes(prev.vs.leftParticipantId)
        ? prev.vs.leftParticipantId
        : (activeIds[0] ?? 0)
      const rightId = activeIds.includes(prev.vs.rightParticipantId) && prev.vs.rightParticipantId !== leftId
        ? prev.vs.rightParticipantId
        : (activeIds.find((id) => id !== leftId) ?? 0)
      if (!leftId || !rightId || leftId === rightId) return prev
      return {
        ...prev,
        vs: {
          ...prev.vs,
          leftParticipantId: rightId,
          rightParticipantId: leftId,
        },
      }
    })
  }

  function handleSetMultiPkCount(nextCount: number) {
    const safeCount = Math.max(2, Math.min(12, Math.round(nextCount || 2)))
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const resolved = resolveMultiPkParticipants(prev)
      const nextIds = Array.from(
        { length: safeCount },
        (_, idx) => resolved.slots[idx]?.id ?? 0,
      )
      return {
        ...prev,
        multiPk: {
          slotsCount: safeCount,
          participantIds: nextIds,
        },
      }
    })
  }

  function handleSetMultiPkSlot(slotIndex: number, participantId: number) {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const resolved = resolveMultiPkParticipants(prev)
      if (slotIndex < 0 || slotIndex >= resolved.slotsCount) return prev

      const nextIds = Array.from(
        { length: resolved.slotsCount },
        (_, idx) => resolved.slots[idx]?.id ?? 0,
      )

      if (participantId <= 0) {
        nextIds[slotIndex] = 0
      } else {
        const existingIdx = nextIds.indexOf(participantId)
        const currentTarget = nextIds[slotIndex]
        if (existingIdx !== -1 && existingIdx !== slotIndex) {
          // Intercambiar posiciones si ya estaba en otro puesto del Multi PK
          nextIds[existingIdx] = currentTarget
        }
        nextIds[slotIndex] = participantId
      }

      return {
        ...prev,
        multiPk: {
          slotsCount: resolved.slotsCount,
          participantIds: nextIds,
        },
      }
    })
  }

  function handleFillMultiPkSlots() {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const resolved = resolveMultiPkParticipants(prev)
      const activeIds = prev.participants.filter((p) => p.active).map((p) => p.id)
      const nextIds = Array.from(
        { length: resolved.slotsCount },
        (_, idx) => activeIds[idx] ?? 0,
      )
      return {
        ...prev,
        multiPk: {
          slotsCount: resolved.slotsCount,
          participantIds: nextIds,
        },
      }
    })
    showToast('Puestos de Multi PK completados con participantes activos.')
  }

  function handleClearMultiPkSlots() {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const resolved = resolveMultiPkParticipants(prev)
      return {
        ...prev,
        multiPk: {
          slotsCount: resolved.slotsCount,
          participantIds: Array.from({ length: resolved.slotsCount }, () => 0),
        },
      }
    })
    showToast('Puestos de Multi PK limpiados.')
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
      // Si el duelo anterior aún no se había finalizado, cerrarlo primero para sumar +1 win automático al ganador
      const closed =
        prev.timers.VS.status !== 'finished' ? finalizeCompetitionRound(prev, 'VS', 0) : prev
      const nextRevancha = closed.vs.revanchasCount + 1
      const nextRound = closed.timers.VS.round + 1
      const left = closed.participants.find((p) => p.id === closed.vs.leftParticipantId)
      const right = closed.participants.find((p) => p.id === closed.vs.rightParticipantId)
      const nextHistory = appendCollectionHistory(closed.collectionHistory, {
        room: closed.room,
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
        ...closed,
        collectionHistory: nextHistory,
        donorIconActivations: {},
        eventScores: resetEventScoreBoard(closed.eventScores, 'VS'),
        vs: {
          ...closed.vs,
          revanchasCount: nextRevancha,
        },
        timers: {
          ...closed.timers,
          VS: {
            ...closed.timers.VS,
            remainingSeconds: closed.configs.VS.durationSeconds,
            status: 'running',
            round: nextRound,
            endsAt: Date.now() + closed.configs.VS.durationSeconds * 1000,
          },
        },
        mechanics: {
          ...closed.mechanics,
          VS: {
            ...closed.mechanics.VS,
            frozen: false,
            frozenScores: {},
            multiplierActive: false,
            multiplierSecondsLeft: 0,
            multiplierGiftProgress: 0,
          },
        },
      }
    })
    showToast('Revancha iniciada: win anterior registrado y VS reiniciado a 0 pts.')
  }

  function handleResetEventScores(event: EventName) {
    if (event === 'Activaciones') {
      handleResetActivationsRound()
      return
    }
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const currTimer = prev.timers[event]
      const modeTotal = prev.participants
        .filter((p) => p.active)
        .reduce((sum, p) => sum + getParticipantEventScore(prev, event, p), 0)
      const shouldAdvanceRound = modeTotal > 0 || currTimer.status === 'finished'
      const nextRound = shouldAdvanceRound ? currTimer.round + 1 : currTimer.round

      const nextHistory =
        modeTotal > 0 || currTimer.status === 'finished'
          ? appendCollectionHistory(prev.collectionHistory, {
              room: prev.room,
              mode: event,
              round: currTimer.round,
              kind: 'round_reset',
              participantId: 0,
              participantName: `${event} · Ronda ${currTimer.round}`,
              participantUser: '—',
              donorOrActor: user.name || 'Operador',
              detail: `Reinicio de ${event} a 0 pts (${modeTotal.toLocaleString('es-CO')} pts conservados en Activaciones)`,
              pointsDelta: 0,
              resultingScore: modeTotal,
            })
          : prev.collectionHistory

      return {
        ...prev,
        collectionHistory: nextHistory,
        donorIconActivations: {},
        eventScores: resetEventScoreBoard(prev.eventScores, event),
        timers: {
          ...prev.timers,
          [event]: {
            ...currTimer,
            remainingSeconds: prev.configs[event].durationSeconds,
            status: 'idle',
            round: nextRound,
            endsAt: undefined,
          },
        },
        mechanics: {
          ...prev.mechanics,
          [event]: {
            ...prev.mechanics[event],
            fog: false,
            frozen: false,
            frozenScores: {},
            multiplierActive: false,
            multiplierSecondsLeft: 0,
            multiplierGiftProgress: 0,
          },
        },
        vs: event === 'VS' ? { ...prev.vs, revanchasCount: 0 } : prev.vs,
        goals:
          event === 'Metas'
            ? { ...prev.goals, scenarioLevel: 1, extraTimeAddedSeconds: 0 }
            : prev.goals,
        potato:
          event === 'Papa Quemada'
            ? { ...prev.potato, turnScore: 0, championParticipantId: null }
            : prev.potato,
      }
    })
    showToast(`${event} reiniciado a 0 pts. Todo lo recaudado sigue en la tabla de Activaciones.`)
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

  function handleAssignTeam(participantId: number, teamId: TeamId) {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const nextParticipants = prev.participants.map((p) =>
        p.id === participantId ? { ...p, teamId } : p,
      )
      return {
        ...prev,
        participants: nextParticipants,
        rooms: syncRoomMembers(prev.rooms, prev.room, nextParticipants),
      }
    })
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
      const nextBase: WowmediaLiveState = {
        ...prev,
        configs: { ...prev.configs, [event]: updatedConfig },
        mechanics: { ...prev.mechanics, [event]: updatedMech },
        goals:
          event === 'Metas'
            ? {
                ...prev.goals,
                ...(patch.goalMode ? { mode: patch.goalMode } : {}),
                ...(typeof patch.libreTarget === 'number'
                  ? { libreTarget: Math.max(100, patch.libreTarget) }
                  : {}),
              }
            : prev.goals,
      }
      return event === 'Metas'
        ? advanceGoalLevelIfReached(nextBase, nextBase.participants, nextBase.eventScores).state
        : nextBase
    })
  }

  function handleUpdateGoals(patch: Partial<WowmediaLiveState['goals']>) {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const metasStatus = prev.timers.Metas.status
      const shouldResetScoreForNewRep =
        typeof patch.representativeId === 'number' &&
        patch.representativeId !== prev.goals.representativeId &&
        (metasStatus === 'idle' || metasStatus === 'finished')
      const nextBase: WowmediaLiveState = {
        ...prev,
        eventScores: shouldResetScoreForNewRep
          ? resetEventScoreBoard(prev.eventScores, 'Metas')
          : prev.eventScores,
        goals: {
          ...prev.goals,
          ...patch,
          ...(shouldResetScoreForNewRep ? { scenarioLevel: 1, extraTimeAddedSeconds: 0 } : {}),
        },
        timers: shouldResetScoreForNewRep
          ? {
              ...prev.timers,
              Metas: {
                ...prev.timers.Metas,
                remainingSeconds: prev.configs.Metas.durationSeconds,
                status: 'idle',
                endsAt: undefined,
              },
            }
          : prev.timers,
        configs: {
          ...prev.configs,
          Metas: {
            ...prev.configs.Metas,
            ...(patch.mode ? { goalMode: patch.mode } : {}),
            ...(typeof patch.libreTarget === 'number'
              ? { libreTarget: Math.max(100, patch.libreTarget) }
              : {}),
          },
        },
      }
      if (patch.mode === 'escenario' || typeof patch.representativeId === 'number') {
        return advanceGoalLevelIfReached(nextBase, nextBase.participants, nextBase.eventScores)
          .state
      }
      return nextBase
    })
  }

  function handleAdvanceGoalLevel() {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      if (prev.goals.scenarioLevel >= 4) return prev
      const nextLevel = (prev.goals.scenarioLevel + 1) as 1 | 2 | 3 | 4
      const extra = prev.configs.Metas.extraTimeSeconds
      const currTimer = prev.timers.Metas
      const nowMs = Date.now()
      const nextRem = getLiveRemainingSeconds(currTimer, nowMs) + extra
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
            remainingSeconds: nextRem,
            endsAt:
              currTimer.status === 'running'
                ? Math.max(nowMs, currTimer.endsAt ?? nowMs) + extra * 1000
                : undefined,
          },
        },
      }
    })
    showToast('Nivel completado: se sumó el tiempo extra configurado.')
  }

  function handleToggleGoalEliminated(participantId: number) {
    const snap = stateRef.current.participants.find((p) => p.id === participantId)
    if (!snap) return
    const willEliminate = !snap.eliminatedFromGoals
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const target = prev.participants.find((p) => p.id === participantId)
      if (!target) return prev
      const nextParticipants = prev.participants.map((p) =>
        p.id === participantId
          ? { ...p, eliminatedFromGoals: !p.eliminatedFromGoals }
          : p,
      )
      const nextHistory = appendCollectionHistory(prev.collectionHistory, {
        room: prev.room,
        mode: prev.activeEvent,
        round: prev.timers[prev.activeEvent]?.round ?? 1,
        kind: 'adjust_manual',
        participantId: target.id,
        participantName: target.name,
        participantUser: target.user,
        donorOrActor: user.name || 'Operador',
        detail: !target.eliminatedFromGoals
          ? `Eliminada en Metas (oculta en Activaciones; conserva ${target.score.toLocaleString('es-CO')} pts)`
          : `Restaurada en tabla y overlay de Activaciones (${target.score.toLocaleString('es-CO')} pts)`,
        pointsDelta: 0,
        resultingScore: target.score,
      })
      return {
        ...prev,
        participants: nextParticipants,
        rooms: syncRoomMembers(prev.rooms, prev.room, nextParticipants),
        collectionHistory: nextHistory,
      }
    })
    showToast(
      willEliminate
        ? `${snap.name} ocultada de Activaciones. NO se dio de baja y conserva ${snap.score.toLocaleString('es-CO')} pts para el final.`
        : `${snap.name} restaurada en la tabla y overlay de Activaciones.`,
    )
  }

  function handleUpdateExtras(patch: Partial<ExtrasState>) {
    forceImmediateSaveRef.current = true
    setState((prev) => ({
      ...prev,
      extras: {
        ...(prev.extras ?? createInitialExtrasState()),
        ...patch,
      },
    }))
  }

  function handleRestoreAllGoalEliminated() {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      const count = prev.participants.filter((p) => p.eliminatedFromGoals).length
      if (count === 0) return prev
      const nextParticipants = prev.participants.map((p) => ({
        ...p,
        eliminatedFromGoals: false,
      }))
      return {
        ...prev,
        participants: nextParticipants,
        rooms: syncRoomMembers(prev.rooms, prev.room, nextParticipants),
      }
    })
    showToast('Todas las participantes eliminadas volvieron a mostrarse en Activaciones.')
  }

  function handleRewindGoalLevel() {
    forceImmediateSaveRef.current = true
    setState((prev) => {
      if (prev.goals.scenarioLevel <= 1) return prev
      const prevLevel = (prev.goals.scenarioLevel - 1) as 1 | 2 | 3 | 4
      const extra = prev.configs.Metas.extraTimeSeconds
      const currTimer = prev.timers.Metas
      const nowMs = Date.now()
      const nextRem = Math.max(0, getLiveRemainingSeconds(currTimer, nowMs) - extra)
      return {
        ...prev,
        goals: {
          ...prev.goals,
          scenarioLevel: prevLevel,
          extraTimeAddedSeconds: Math.max(0, prev.goals.extraTimeAddedSeconds - extra),
        },
        timers: {
          ...prev.timers,
          Metas: {
            ...currTimer,
            remainingSeconds: nextRem,
            endsAt: currTimer.status === 'running' ? nowMs + nextRem * 1000 : undefined,
          },
        },
      }
    })
    showToast('Nivel ajustado hacia atrás.')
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
          eventScores: resetEventScoreBoard(prev.eventScores, 'Papa Quemada'),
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
            {state.activeEvent === 'Activaciones'
              ? state.activeEvent
              : `${state.activeEvent} · ${formatClock(state.timers[state.activeEvent].remainingSeconds)}`}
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
                onAdjust={setAdjusting}
                onQuickAdjust={(id, delta) => handleQuickAdjust(id, delta, 'Activaciones')}
                onAssignParticipantGift={handleAssignParticipantGift}
                onAutoAssignRoomGifts={handleAutoAssignRoomGifts}
                onSetAutoAssignTarget={handleSetAutoAssignTarget}
                onLinkAllFromDonor={handleLinkAllFromDonor}
                onRemoveDonorRule={handleRemoveDonorRule}
                onClearDonorIconActivation={handleClearDonorIconActivation}
                onResetRound={handleResetActivationsRound}
                onSyncParticipant={handleSyncParticipantTikTok}
                onSyncAllParticipants={handleSyncAllParticipantsTikTok}
                syncingParticipantId={syncingParticipantId}
                syncingAllParticipants={syncingAllParticipants}
                remoteGifts={remoteGifts}
                loadingRemoteGifts={loadingRemoteGifts}
                onRefreshRemoteGifts={() => void loadTikTokGiftIcons(true)}
                onEditParticipants={() => setEditingParticipants(true)}
                onOpenCatalog={() => setEditingCatalog(true)}
                onOpenRegisterGift={() => setRegisteringGift(true)}
                onSaveSnapshot={() => handleCreateBackupSnapshot('Guardado manual en Activaciones')}
                onRestoreSnapshot={handleRestoreSessionSnapshot}
                onRestoreParticipantScore={handleRestoreParticipantScore}
                onRestoreManyScores={handleRestoreManyScores}
                onActivate={() => setPendingEvent('Activaciones')}
                onAssignGift={handleAssignGift}
                onToggleFog={handleToggleFog}
                onToggleFreeze={handleToggleFreeze}
                onActivateMultiplier={handleActivateMultiplier}
                onToggleGoalEliminated={handleToggleGoalEliminated}
                onRestoreAllGoalEliminated={handleRestoreAllGoalEliminated}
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
                onSwapVsCompetitors={handleSwapVsCompetitors}
                onSetMultiPkCount={handleSetMultiPkCount}
                onSetMultiPkSlot={handleSetMultiPkSlot}
                onFillMultiPkSlots={handleFillMultiPkSlots}
                onClearMultiPkSlots={handleClearMultiPkSlots}
                onResetEventScores={handleResetEventScores}
                onSaveSnapshot={() => handleCreateBackupSnapshot('Guardado manual en Activaciones')}
                onRestoreSnapshot={handleRestoreSessionSnapshot}
                onRestoreParticipantScore={handleRestoreParticipantScore}
                onRestoreManyScores={handleRestoreManyScores}
                onAdjustWins={handleAdjustWins}
                onVsRematch={handleVsRematch}
                onSetWidgetStyle={handleSetWidgetStyle}
                onCycleTeam={handleCycleTeam}
                onAssignTeam={handleAssignTeam}
                onUpdateConfig={handleUpdateConfig}
                onUpdateGoals={handleUpdateGoals}
                onAdvanceGoalLevel={handleAdvanceGoalLevel}
                onRewindGoalLevel={handleRewindGoalLevel}
                onToggleGoalEliminated={handleToggleGoalEliminated}
                onPotatoAction={handlePotatoAction}
                remoteGifts={remoteGifts}
                loadingRemoteGifts={loadingRemoteGifts}
                onRefreshRemoteGifts={() => void loadTikTokGiftIcons(true)}
                onOpenCatalog={() => setEditingCatalog(true)}
                onAssignParticipantGift={handleAssignParticipantGift}
                onAssignGift={handleAssignGift}
                onAutoAssignRoomGifts={handleAutoAssignRoomGifts}
                onLinkAllFromDonor={handleLinkAllFromDonor}
                onRemoveDonorRule={handleRemoveDonorRule}
                onClearDonorIconActivation={handleClearDonorIconActivation}
              />
            )}
          </>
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

        {tab === 'Extras' && (
          <ExtrasView state={state} onUpdateExtras={handleUpdateExtras} />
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

        {tab !== 'En vivo' && (() => {
          const globalRanking = [...state.participants]
            .filter((p) => p.active)
            .sort((a, b) => b.score - a.score || a.id - b.id)

          return (
            <section
              className="panel global-standings-panel"
              aria-label="Tabla de clasificación general siempre visible"
            >
              <div className="panel-head">
                <div>
                  <h2>Clasificación general · {state.room}</h2>
                  <p>
                    Siempre visible en todo el sistema · Dinámica activa: {state.activeEvent}
                  </p>
                </div>
                <span className="ranking-card-badge">
                  {globalRanking.length}{' '}
                  {globalRanking.length === 1 ? 'participante' : 'participantes'}
                </span>
              </div>
              {globalRanking.length === 0 ? (
                <div className="empty-state" style={{ padding: 20 }}>
                  <Icon name="users" size={18} />
                  <strong>Sin participantes activos</strong>
                  <span>Habilita participantes en la sala {state.room}.</span>
                </div>
              ) : (
                <div className="global-standings-grid">
                  {globalRanking.map((p, idx) => {
                    const activeModeScore =
                      state.activeEvent !== 'Activaciones'
                        ? getParticipantEventScore(state, state.activeEvent, p)
                        : null
                    return (
                      <button
                        type="button"
                        key={p.id}
                        className="global-standing-card"
                        onClick={() => setTab('En vivo')}
                        title="Ir a En vivo para gestionar puntos"
                      >
                        <span className={`place place-${idx + 1}`}>{idx + 1}</span>
                        <Avatar person={p} size={32} />
                        <span className="standing-copy">
                          <strong>{p.name}</strong>
                          <small>
                            {activeModeScore !== null
                              ? `${state.activeEvent}: ${activeModeScore.toLocaleString('es-CO')} pts`
                              : p.user}
                          </small>
                        </span>
                        <span className="standing-score">
                          {p.score.toLocaleString('es-CO')} pts
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </section>
          )
        })()}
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
          tone={state.collectionPaused ? 'primary' : 'danger'}
          disabled={!state.connected && state.timers[state.activeEvent].status !== 'running'}
          onClick={() => {
            forceImmediateSaveRef.current = true
            const willPause = !stateRef.current.collectionPaused
            setState((prev) => {
              const activeEv = prev.activeEvent
              const activeTimer = prev.timers[activeEv]
              // Detener recolección NUNCA desconecta la cuenta del LIVE ni reinicia puntajes
              const nextTimerStatus =
                willPause && activeEv !== 'Activaciones' && activeTimer.status === 'running'
                  ? 'paused'
                  : !willPause &&
                      activeEv !== 'Activaciones' &&
                      activeTimer.status === 'paused' &&
                      activeTimer.remainingSeconds > 0
                    ? 'running'
                    : activeTimer.status
              const nowMs = Date.now()
              const frozenRem = getLiveRemainingSeconds(activeTimer, nowMs)
              return {
                ...prev,
                collectionPaused: willPause,
                timers:
                  nextTimerStatus !== activeTimer.status
                    ? {
                        ...prev.timers,
                        [activeEv]: {
                          ...activeTimer,
                          status: nextTimerStatus,
                          remainingSeconds: frozenRem,
                          endsAt:
                            nextTimerStatus === 'running' ? nowMs + frozenRem * 1000 : undefined,
                        },
                      }
                    : prev.timers,
              }
            })
            showToast(
              willPause
                ? 'Recolección detenida. La conexión con el LIVE y los puntajes se mantienen intactos.'
                : 'Recolección reanudada sobre la misma conexión del LIVE.',
            )
          }}
        >
          {state.collectionPaused ? 'Reanudar recolección' : 'Detener recolección'}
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
              <strong>{state.activeEvent}</strong> continuará recolectando hasta confirmar.{' '}
              {pendingEvent === 'Activaciones' ? (
                <>
                  Al activar <strong>Activaciones</strong>, se conservarán todos los puntos
                  acumulados del live.
                </>
              ) : (
                <>
                  Al activar <strong>{pendingEvent}</strong>, su marcador iniciará en{' '}
                  <strong>0 pts</strong> para esta ronda mientras la tabla de{' '}
                  <strong>Activaciones</strong> conserva todos sus puntos.
                </>
              )}
            </p>
            <div>
              <Button onClick={() => setPendingEvent(null)}>Cancelar</Button>
              <Button
                tone="primary"
                onClick={() => {
                  forceImmediateSaveRef.current = true
                  setState((prev) => ({
                    ...prev,
                    activeEvent: pendingEvent,
                    selectedEvent: pendingEvent,
                    collectionPaused: false,
                    donorIconActivations:
                      pendingEvent === 'Metas' ? {} : prev.donorIconActivations,
                    eventScores:
                      pendingEvent === 'Activaciones'
                        ? prev.eventScores
                        : resetEventScoreBoard(prev.eventScores, pendingEvent),
                    goals:
                      pendingEvent === 'Metas'
                        ? { ...prev.goals, scenarioLevel: 1, extraTimeAddedSeconds: 0 }
                        : prev.goals,
                    timers:
                      pendingEvent === 'Activaciones'
                        ? prev.timers
                        : {
                            ...prev.timers,
                            [pendingEvent]: {
                              ...prev.timers[pendingEvent],
                              durationSeconds: prev.configs[pendingEvent].durationSeconds,
                              remainingSeconds: prev.configs[pendingEvent].durationSeconds,
                              status: 'idle',
                              round: 1,
                              endsAt: undefined,
                            },
                          },
                    vs:
                      pendingEvent === 'VS'
                        ? { ...prev.vs, revanchasCount: 0 }
                        : prev.vs,
                    mechanics:
                      pendingEvent === 'Activaciones'
                        ? prev.mechanics
                        : {
                            ...prev.mechanics,
                            [pendingEvent]: {
                              ...prev.mechanics[pendingEvent],
                              fog: false,
                              frozen: false,
                              frozenScores: {},
                              multiplierActive: false,
                              multiplierSecondsLeft: 0,
                              multiplierGiftProgress: 0,
                            },
                          },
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

      {adjusting && (() => {
        const livePerson = state.participants.find((p) => p.id === adjusting.id) || adjusting
        const isEditingActive = state.selectedEvent === state.activeEvent
        return (
          <AdjustmentPanel
            participant={livePerson}
            currentScore={getParticipantEventScore(state, state.selectedEvent, livePerson)}
            modeLabel={state.selectedEvent}
            multiplierActive={
              isEditingActive ? state.mechanics[state.selectedEvent].multiplierActive : false
            }
            multiplierFactor={state.mechanics[state.selectedEvent].multiplierFactor}
            onClose={() => setAdjusting(null)}
            onApply={handleAdjustParticipantScore}
          />
        )
      })()}

      {editingParticipants && (
        <ParticipantDrawer
          participants={state.participants}
          teamNames={getTeamNames(state.configs.Equipos)}
          teamCount={state.configs.Equipos.teamCount}
          onUpdateTeamName={(teamId, nextName) =>
            handleUpdateConfig('Equipos', {
              teamNames: {
                ...getTeamNames(state.configs.Equipos),
                [teamId]: nextName,
              },
            })
          }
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

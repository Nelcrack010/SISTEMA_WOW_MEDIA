import 'server-only'

import { getPayloadClient } from '@/lib/payload'
import { isValidRouletteStyle } from '@/lib/roulette-themes'
import {
  addToEventScores,
  buildParticipantBreakdown,
  createInitialExtrasState,
  createInitialLiveState,
  createInitialRooms,
  formatClock,
} from '@/lib/wowmedia-defaults'
import type {
  CustomRoulette,
  EventMechanicsState,
  EventName,
  EventTimerState,
  GiftEvent,
  Participant,
  RoomInfo,
  SessionReportRecord,
  WowmediaLiveState,
} from '@/types/wowmedia'

const LIVE_STATE_KEY = 'wowmedia:live-state'
const BOOT_ID_KEY = 'wowmedia:last-boot-id'
const GIFT_BOOT_RESET_KEY = 'wowmedia:last-gift-boot-id'

const globalLockRef = globalThis as typeof globalThis & {
  __wowmediaStateWriteQueue?: Promise<void>
  __wowmediaProcessBootId?: string
  __wowmediaBootResetDoneFor?: string
  __wowmediaBootResetPromise?: Promise<void>
}

function getCurrentBootId(): string {
  if (process.env.WOWMEDIA_BOOT_ID) {
    return process.env.WOWMEDIA_BOOT_ID
  }
  if (!globalLockRef.__wowmediaProcessBootId) {
    globalLockRef.__wowmediaProcessBootId = `proc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  }
  return globalLockRef.__wowmediaProcessBootId
}

/**
 * Serializa todas las escrituras a payload_kv para evitar carreras entre el panel y TikTok Live.
 */
async function withStateWriteLock<T>(task: () => Promise<T>): Promise<T> {
  const prev = globalLockRef.__wowmediaStateWriteQueue ?? Promise.resolve()
  let release!: () => void
  const next = new Promise<void>((resolve) => {
    release = resolve
  })
  globalLockRef.__wowmediaStateWriteQueue = prev.then(() => next, () => next)

  await prev
  try {
    return await task()
  } finally {
    release()
  }
}

/**
 * Mantiene sincronizado el listado de participantes de la sala activa dentro de `rooms`.
 */
export function syncActiveRoomParticipants(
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
 * Fusiona un estado guardado con los valores predeterminados para garantizar compatibilidad ante nuevos campos.
 */
function normalizeLiveState(raw: Partial<WowmediaLiveState> | null): WowmediaLiveState {
  const defaults = createInitialLiveState()
  if (!raw || typeof raw !== 'object') return defaults

  const participants = Array.isArray(raw.participants)
    ? raw.participants
    : defaults.participants

  const defaultRooms = createInitialRooms(participants)
  // Respetar exactamente las salas guardadas sin re-agregar salas eliminadas
  const rooms: RoomInfo[] =
    Array.isArray(raw.rooms) && raw.rooms.length > 0 ? raw.rooms : defaultRooms

  // Combinar configuraciones por dinámica conservando nuevos campos como teamNames
  const normalizedConfigs = Object.fromEntries(
    Object.entries(defaults.configs).map(([event, defCfg]) => {
      const savedCfg = raw.configs?.[event as EventName]
      return [
        event,
        {
          ...defCfg,
          ...(savedCfg ?? {}),
          teamNames: {
            ...(defCfg.teamNames ?? { rosa: 'Equipo Rosa', azul: 'Equipo Azul', morado: 'Equipo Morado' }),
            ...(savedCfg?.teamNames ?? {}),
          },
        },
      ]
    }),
  ) as WowmediaLiveState['configs']

  // Integrar nuevos iconos activadores de 1 punto en catálogos ya existentes sin duplicar ni pisar cambios del usuario
  const baseCatalog =
    Array.isArray(raw.giftCatalog) && raw.giftCatalog.length > 0
      ? [...raw.giftCatalog]
      : [...defaults.giftCatalog]
  const normKey = (name: string) =>
    name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
  const existingKeys = new Set(baseCatalog.map((g) => normKey(g.name)))
  let nextCatId = Math.max(0, ...baseCatalog.map((g) => g.id)) + 1
  for (const defItem of defaults.giftCatalog) {
    const k = normKey(defItem.name)
    if (!existingKeys.has(k)) {
      baseCatalog.push({ ...defItem, id: nextCatId++ })
      existingKeys.add(k)
    }
  }

  return {
    ...defaults,
    ...raw,
    rooms,
    timers: { ...defaults.timers, ...(raw.timers ?? {}) },
    mechanics: { ...defaults.mechanics, ...(raw.mechanics ?? {}) },
    configs: normalizedConfigs,
    obsWidgets: { ...defaults.obsWidgets, ...(raw.obsWidgets ?? {}) },
    vs: { ...defaults.vs, ...(raw.vs ?? {}) },
    goals: { ...defaults.goals, ...(raw.goals ?? {}) },
    potato: { ...defaults.potato, ...(raw.potato ?? {}) },
    participants,
    collectionPaused: Boolean(raw.collectionPaused),
    donorIconActivations:
      raw.donorIconActivations && typeof raw.donorIconActivations === 'object'
        ? raw.donorIconActivations
        : {},
    eventScores:
      raw.eventScores && typeof raw.eventScores === 'object' ? raw.eventScores : {},
    giftCatalog: baseCatalog,
    giftEvents: Array.isArray(raw.giftEvents) ? raw.giftEvents : defaults.giftEvents,
    sessions: Array.isArray(raw.sessions) ? raw.sessions : defaults.sessions,
    extras: (() => {
      const defExtras = createInitialExtrasState()
      const rawExtras = raw.extras
      if (!rawExtras || typeof rawExtras !== 'object') return defExtras
      const legacyMode =
        rawExtras.rouletteMode === 'participantes' ||
        rawExtras.rouletteMode === 'retos' ||
        rawExtras.rouletteMode === 'personalizada'
          ? rawExtras.rouletteMode
          : defExtras.rouletteMode
      const legacyItems = Array.isArray(rawExtras.rouletteItems)
        ? rawExtras.rouletteItems.filter((x): x is string => typeof x === 'string')
        : defExtras.rouletteItems
      const legacyHistory = Array.isArray(rawExtras.rouletteHistory)
        ? rawExtras.rouletteHistory.slice(0, 12)
        : defExtras.rouletteHistory
      const legacySpinItems = Array.isArray(rawExtras.rouletteSpinItems)
        ? rawExtras.rouletteSpinItems.filter((x): x is string => typeof x === 'string')
        : defExtras.rouletteSpinItems

      // Normalizar cuadros de ruletas personalizadas (o migrar desde los campos legacy)
      const normalizedRoulettes: CustomRoulette[] = (() => {
        if (Array.isArray(rawExtras.roulettes) && rawExtras.roulettes.length > 0) {
          const valid = rawExtras.roulettes
            .filter((item): item is CustomRoulette => Boolean(item && typeof item === 'object' && typeof item.id === 'string'))
            .map((item, idx) => ({
              id: item.id,
              name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : `Ruleta ${idx + 1}`,
              mode:
                item.mode === 'participantes' || item.mode === 'retos' || item.mode === 'personalizada'
                  ? item.mode
                  : ('personalizada' as const),
              styleId: isValidRouletteStyle(item.styleId) ? item.styleId : ('classic' as const),
              items: Array.isArray(item.items)
                ? item.items.filter((x): x is string => typeof x === 'string')
                : [],
              removeWinner: Boolean(item.removeWinner),
              history: Array.isArray(item.history)
                ? item.history.filter((x): x is string => typeof x === 'string').slice(0, 12)
                : [],
              spinId: typeof item.spinId === 'number' && Number.isFinite(item.spinId) ? item.spinId : 0,
              spinStartAt:
                typeof item.spinStartAt === 'number' && Number.isFinite(item.spinStartAt) ? item.spinStartAt : 0,
              startAngle:
                typeof item.startAngle === 'number' && Number.isFinite(item.startAngle) ? item.startAngle : 0,
              targetAngle:
                typeof item.targetAngle === 'number' && Number.isFinite(item.targetAngle) ? item.targetAngle : 0,
              spinItems: Array.isArray(item.spinItems)
                ? item.spinItems.filter((x): x is string => typeof x === 'string')
                : [],
              winner: typeof item.winner === 'string' ? item.winner : null,
              spinDurationMs:
                typeof item.spinDurationMs === 'number' && Number.isFinite(item.spinDurationMs)
                  ? Math.max(1500, Math.min(10000, item.spinDurationMs))
                  : 3800,
              showTitleOnLive: item.showTitleOnLive !== false,
            }))
          if (valid.length > 0) return valid
        }

        const defaults = defExtras.roulettes ?? []
        if (defaults.length === 0) return []
        return [
          {
            ...defaults[0],
            mode: legacyMode,
            items: legacyItems,
            removeWinner: Boolean(rawExtras.rouletteRemoveWinner),
            history: legacyHistory,
            spinId: rawExtras.rouletteSpinId ?? 0,
            spinStartAt: rawExtras.rouletteSpinStartAt ?? 0,
            startAngle: rawExtras.rouletteStartAngle ?? 0,
            targetAngle: rawExtras.rouletteTargetAngle ?? 0,
            spinItems: legacySpinItems,
            winner: rawExtras.rouletteWinner ?? null,
          },
          ...defaults.slice(1),
        ]
      })()

      const activeRouletteId =
        typeof rawExtras.activeRouletteId === 'string' &&
        normalizedRoulettes.some((r) => r.id === rawExtras.activeRouletteId)
          ? rawExtras.activeRouletteId
          : (normalizedRoulettes[0]?.id ?? defExtras.activeRouletteId)

      return {
        ...defExtras,
        ...rawExtras,
        rouletteMode: legacyMode,
        rouletteItems: legacyItems,
        rouletteRemoveWinner: Boolean(rawExtras.rouletteRemoveWinner),
        rouletteHistory: legacyHistory,
        rouletteSpinItems: legacySpinItems,
        roulettes: normalizedRoulettes,
        activeRouletteId,
        tapTapTarget:
          typeof rawExtras.tapTapTarget === 'number' && Number.isFinite(rawExtras.tapTapTarget)
            ? Math.max(100, rawExtras.tapTapTarget)
            : defExtras.tapTapTarget,
        tapTapManualOffset:
          typeof rawExtras.tapTapManualOffset === 'number' &&
          Number.isFinite(rawExtras.tapTapManualOffset)
            ? rawExtras.tapTapManualOffset
            : defExtras.tapTapManualOffset,
        tapTapReward:
          typeof rawExtras.tapTapReward === 'string'
            ? rawExtras.tapTapReward
            : defExtras.tapTapReward,
        tapTapSource:
          rawExtras.tapTapSource === 'room_total' || rawExtras.tapTapSource === 'session'
            ? rawExtras.tapTapSource
            : defExtras.tapTapSource,
        tapTapShowTopUsers:
          typeof rawExtras.tapTapShowTopUsers === 'boolean'
            ? rawExtras.tapTapShowTopUsers
            : defExtras.tapTapShowTopUsers,
        quickNotes: Array.isArray(rawExtras.quickNotes)
          ? rawExtras.quickNotes.slice(0, 30)
          : defExtras.quickNotes,
      }
    })(),
    collectionHistory: Array.isArray(raw.collectionHistory)
      ? raw.collectionHistory.slice(0, 1000)
      : (Array.isArray(raw.giftEvents) ? raw.giftEvents : defaults.giftEvents).map((ev) => {
          const target = participants.find((p) => p.id === ev.participantId)
          return {
            id: `hist-migrated-${ev.id}`,
            timestamp: raw.updatedAt ?? new Date().toISOString(),
            timeLabel: ev.time,
            room: ev.room || raw.room || '@sweetdance_wow',
            mode: (raw.activeEvent ?? 'Activaciones') as WowmediaLiveState['activeEvent'],
            round: 1,
            kind: ev.source === 'manual' ? ('gift_manual' as const) : ('gift_tiktok' as const),
            participantId: ev.participantId,
            participantName: target?.name ?? 'Sin asignar',
            participantUser: target?.user ?? '—',
            donorOrActor: ev.donor,
            detail: `Regalo ${ev.gift}`,
            pointsDelta: ev.points,
            resultingScore: target?.score,
            externalId: ev.externalId,
          }
        }),
  }
}

/**
 * Combina regalos recibidos en el servidor (TikTok Live) cuando un PUT del navegador
 * llega con una versión anterior para evitar borrar eventos recientes.
 */
function mergeNewerServerTikTokEvents(
  clientState: WowmediaLiveState,
  serverState: WowmediaLiveState,
): WowmediaLiveState {
  if ((serverState.version ?? 0) <= (clientState.version ?? 0)) {
    return clientState
  }

  if (serverState.room.trim().toLowerCase() !== clientState.room.trim().toLowerCase()) {
    return clientState
  }

  // Si el operador inició una nueva ronda desde el panel, respetar el reinicio sin reinyectar puntos previos
  const clientRound = clientState.timers[clientState.activeEvent]?.round
  const serverRound = serverState.timers[serverState.activeEvent]?.round
  if (typeof clientRound === 'number' && typeof serverRound === 'number' && clientRound !== serverRound) {
    return clientState
  }

  const clientExtIds = new Set(
    clientState.giftEvents.map((e) => e.externalId).filter((x): x is string => Boolean(x)),
  )
  const usedIds = new Set(clientState.giftEvents.map((e) => e.id))
  let nextUniqueId = Math.max(0, ...clientState.giftEvents.map((e) => e.id))
  const maxClientId = nextUniqueId

  const missedServerEvents: GiftEvent[] = []
  for (const ev of serverState.giftEvents) {
    if (ev.room && ev.room.trim().toLowerCase() !== clientState.room.trim().toLowerCase()) {
      continue
    }
    const alreadyPresent = ev.externalId
      ? clientExtIds.has(ev.externalId)
      : usedIds.has(ev.id) && ev.id <= maxClientId
    if (alreadyPresent) continue

    const isServerTikTok = ev.source === 'tiktok' || Boolean(ev.externalId) || ev.id > maxClientId
    if (!isServerTikTok) continue

    const safeId = usedIds.has(ev.id) ? ++nextUniqueId : ev.id
    usedIds.add(safeId)
    missedServerEvents.push({ ...ev, id: safeId })
  }

  if (missedServerEvents.length === 0) {
    return {
      ...clientState,
      totalEventsCount: Math.max(clientState.totalEventsCount, serverState.totalEventsCount),
    }
  }

  const bonusByParticipant = new Map<number, { points: number; gift: string }>()
  for (const ev of missedServerEvents) {
    if (ev.participantId > 0) {
      const prev = bonusByParticipant.get(ev.participantId) ?? { points: 0, gift: ev.gift }
      bonusByParticipant.set(ev.participantId, {
        points: prev.points + ev.points,
        gift: prev.gift,
      })
    }
  }

  const mergedParticipants = clientState.participants.map((p) => {
    const serverCopy = serverState.participants.find((sp) => sp.id === p.id)
    const bonus = bonusByParticipant.get(p.id)
    return {
      ...p,
      avatarUrl: p.avatarUrl || serverCopy?.avatarUrl,
      score: bonus ? p.score + bonus.points : p.score,
      // Preservar siempre el icono activador asignado a la participante
      gift: p.gift,
    }
  })

  // Incorporar activaciones por icono creadas por los regalos recién llegados desde TikTok
  const mergedDonorIconActivations: Record<string, number> = {
    ...(clientState.donorIconActivations ?? {}),
  }
  for (let i = missedServerEvents.length - 1; i >= 0; i -= 1) {
    const ev = missedServerEvents[i]
    if (ev.isTriggerIcon && ev.participantId > 0) {
      const k = ev.donor.trim().toLowerCase().replace(/^@+/, '')
      if (k) {
        mergedDonorIconActivations[`@${k}`] = ev.participantId
      }
    }
  }

  const existingHistoryIds = new Set((clientState.collectionHistory ?? []).map((h) => h.id))
  const existingHistoryExtIds = new Set(
    (clientState.collectionHistory ?? [])
      .map((h) => h.externalId)
      .filter((x): x is string => Boolean(x)),
  )
  const missedHistoryEntries = (serverState.collectionHistory ?? []).filter(
    (h) => !existingHistoryIds.has(h.id) && (!h.externalId || !existingHistoryExtIds.has(h.externalId)),
  )

  let mergedEventScores = clientState.eventScores ?? {}
  if (clientState.activeEvent !== 'Activaciones') {
    for (const [participantId, bonus] of bonusByParticipant.entries()) {
      mergedEventScores = addToEventScores(
        mergedEventScores,
        clientState.activeEvent,
        participantId,
        bonus.points,
      )
    }
  }

  return {
    ...clientState,
    participants: mergedParticipants,
    donorIconActivations: mergedDonorIconActivations,
    eventScores: mergedEventScores,
    rooms: syncActiveRoomParticipants(clientState.rooms, clientState.room, mergedParticipants),
    giftEvents: [...missedServerEvents, ...clientState.giftEvents].slice(0, 200),
    collectionHistory: [...missedHistoryEntries, ...(clientState.collectionHistory ?? [])].slice(0, 1000),
    totalEventsCount: Math.max(
      clientState.totalEventsCount + missedServerEvents.length,
      serverState.totalEventsCount,
    ),
  }
}

/**
 * Detecta si el estado almacenado corresponde únicamente a la semilla demo heredada sin actividad real.
 */
function isLegacyDemoSeedOnly(state: WowmediaLiveState): boolean {
  const history = state.collectionHistory ?? []
  const hasOnlySeedHistory =
    history.length > 0 && history.every((entry) => entry.id.startsWith('hist-seed-'))
  const hasSeedGifts =
    state.giftEvents.length === 5 &&
    state.giftEvents[0]?.donor === '@soyluis_27' &&
    state.giftEvents[0]?.points === 29999
  return hasOnlySeedHistory && hasSeedGifts && state.sessions.length === 0
}

/**
 * Comprueba si dos desgloses por participante tienen exactamente los mismos puntajes.
 */
function hasSameBreakdown(
  a: SessionReportRecord['participantBreakdown'],
  b: SessionReportRecord['participantBreakdown'],
): boolean {
  if (!a || !b || a.length !== b.length) return false
  return a.every((row, idx) => row.id === b[idx].id && row.score === b[idx].score)
}

/**
 * Archiva puntajes pendientes de la sesión anterior en el historial y reinicia todos los puntos a 0
 * para iniciar como un nuevo día al abrir el programa.
 */
export function resetStateForProgramStartup(current: WowmediaLiveState): WowmediaLiveState {
  const syncedRooms = syncActiveRoomParticipants(current.rooms, current.room, current.participants)
  const legacyDemo = isLegacyDemoSeedOnly(current)
  const now = new Date()
  const dateLabelPrefix = now.toLocaleDateString('es-CO', {
    day: '2-digit',
    month: '2-digit',
  })
  const timeLabel = now.toLocaleTimeString('es-CO', {
    hour: '2-digit',
    minute: '2-digit',
  })

  let nextSessions = [...(current.sessions ?? [])]

  if (!legacyDemo) {
    // Respaldar automáticamente cualquier sala que haya quedado con puntos > 0 antes de reiniciar
    const archivedSessions: SessionReportRecord[] = []
    syncedRooms.forEach((room, idx) => {
      const activePlayers = room.participants.filter((p) => p.active || p.score > 0)
      const totalDiamonds = activePlayers.reduce((sum, p) => sum + (p.score || 0), 0)
      if (totalDiamonds <= 0) return

      const breakdown = buildParticipantBreakdown(room.participants)
      const latestForRoom = nextSessions.find(
        (s) => s.room.toLowerCase() === room.handle.toLowerCase(),
      )
      if (
        latestForRoom &&
        latestForRoom.diamonds === totalDiamonds &&
        hasSameBreakdown(latestForRoom.participantBreakdown, breakdown)
      ) {
        return
      }

      const sorted = [...activePlayers].sort((a, b) => b.score - a.score)
      const unassignedCount = current.giftEvents.filter(
        (g) =>
          g.participantId === 0 &&
          (!g.room || g.room.toLowerCase() === room.handle.toLowerCase()),
      ).length

      archivedSessions.push({
        id: `ses-startup-${Date.now()}-${idx}`,
        dateLabel: `Cierre ${dateLabelPrefix} ${timeLabel}`,
        room: room.handle,
        mode: 'Activaciones',
        durationLabel:
          current.sessionSeconds > 0 ? formatClock(current.sessionSeconds, true) : 'Sin límite',
        diamonds: totalDiamonds,
        winner: sorted[0]?.name ?? 'Sin ganadora',
        status: 'Respaldo',
        unassignedCount,
        eventsCount: current.totalEventsCount,
        reason: 'Guardado automático al iniciar nuevo día',
        participantBreakdown: breakdown,
      })
    })

    if (archivedSessions.length > 0) {
      nextSessions = [...archivedSessions, ...nextSessions].slice(0, 60)
    }
  }

  const resetRooms: RoomInfo[] = syncedRooms.map((room) => {
    let firstActiveAssigned = false
    const resetMembers: Participant[] = room.participants.map((p) => {
      const isTurn = p.active && !firstActiveAssigned
      if (isTurn) firstActiveAssigned = true
      return {
        ...p,
        score: 0,
        wins: 0,
        eliminatedFromGoals: false,
        potatoStatus: isTurn ? 'turno' : 'espera',
      }
    })
    return {
      ...room,
      isLive: false,
      participants: resetMembers,
    }
  })

  const activeRoomObj =
    resetRooms.find((r) => r.handle.toLowerCase() === current.room.toLowerCase()) ?? resetRooms[0]
  const resetActiveParticipants = activeRoomObj ? activeRoomObj.participants : []
  const activeIds = resetActiveParticipants.filter((p) => p.active).map((p) => p.id)

  const resetTimers = Object.fromEntries(
    Object.entries(current.timers).map(([event, timer]) => {
      const dur = current.configs[event as EventName]?.durationSeconds ?? timer.durationSeconds
      return [
        event,
        {
          durationSeconds: dur,
          remainingSeconds: dur,
          status: 'idle',
          round: 1,
          endsAt: undefined,
        } satisfies EventTimerState,
      ]
    }),
  ) as Record<EventName, EventTimerState>

  const resetMechanics = Object.fromEntries(
    Object.entries(current.mechanics).map(([event, mech]) => [
      event,
      {
        ...mech,
        fog: false,
        frozen: false,
        frozenScores: {},
        multiplierActive: false,
        multiplierSecondsLeft: 0,
        multiplierGiftProgress: 0,
      } satisfies EventMechanicsState,
    ]),
  ) as Record<EventName, EventMechanicsState>

  return normalizeLiveState({
    ...current,
    version: (current.version ?? 0) + 1,
    updatedAt: now.toISOString(),
    connected: false,
    collectionPaused: false,
    sessionSeconds: 0,
    totalEventsCount: 0,
    rooms: resetRooms,
    participants: resetActiveParticipants,
    donorIconActivations: {},
    eventScores: {},
    giftEvents: [],
    timers: resetTimers,
    mechanics: resetMechanics,
    vs: {
      ...current.vs,
      leftParticipantId: activeIds.includes(current.vs.leftParticipantId)
        ? current.vs.leftParticipantId
        : (activeIds[0] ?? 0),
      rightParticipantId:
        activeIds.includes(current.vs.rightParticipantId) &&
        current.vs.rightParticipantId !== current.vs.leftParticipantId
          ? current.vs.rightParticipantId
          : (activeIds.find((id) => id !== current.vs.leftParticipantId) ?? 0),
      revanchasCount: 0,
    },
    goals: {
      ...current.goals,
      representativeId: activeIds.includes(current.goals.representativeId)
        ? current.goals.representativeId
        : (activeIds[0] ?? 1),
      scenarioLevel: 1,
      extraTimeAddedSeconds: 0,
    },
    potato: {
      currentTurnParticipantId: activeIds[0] ?? 1,
      currentRound: 1,
      roundGoal: current.configs['Papa Quemada']?.potatoStepGoal ?? 30,
      turnScore: 0,
      championParticipantId: null,
    },
    sessions: nextSessions,
    collectionHistory: legacyDemo ? [] : current.collectionHistory,
  })
}

/**
 * Ejecuta una sola vez por arranque del programa el reinicio automático de puntos de un nuevo día,
 * preservando salas, cuentas, configuraciones y respaldando puntos previos en el historial.
 */
export async function ensureStartupReset(): Promise<void> {
  if (process.env.NEXT_PHASE === 'phase-production-build') return

  const bootId = getCurrentBootId()
  if (globalLockRef.__wowmediaBootResetDoneFor === bootId) return

  if (!globalLockRef.__wowmediaBootResetPromise) {
    globalLockRef.__wowmediaBootResetPromise = withStateWriteLock(async () => {
      if (globalLockRef.__wowmediaBootResetDoneFor === bootId) return

      const payload = await getPayloadClient()
      const stored = await payload.kv.get<Partial<WowmediaLiveState>>(LIVE_STATE_KEY)
      if (!stored) {
        const initial = createInitialLiveState()
        await payload.kv.set(LIVE_STATE_KEY, initial)
        await payload.kv.set(GIFT_BOOT_RESET_KEY, bootId)
        if (process.env.WOWMEDIA_BOOT_ID) {
          await payload.kv.set(BOOT_ID_KEY, bootId)
        }
        globalLockRef.__wowmediaBootResetDoneFor = bootId
        return
      }

      const current = normalizeLiveState(stored)

      // En Electron (con WOWMEDIA_BOOT_ID explícito), reinicio completo de nuevo día
      if (process.env.WOWMEDIA_BOOT_ID) {
        const lastBootId = await payload.kv.get<string>(BOOT_ID_KEY)
        if (lastBootId !== bootId) {
          const reset = resetStateForProgramStartup(current)
          await payload.kv.set(LIVE_STATE_KEY, reset)
          await payload.kv.set(BOOT_ID_KEY, bootId)
          await payload.kv.set(GIFT_BOOT_RESET_KEY, bootId)
        }
        globalLockRef.__wowmediaBootResetDoneFor = bootId
        return
      }

      // En web / dev / start: cada vez que se inicia el proceso del programa, limpiar el apartado
      // de regalos (giftEvents y contador) sin borrar participantes, cuentas ni puntajes en vivo.
      const lastGiftBootId = await payload.kv.get<string>(GIFT_BOOT_RESET_KEY)
      if (lastGiftBootId !== bootId) {
        if (current.giftEvents.length > 0 || current.totalEventsCount > 0 || Object.keys(current.donorIconActivations ?? {}).length > 0) {
          const cleared: WowmediaLiveState = {
            ...current,
            version: (current.version ?? 0) + 1,
            updatedAt: new Date().toISOString(),
            totalEventsCount: 0,
            giftEvents: [],
            donorIconActivations: {},
          }
          await payload.kv.set(LIVE_STATE_KEY, cleared)
        }
        await payload.kv.set(GIFT_BOOT_RESET_KEY, bootId)
      }
      globalLockRef.__wowmediaBootResetDoneFor = bootId
    }).catch((err) => {
      globalLockRef.__wowmediaBootResetPromise = undefined
      throw err
    })
  }

  return globalLockRef.__wowmediaBootResetPromise
}

/**
 * Lee el estado operativo en vivo desde SQLite (tabla payload_kv).
 */
export async function getLiveState(): Promise<WowmediaLiveState> {
  try {
    await ensureStartupReset()
    const payload = await getPayloadClient()
    const stored = await payload.kv.get<Partial<WowmediaLiveState>>(LIVE_STATE_KEY)
    if (!stored) {
      const initial = createInitialLiveState()
      // Intentar persistir el estado inicial; si falla (p.ej. tabla aún no creada en el
      // primer arranque), simplemente devolver el estado en memoria.
      try {
        await payload.kv.set(LIVE_STATE_KEY, initial)
      } catch {
        // La tabla puede no existir todavía durante el arranque inicial; se persistirá
        // en el próximo PUT del panel.
      }
      return initial
    }
    return normalizeLiveState(stored)
  } catch (error) {
    // Protección ante cualquier fallo de base de datos en el arranque
    console.warn('getLiveState: usando estado inicial en memoria por error de BD:', error)
    return createInitialLiveState()
  }
}

/**
 * Aplica una actualización atómica sobre el estado más reciente guardado en SQLite.
 */
export async function updateLiveState(
  updater: (current: WowmediaLiveState) => WowmediaLiveState | null,
): Promise<WowmediaLiveState> {
  await ensureStartupReset()
  return withStateWriteLock(async () => {
    const payload = await getPayloadClient()
    const stored = await payload.kv.get<Partial<WowmediaLiveState>>(LIVE_STATE_KEY)
    const current = normalizeLiveState(stored)
    const updated = updater(current)
    if (!updated) return current

    const syncedRooms = syncActiveRoomParticipants(
      updated.rooms,
      updated.room,
      updated.participants,
    )
    const normalized = normalizeLiveState({
      ...updated,
      rooms: syncedRooms,
      version: (current.version ?? 0) + 1,
      updatedAt: new Date().toISOString(),
    })
    await payload.kv.set(LIVE_STATE_KEY, normalized)
    return normalized
  })
}

/**
 * Persiste el estado operativo enviado desde el panel en SQLite (tabla payload_kv),
 * preservando eventos nuevos recibidos en el servidor y avanzando la versión monotónicamente.
 */
export async function saveLiveState(nextState: WowmediaLiveState): Promise<WowmediaLiveState> {
  await ensureStartupReset()
  return withStateWriteLock(async () => {
    const payload = await getPayloadClient()
    const storedRaw = await payload.kv.get<Partial<WowmediaLiveState>>(LIVE_STATE_KEY)
    const current = storedRaw ? normalizeLiveState(storedRaw) : null

    const normalizedClient = normalizeLiveState(nextState)
    const merged = current
      ? mergeNewerServerTikTokEvents(normalizedClient, current)
      : normalizedClient

    const nextVersion = Math.max(current?.version ?? 0, nextState.version ?? 0) + 1
    const finalState = normalizeLiveState({
      ...merged,
      rooms: syncActiveRoomParticipants(merged.rooms, merged.room, merged.participants),
      version: nextVersion,
      updatedAt: new Date().toISOString(),
    })
    await payload.kv.set(LIVE_STATE_KEY, finalState)
    return finalState
  })
}

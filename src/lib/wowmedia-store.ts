import 'server-only'

import { getPayloadClient } from '@/lib/payload'
import {
  addToEventScores,
  createInitialLiveState,
  createInitialRooms,
} from '@/lib/wowmedia-defaults'
import type { GiftEvent, Participant, RoomInfo, WowmediaLiveState } from '@/types/wowmedia'

const LIVE_STATE_KEY = 'wowmedia:live-state'

const globalLockRef = globalThis as typeof globalThis & {
  __wowmediaStateWriteQueue?: Promise<void>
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

  return {
    ...defaults,
    ...raw,
    rooms,
    timers: { ...defaults.timers, ...(raw.timers ?? {}) },
    mechanics: { ...defaults.mechanics, ...(raw.mechanics ?? {}) },
    configs: { ...defaults.configs, ...(raw.configs ?? {}) },
    obsWidgets: { ...defaults.obsWidgets, ...(raw.obsWidgets ?? {}) },
    vs: { ...defaults.vs, ...(raw.vs ?? {}) },
    goals: { ...defaults.goals, ...(raw.goals ?? {}) },
    potato: { ...defaults.potato, ...(raw.potato ?? {}) },
    participants,
    eventScores:
      raw.eventScores && typeof raw.eventScores === 'object' ? raw.eventScores : {},
    giftCatalog:
      Array.isArray(raw.giftCatalog) && raw.giftCatalog.length > 0
        ? raw.giftCatalog
        : defaults.giftCatalog,
    giftEvents: Array.isArray(raw.giftEvents) ? raw.giftEvents : defaults.giftEvents,
    sessions: Array.isArray(raw.sessions) ? raw.sessions : defaults.sessions,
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
      gift: bonus ? bonus.gift : p.gift,
    }
  })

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
 * Lee el estado operativo en vivo desde SQLite (tabla payload_kv).
 */
export async function getLiveState(): Promise<WowmediaLiveState> {
  try {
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

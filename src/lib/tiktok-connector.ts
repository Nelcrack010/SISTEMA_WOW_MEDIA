/**
 * Módulo servidor-only para conectar con cuentas reales de TikTok Live.
 *
 * Funciona en dos modos de forma transparente:
 *   1. Electron (Windows/Linux): envía comandos al servidor de control IPC de Electron
 *      si WOWMEDIA_ELECTRON_CTRL_PORT está activo (o existe ctrl-port.txt).
 *   2. Web / Desarrollo (next dev / next start): administra directamente la conexión
 *      real mediante `tiktok-live-connector` en el mismo proceso Node.js.
 */

import 'server-only'
import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'
import {
  addToEventScores,
  appendCollectionHistory,
  resolveAutoAssignParticipant,
} from '@/lib/wowmedia-defaults'
import { syncActiveRoomParticipants, updateLiveState } from '@/lib/wowmedia-store'
import type { WowmediaLiveState, GiftCatalogItem } from '@/types/wowmedia'

let giftExternalSeq = 0

export type TikTokConnectorStatus = {
  status: 'disconnected' | 'connecting' | 'connected' | 'error'
  username: string
  roomId?: string
  roomDisplayName?: string
  roomAvatarUrl?: string
  viewerCount?: number
  error?: string
  connectedAt?: string
  giftsReceived: number
  membersJoined: number
  likesReceived: number
}

export type TikTokWorkerCommand =
  | { type: 'connect'; username: string }
  | { type: 'disconnect' }

export type TikTokWorkerEvent =
  | {
      type: 'status'
      status: TikTokConnectorStatus['status']
      username: string
      roomId?: string
      roomDisplayName?: string
      roomAvatarUrl?: string
      viewerCount?: number
      error?: string
    }
  | {
      type: 'roomInfo'
      viewerCount?: number
      roomDisplayName?: string
      roomAvatarUrl?: string
    }
  | {
      type: 'gift'
      username: string
      displayName: string
      avatarUrl?: string
      giftName: string
      giftId: number
      giftIconUrl?: string
      repeatCount: number
      points: number
      toUsername?: string
      toDisplayName?: string
    }
  | { type: 'member'; username: string; displayName: string; avatarUrl?: string }
  | { type: 'like'; username: string; displayName: string; avatarUrl?: string; likeCount: number }

type DirectConnectionHandle = {
  disconnect: () => Promise<void> | void
}

type GlobalTikTokStore = {
  status: TikTokConnectorStatus
  directConnection: DirectConnectionHandle | null
  currentUsername: string
}

const globalRef = globalThis as typeof globalThis & {
  __wowmediaTikTokStore?: GlobalTikTokStore
}

function getStore(): GlobalTikTokStore {
  if (!globalRef.__wowmediaTikTokStore) {
    globalRef.__wowmediaTikTokStore = {
      status: {
        status: 'disconnected',
        username: '',
        giftsReceived: 0,
        membersJoined: 0,
        likesReceived: 0,
      },
      directConnection: null,
      currentUsername: '',
    }
  }
  return globalRef.__wowmediaTikTokStore
}

export function getTikTokConnectorStatus(): TikTokConnectorStatus {
  return { ...getStore().status }
}

export function resolveElectronUserDataDirs(): string[] {
  const appName = 'WOWMEDIA LIVE'
  const dirs: string[] = []
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
    dirs.push(path.join(appData, appName))
  } else if (process.platform === 'darwin') {
    dirs.push(path.join(os.homedir(), 'Library', 'Application Support', appName))
  } else {
    const xdgConfig = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
    dirs.push(path.join(xdgConfig, appName))
  }
  return dirs
}

export function resolveElectronCtrlPort(): string | null {
  if (process.env.WOWMEDIA_ELECTRON_CTRL_PORT) {
    return process.env.WOWMEDIA_ELECTRON_CTRL_PORT
  }

  for (const dir of resolveElectronUserDataDirs()) {
    const filePath = path.join(dir, 'ctrl-port.txt')
    try {
      if (fs.existsSync(filePath)) {
        const val = fs.readFileSync(filePath, 'utf8').trim()
        if (val && /^\d+$/.test(val)) return val
      }
    } catch {
      // Continuar con el siguiente candidato
    }
  }

  return null
}

export function resolveElectronInternalToken(): string | null {
  if (process.env.WOWMEDIA_INTERNAL_TOKEN) {
    return process.env.WOWMEDIA_INTERNAL_TOKEN
  }

  for (const dir of resolveElectronUserDataDirs()) {
    const filePath = path.join(dir, 'ctrl-token.txt')
    try {
      if (fs.existsSync(filePath)) {
        const val = fs.readFileSync(filePath, 'utf8').trim()
        if (val.length >= 16) return val
      }
    } catch {
      // Continuar con el siguiente candidato
    }
  }

  return null
}

function extractUserAvatar(user: Record<string, unknown> | undefined): string | undefined {
  if (!user) return undefined
  const candidates = [
    user.profilePictureUrl,
    (user.profilePicture as Record<string, unknown> | undefined)?.urls,
    (user.avatarThumb as Record<string, unknown> | undefined)?.urlList,
    (user.avatar_thumb as Record<string, unknown> | undefined)?.url_list,
    user.avatarMedium,
    user.avatarThumb,
  ]
  for (const item of candidates) {
    if (typeof item === 'string' && item.startsWith('http')) return item
    if (Array.isArray(item)) {
      const first = item.find((u) => typeof u === 'string' && u.startsWith('http'))
      if (typeof first === 'string') return first
    }
  }
  return undefined
}

function extractGiftIconUrl(event: Record<string, unknown>): string | undefined {
  const giftObj = event.gift as Record<string, unknown> | undefined
  const extInfo = event.extendedGiftInfo as Record<string, unknown> | undefined
  const giftDetails = event.giftDetails as Record<string, unknown> | undefined
  const candidates = [
    (extInfo?.image as Record<string, unknown> | undefined)?.url_list,
    (extInfo?.image as Record<string, unknown> | undefined)?.urlList,
    (extInfo?.icon as Record<string, unknown> | undefined)?.url_list,
    (extInfo?.icon as Record<string, unknown> | undefined)?.urlList,
    (giftObj?.image as Record<string, unknown> | undefined)?.urlList,
    (giftObj?.image as Record<string, unknown> | undefined)?.url_list,
    (giftObj?.icon as Record<string, unknown> | undefined)?.urlList,
    (giftObj?.icon as Record<string, unknown> | undefined)?.url_list,
    (giftDetails?.giftImage as Record<string, unknown> | undefined)?.giftPictureUrl,
  ]
  for (const item of candidates) {
    if (typeof item === 'string' && item.startsWith('http')) return item
    if (Array.isArray(item)) {
      const first = item.find((u) => typeof u === 'string' && u.startsWith('http'))
      if (typeof first === 'string') return first
    }
  }
  return undefined
}

async function resolveRoomFromApiLive(username: string): Promise<{
  roomId?: string
  isLive?: boolean
  displayName?: string
  avatarUrl?: string
}> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 7000)
    const url = `https://www.tiktok.com/api-live/user/room/?aid=1988&sourceType=54&uniqueId=${encodeURIComponent(username)}`
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'application/json',
        'Accept-Language': 'es-419,es;q=0.9,en;q=0.8',
        Referer: `https://www.tiktok.com/@${encodeURIComponent(username)}`,
      },
      cache: 'no-store',
      signal: controller.signal,
    })
    clearTimeout(timer)
    if (!res.ok) return {}
    const json = (await res.json()) as {
      data?: {
        user?: Record<string, unknown>
        liveRoom?: Record<string, unknown>
      }
    }
    const user = json.data?.user
    const rawRoomId =
      typeof user?.roomId === 'string' && user.roomId !== '0'
        ? user.roomId
        : undefined
    const status = Number(user?.status ?? json.data?.liveRoom?.status ?? 0)
    const isLive = Boolean(rawRoomId && status === 2)
    return {
      roomId: rawRoomId,
      isLive,
      displayName: typeof user?.nickname === 'string' ? user.nickname : undefined,
      avatarUrl: extractUserAvatar(user),
    }
  } catch {
    return {}
  }
}

async function connectDirectTikTok(rawUsername: string): Promise<void> {
  const store = getStore()
  const username = rawUsername.replace(/^@+/, '').trim()
  if (!username) return

  if (store.directConnection) {
    try {
      await store.directConnection.disconnect()
    } catch {
      // Ignorar errores al cerrar sesión previa
    }
    store.directConnection = null
  }

  store.currentUsername = username
  await applyTikTokEvent({ type: 'status', status: 'connecting', username })

  try {
    const { TikTokLiveConnection, WebcastEvent, ControlEvent } = await import(
      'tiktok-live-connector'
    )

    const connection = new TikTokLiveConnection(username, {
      processInitialData: false,
      enableExtendedGiftInfo: true,
    })

    store.directConnection = connection as unknown as DirectConnectionHandle

    connection.on(ControlEvent.ERROR, (payload: { info?: string; exception?: unknown }) => {
      void applyTikTokEvent({
        type: 'status',
        status: 'error',
        username,
        error: payload?.info ?? String(payload?.exception ?? 'Error de conexión con TikTok Live'),
      })
    })

    const seenGiftKeys = new Map<string, number>()
    const markGiftSeen = (key: string): boolean => {
      const now = Date.now()
      if (seenGiftKeys.size > 400) {
        for (const [k, ts] of seenGiftKeys.entries()) {
          if (now - ts > 180000) seenGiftKeys.delete(k)
        }
      }
      if (seenGiftKeys.has(key)) return true
      seenGiftKeys.set(key, now)
      return false
    }

    connection.on(WebcastEvent.GIFT, (rawEvent) => {
      const event = rawEvent as unknown as Record<string, unknown>
      const user = event.user as Record<string, unknown> | undefined
      const toUser = event.toUser as Record<string, unknown> | undefined
      const common = event.common as Record<string, unknown> | undefined
      const giftObj = event.gift as Record<string, unknown> | undefined
      const giftDetails = event.giftDetails as Record<string, unknown> | undefined
      const extInfo = event.extendedGiftInfo as Record<string, unknown> | undefined

      const donorUser = String(user?.uniqueId ?? user?.displayId ?? 'desconocido')
      const displayName = String(user?.nickname ?? donorUser)
      const toUsername = typeof toUser?.uniqueId === 'string' && toUser.uniqueId.trim()
        ? toUser.uniqueId.trim()
        : typeof toUser?.displayId === 'string' && toUser.displayId.trim()
          ? toUser.displayId.trim()
          : undefined
      const toDisplayName = String(
        toUser?.nickname ?? event.toMemberNickname ?? toUsername ?? '',
      ).trim() || undefined
      const receiverName = toDisplayName ?? toUsername ?? ''

      // En tiktok-live-connector v2.6 (proto v3): type/combo/diamondCount viven en event.gift
      // y repeatEnd llega como número (0 o 1), no booleano.
      const giftType = Number(
        giftObj?.type ?? giftDetails?.giftType ?? extInfo?.type ?? event.giftType ?? 0,
      )
      const isComboGift =
        giftType === 1 || giftObj?.combo === true || extInfo?.combo === true
      const isRepeatEnd = event.repeatEnd === true || Number(event.repeatEnd) === 1
      if (isComboGift && !isRepeatEnd) return

      const repeatCount = Math.max(1, Number(event.repeatCount ?? 1) || 1)
      const giftId = Number(event.giftId ?? giftObj?.id ?? extInfo?.id ?? 0) || 0
      const msgId = String(common?.msgId ?? '').trim()
      const groupId = String(event.groupId ?? '').trim()

      // Evitar duplicados exactos por msgId o cierre repetido del mismo combo (groupId)
      if (msgId && markGiftSeen(`msg:${msgId}`)) return
      if (isComboGift && groupId && groupId !== '0') {
        if (markGiftSeen(`grp:${donorUser}:${giftId}:${groupId}`)) return
      }

      const giftName = String(
        extInfo?.name ?? giftObj?.name ?? giftDetails?.giftName ?? event.giftName ?? `Gift#${giftId}`,
      )
      const pointsPerUnit =
        Number(
          giftObj?.diamondCount ??
            extInfo?.diamond_count ??
            extInfo?.diamondCount ??
            giftDetails?.diamondCount ??
            event.diamondCount ??
            0,
        ) || 0

      console.log(
        `[TikTok GIFT] @${donorUser} -> ${giftName} (id=${giftId}) x${repeatCount} = ${pointsPerUnit * repeatCount} pts${receiverName ? ` [para: ${receiverName}]` : ''}`,
      )

      const giftIconUrl = extractGiftIconUrl(event)

      void applyTikTokEvent({
        type: 'gift',
        username: donorUser,
        displayName,
        avatarUrl: extractUserAvatar(user),
        giftName,
        giftId,
        giftIconUrl,
        repeatCount,
        points: pointsPerUnit * repeatCount,
        toUsername,
        toDisplayName,
      })
    })

    connection.on(WebcastEvent.MEMBER, (rawEvent) => {
      const event = rawEvent as unknown as Record<string, unknown>
      const user = event.user as Record<string, unknown> | undefined
      void applyTikTokEvent({
        type: 'member',
        username: String(user?.uniqueId ?? user?.displayId ?? 'desconocido'),
        displayName: String(user?.nickname ?? user?.displayId ?? 'Espectador'),
        avatarUrl: extractUserAvatar(user),
      })
    })

    connection.on(WebcastEvent.LIKE, (rawEvent) => {
      const event = rawEvent as unknown as Record<string, unknown>
      const user = event.user as Record<string, unknown> | undefined
      void applyTikTokEvent({
        type: 'like',
        username: String(user?.uniqueId ?? user?.displayId ?? 'desconocido'),
        displayName: String(user?.nickname ?? user?.displayId ?? 'Espectador'),
        avatarUrl: extractUserAvatar(user),
        likeCount: Number(event.likeCount ?? 1) || 1,
      })
    })

    connection.on(WebcastEvent.ROOM_USER, (rawEvent) => {
      const event = rawEvent as unknown as Record<string, unknown>
      const count = Number(event.total ?? event.viewerCount ?? event.totalUser ?? 0)
      if (Number.isFinite(count) && count >= 0) {
        void applyTikTokEvent({ type: 'roomInfo', viewerCount: count })
      }
    })

    connection.on(WebcastEvent.STREAM_END, () => {
      void applyTikTokEvent({
        type: 'status',
        status: 'disconnected',
        username,
        error: 'La transmisión en vivo de TikTok finalizó.',
      })
      store.directConnection = null
    })

    // Obtener roomId directo desde api-live/user/room/ para evitar fallos cuando el HTML devuelve SIGI_STATE vacío
    const preResolved = await resolveRoomFromApiLive(username)
    if (preResolved.roomId && preResolved.isLive === false) {
      throw new Error(`@${username} no está transmitiendo en vivo en este momento.`)
    }

    const state = (await (preResolved.roomId
      ? connection.connect(preResolved.roomId)
      : connection.connect())) as { roomId?: string }
    let roomDisplayName: string | undefined = preResolved.displayName
    let roomAvatarUrl: string | undefined = preResolved.avatarUrl
    let viewerCount: number | undefined

    try {
      const info = (await connection.fetchRoomInfo()) as Record<string, unknown> | null
      const dataNode = (info?.data as Record<string, unknown> | undefined) ?? info
      const owner = dataNode?.owner as Record<string, unknown> | undefined
      if (typeof owner?.nickname === 'string') roomDisplayName = owner.nickname
      roomAvatarUrl = extractUserAvatar(owner) ?? roomAvatarUrl
      if (typeof dataNode?.user_count === 'number') viewerCount = dataNode.user_count
    } catch {
      // Datos adicionales opcionales
    }

    await applyTikTokEvent({
      type: 'status',
      status: 'connected',
      username,
      roomId: state?.roomId ? String(state.roomId) : preResolved.roomId,
      roomDisplayName,
      roomAvatarUrl,
      viewerCount,
    })
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err)
    const friendlyMsg = /offline|not live|room_id|isn't online/i.test(rawMsg)
      ? `@${username} no está transmitiendo en vivo en este momento.`
      : rawMsg
    await applyTikTokEvent({
      type: 'status',
      status: 'error',
      username,
      error: friendlyMsg,
    })
    store.directConnection = null
  }
}

async function disconnectDirectTikTok(): Promise<void> {
  const store = getStore()
  if (store.directConnection) {
    try {
      await store.directConnection.disconnect()
    } catch {
      // Ignorar errores al desconectar
    }
    store.directConnection = null
  }
  await applyTikTokEvent({
    type: 'status',
    status: 'disconnected',
    username: store.currentUsername,
  })
}

/**
 * Envía un comando al worker TikTok (Electron IPC si existe, o conexión directa Node.js).
 */
export function sendTikTokConnectorCommand(cmd: TikTokWorkerCommand): void {
  const ctrlPort = resolveElectronCtrlPort()
  const internalToken = resolveElectronInternalToken()

  if (!ctrlPort) {
    if (cmd.type === 'connect') {
      void connectDirectTikTok(cmd.username)
    } else if (cmd.type === 'disconnect') {
      void disconnectDirectTikTok()
    }
    return
  }

  const body = JSON.stringify(cmd)
  const req = http.request({
    hostname: '127.0.0.1',
    port: Number(ctrlPort),
    path: '/tiktok-cmd',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
      'x-internal-token': internalToken ?? '',
    },
  })
  req.on('error', () => {
    // Si el servidor de control de Electron no responde, usar conexión directa
    if (cmd.type === 'connect') {
      void connectDirectTikTok(cmd.username)
    } else if (cmd.type === 'disconnect') {
      void disconnectDirectTikTok()
    }
  })
  req.write(body)
  req.end()
}

/**
 * Procesa un evento recibido del worker o de la conexión directa y actualiza el estado en vivo.
 */
export async function applyTikTokEvent(event: TikTokWorkerEvent): Promise<void> {
  const store = getStore()

  if (event.type === 'status') {
    store.status = {
      ...store.status,
      status: event.status,
      username: event.username,
      roomId: event.roomId ?? (event.status === 'disconnected' ? undefined : store.status.roomId),
      roomDisplayName:
        event.roomDisplayName ??
        (event.status === 'disconnected' ? undefined : store.status.roomDisplayName),
      roomAvatarUrl:
        event.roomAvatarUrl ??
        (event.status === 'disconnected' ? undefined : store.status.roomAvatarUrl),
      viewerCount:
        event.viewerCount ??
        (event.status === 'disconnected' ? undefined : store.status.viewerCount),
      error: event.error,
      connectedAt: event.status === 'connected' ? new Date().toISOString() : store.status.connectedAt,
      giftsReceived: event.status === 'connected' ? 0 : store.status.giftsReceived,
      membersJoined: event.status === 'connected' ? 0 : store.status.membersJoined,
      likesReceived: event.status === 'connected' ? 0 : store.status.likesReceived,
    }

    if (event.status === 'connected' && event.username) {
      try {
        const targetHandle = `@${event.username.replace(/^@+/, '')}`
        await updateLiveState((current) => {
          const syncedRooms = syncActiveRoomParticipants(
            current.rooms,
            current.room,
            current.participants,
          )
          if (current.room.trim().toLowerCase() === targetHandle.toLowerCase()) {
            return { ...current, rooms: syncedRooms, connected: true }
          }
          const existingRoom = syncedRooms.find(
            (r) => r.id.toLowerCase() === targetHandle.toLowerCase(),
          )
          const nextParticipants = existingRoom ? existingRoom.participants : []
          const nextRooms = existingRoom
            ? syncedRooms
            : [
                ...syncedRooms,
                {
                  id: targetHandle.toLowerCase(),
                  handle: targetHandle,
                  name: event.roomDisplayName || targetHandle.replace(/^@+/, ''),
                  avatarUrl: event.roomAvatarUrl,
                  tiktokLinked: true,
                  tiktokUrl: `https://www.tiktok.com/${targetHandle}`,
                  isLive: true,
                  participants: nextParticipants,
                },
              ]
          return {
            ...current,
            room: existingRoom?.handle ?? targetHandle,
            rooms: nextRooms,
            participants: nextParticipants,
            eventScores:
              current.room.trim().toLowerCase() === targetHandle.toLowerCase()
                ? current.eventScores
                : {},
            connected: true,
          }
        })
      } catch {
        // No bloquear
      }
    }
    if (event.status === 'disconnected' || event.status === 'error') {
      try {
        await updateLiveState((current) => ({ ...current, connected: false }))
      } catch {
        // No bloquear
      }
    }
    return
  }

  if (event.type === 'roomInfo') {
    store.status = {
      ...store.status,
      viewerCount: event.viewerCount ?? store.status.viewerCount,
      roomDisplayName: event.roomDisplayName ?? store.status.roomDisplayName,
      roomAvatarUrl: event.roomAvatarUrl ?? store.status.roomAvatarUrl,
    }
    return
  }

  if (event.type === 'gift') {
    store.status = { ...store.status, giftsReceived: store.status.giftsReceived + 1 }
    await applyGiftToState(event)
    return
  }

  if (event.type === 'member') {
    store.status = { ...store.status, membersJoined: store.status.membersJoined + 1 }
    return
  }

  if (event.type === 'like') {
    store.status = {
      ...store.status,
      likesReceived: store.status.likesReceived + (event.likeCount ?? 1),
    }
    await applyLikeToState(event)
  }
}

function normalizeGiftKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

function matchGiftInCatalog(
  giftId: number,
  giftName: string,
  catalog: GiftCatalogItem[],
): GiftCatalogItem | null {
  // Priorizar coincidencia exacta por ID oficial de TikTok para evitar confundir nombres similares
  if (giftId > 0) {
    const byId = catalog.find(
      (g) => g.tiktokGiftId === giftId && !/\b[x×]\s*\d+\b/i.test(g.name),
    )
    if (byId) return byId
    const anyById = catalog.find((g) => g.tiktokGiftId === giftId)
    if (anyById) return anyById
  }

  const key = normalizeGiftKey(giftName)
  if (!key) return null
  return catalog.find((g) => normalizeGiftKey(g.name) === key) ?? null
}

async function applyGiftToState(
  event: Extract<TikTokWorkerEvent, { type: 'gift' }>,
): Promise<void> {
  try {
    await updateLiveState((state) => {
      const catalogItem = matchGiftInCatalog(event.giftId, event.giftName, state.giftCatalog)
      const repeatCount = Math.max(1, event.repeatCount || 1)
      const fallbackUnitPoints = event.points > 0 ? Math.max(1, Math.round(event.points / repeatCount)) : 1
      const pointsPerUnit = catalogItem?.points ?? fallbackUnitPoints
      const totalPoints = pointsPerUnit * repeatCount

      const donorHandle = `@${event.username}`
      const donorAccountName = event.displayName?.trim() || donorHandle
      const participant = resolveAutoAssignParticipant(state, {
        donorHandle,
        giftName: catalogItem?.name ?? event.giftName,
        tiktokGiftId: event.giftId || catalogItem?.tiktokGiftId,
        receiverUser: event.toUsername,
        receiverName: event.toDisplayName,
      })

      const activeMech = state.mechanics[state.activeEvent]
      const multiplier = activeMech.multiplierActive ? activeMech.multiplierFactor : 1
      const effectivePoints = totalPoints * multiplier

      // Preservar el icono activador (p.gift / p.giftIconUrl) asignado al participante
      const nextParticipants = participant
        ? state.participants.map((p) =>
            p.id === participant.id
              ? {
                  ...p,
                  score: p.score + effectivePoints,
                  avatarUrl: p.avatarUrl || event.avatarUrl,
                  name: p.name || event.displayName,
                }
              : p,
          )
        : state.participants

      const now = new Date()
      const timeStr = [now.getHours(), now.getMinutes(), now.getSeconds()]
        .map((n) => String(n).padStart(2, '0'))
        .join(':')

      const nextEventId = Math.max(0, ...state.giftEvents.map((g) => g.id)) + 1
      const externalId = `tk-${Date.now()}-${++giftExternalSeq}`
      const giftLabel = catalogItem?.name ?? event.giftName
      const updatedTarget = participant
        ? nextParticipants.find((p) => p.id === participant.id)
        : undefined
      const currentRound = state.timers[state.activeEvent]?.round ?? 1

      const nextHistory = appendCollectionHistory(state.collectionHistory, {
        id: `hist-${externalId}`,
        timeLabel: timeStr,
        room: state.room,
        mode: state.activeEvent,
        round: currentRound,
        kind: 'gift_tiktok',
        participantId: participant?.id ?? 0,
        participantName: updatedTarget?.name ?? 'Sin asignar',
        participantUser: updatedTarget?.user ?? '—',
        donorOrActor: donorAccountName,
        detail: `Regalo ${giftLabel}${event.repeatCount > 1 ? ` x${event.repeatCount}` : ''}${event.toDisplayName ? ` (para ${event.toDisplayName})` : ''}`,
        pointsDelta: effectivePoints,
        resultingScore: updatedTarget?.score,
        multiplierApplied: activeMech.multiplierActive ? activeMech.multiplierFactor : undefined,
        externalId,
      })

      // Mantener siempre Activaciones (p.score) y además sumar al marcador propio de la dinámica activa
      const nextEventScores =
        participant && state.activeEvent !== 'Activaciones'
          ? addToEventScores(state.eventScores, state.activeEvent, participant.id, effectivePoints)
          : state.eventScores

      return {
        ...state,
        participants: nextParticipants,
        eventScores: nextEventScores,
        totalEventsCount: state.totalEventsCount + 1,
        giftEvents: [
          {
            id: nextEventId,
            donor: donorHandle,
            donorName: donorAccountName,
            gift: giftLabel,
            giftIconUrl: catalogItem?.iconUrl ?? event.giftIconUrl,
            points: effectivePoints,
            time: timeStr,
            participantId: participant?.id ?? 0,
            room: state.room,
            source: 'tiktok',
            externalId,
            tiktokGiftId: event.giftId || catalogItem?.tiktokGiftId,
            receiverUser: event.toUsername ? `@${event.toUsername.replace(/^@+/, '')}` : undefined,
            receiverName: event.toDisplayName,
          },
          ...state.giftEvents.slice(0, 199),
        ],
        collectionHistory: nextHistory,
        mechanics: {
          ...state.mechanics,
          [state.activeEvent]: {
            ...activeMech,
            multiplierGiftProgress: activeMech.multiplierGiftProgress + 1,
          },
        },
      }
    })
  } catch (err) {
    console.error('[TikTok connector] Error aplicando regalo al estado:', err)
  }
}

async function applyLikeToState(
  event: Extract<TikTokWorkerEvent, { type: 'like' }>,
): Promise<void> {
  try {
    await updateLiveState((state) => {
      const cfg = state.configs[state.activeEvent]
      if (!cfg.tapTapEnabled) return null

      const likeCount = event.likeCount ?? 1
      const pointsEarned = Math.floor(likeCount / cfg.tapTapLikesPerPoint) * cfg.tapTapPointsValue
      if (pointsEarned <= 0) return null

      const donorHandle = `@${event.username}`
      const donorAccountName = event.displayName?.trim() || donorHandle
      const participant =
        state.participants.find(
          (p) => p.active && p.user.toLowerCase() === donorHandle.toLowerCase(),
        ) ?? null

      if (!participant) return null

      const nextParticipants = state.participants.map((p) =>
        p.id === participant.id
          ? {
              ...p,
              score: p.score + pointsEarned,
              avatarUrl: p.avatarUrl || event.avatarUrl,
            }
          : p,
      )
      const updatedTarget = nextParticipants.find((p) => p.id === participant.id)
      const currentRound = state.timers[state.activeEvent]?.round ?? 1

      const nextHistory = appendCollectionHistory(state.collectionHistory, {
        room: state.room,
        mode: state.activeEvent,
        round: currentRound,
        kind: 'tap_tap',
        participantId: participant.id,
        participantName: participant.name,
        participantUser: participant.user,
        donorOrActor: donorAccountName,
        detail: `Tap-Tap (${likeCount} likes)`,
        pointsDelta: pointsEarned,
        resultingScore: updatedTarget?.score,
      })

      // Mantener siempre Activaciones (p.score) y además sumar al marcador propio de la dinámica activa
      const nextEventScores =
        state.activeEvent !== 'Activaciones'
          ? addToEventScores(state.eventScores, state.activeEvent, participant.id, pointsEarned)
          : state.eventScores

      return {
        ...state,
        participants: nextParticipants,
        eventScores: nextEventScores,
        collectionHistory: nextHistory,
      }
    })
  } catch (err) {
    console.error('[TikTok connector] Error aplicando likes al estado:', err)
  }
}

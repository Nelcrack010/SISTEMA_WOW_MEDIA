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
  advanceGoalLevelIfReached,
  appendCollectionHistory,
  isMetasCollecting,
  normalizeDonorHandleKey,
  resolveGiftRouting,
} from '@/lib/wowmedia-defaults'
import { syncActiveRoomParticipants, updateLiveState } from '@/lib/wowmedia-store'
import type { LivePollState, PollOptionState, PollVoteEntry, WowmediaLiveState, GiftCatalogItem } from '@/types/wowmedia'

let giftExternalSeq = 0

export type TikTokLikerEntry = {
  username: string
  displayName: string
  avatarUrl?: string
  likes: number
  lastAt: string
}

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
  /** Total acumulado real de likes reportado por TikTok para la sala actual */
  roomTotalLikes?: number
  /** Top de usuarios que más tap-taps han enviado en la sesión */
  topLikers?: TikTokLikerEntry[]
  /** Cantidad total de usuarios distintos que enviaron tap-taps */
  uniqueLikersCount?: number
  /** Versión del listener activo (4 = protobuf v3 gifts + likes ranking + chat/encuestas) */
  listenerVersion?: number
}

export type TikTokWorkerCommand =
  | { type: 'connect'; username: string; roomId?: string }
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
  | {
      type: 'like'
      username: string
      displayName: string
      avatarUrl?: string
      likeCount: number
      totalLikeCount?: number
    }
  | {
      type: 'chat'
      username: string
      displayName: string
      avatarUrl?: string
      comment: string
    }

type DirectConnectionHandle = {
  disconnect: () => Promise<void> | void
}

type GlobalTikTokStore = {
  status: TikTokConnectorStatus
  directConnection: DirectConnectionHandle | null
  currentUsername: string
  flushPendingCombos?: (reason: string) => void
  connectSeq?: number
  /** Acumulado de tap-taps por usuario (@uniqueId en minúsculas) */
  likersMap?: Map<string, TikTokLikerEntry>
  /** Restos de likes pendientes de convertir en puntos por participante */
  likeRemainders?: Map<number, number>
  /** Último roomId válido conocido por usuario para reconectar sin volver a consultar api-live */
  lastRoomIds?: Record<string, string>
  /** Dispatcher actual para que sockets abiertos sobrevivan a hot-reloads con lógica actualizada */
  dispatchEvent?: (event: TikTokWorkerEvent) => Promise<void>
  /** Estado en memoria de la encuesta en vivo (conteo rápido por comentarios sin saturar SQLite) */
  pollState?: LivePollState
  /** Registro de voto por usuario (@uniqueId) para contar 1 voto por persona */
  pollVoters?: Map<string, string>
}

const DEFAULT_POLL_COLORS = ['#10b981', '#ef4444', '#3b82f6', '#a855f7']

function createInitialPollState(): LivePollState {
  return {
    status: 'idle',
    question: '¿Hacemos reto especial ahora?',
    durationSeconds: 60,
    remainingSeconds: 60,
    allowVoteChange: true,
    options: [
      { id: 'opt-1', label: 'SÍ', keyword: 'SI', votes: 0, color: DEFAULT_POLL_COLORS[0] },
      { id: 'opt-2', label: 'NO', keyword: 'NO', votes: 0, color: DEFAULT_POLL_COLORS[1] },
    ],
    totalVotes: 0,
    recentVotes: [],
  }
}

function normalizePollText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Detecta a qué opción de la encuesta corresponde un comentario del chat.
 * Soporta acentos, signos, mayúsculas y estiramientos comunes (ej. "SÍ!!", "siiii", "noo").
 */
function matchPollOption(comment: string, options: PollOptionState[]): PollOptionState | null {
  const clean = normalizePollText(comment)
  if (!clean) return null
  // Reducir letras repetidas consecutivas ("siiii" -> "si", "nooo" -> "no")
  const collapsed = clean.replace(/(.)\1+/g, '$1')
  const words = clean.split(' ')
  const collapsedWords = collapsed.split(' ')

  for (const opt of options) {
    const rawKey = normalizePollText(opt.keyword || opt.label)
    if (!rawKey) continue
    const keyCollapsed = rawKey.replace(/(.)\1+/g, '$1')
    if (clean === rawKey || collapsed === keyCollapsed) return opt
    if (rawKey.includes(' ')) {
      if (clean.includes(rawKey) || collapsed.includes(keyCollapsed)) return opt
    } else if (words.includes(rawKey) || collapsedWords.includes(keyCollapsed)) {
      return opt
    }
  }
  return null
}

function syncPollTimer(poll: LivePollState): LivePollState {
  if (poll.status !== 'running' || !poll.endsAt) return poll
  const rem = Math.max(0, Math.ceil((poll.endsAt - Date.now()) / 1000))
  poll.remainingSeconds = rem
  if (rem <= 0) {
    poll.status = 'finished'
    poll.endsAt = undefined
  }
  return poll
}

export function getLivePollState(): LivePollState {
  const store = getStore()
  if (!store.pollState) {
    store.pollState = createInitialPollState()
  }
  const poll = syncPollTimer(store.pollState)
  const totalVotes = poll.options.reduce((sum, o) => sum + o.votes, 0)
  poll.totalVotes = totalVotes
  return {
    ...poll,
    options: poll.options.map((o) => ({ ...o })),
    recentVotes: poll.recentVotes.map((v) => ({ ...v })),
  }
}

export function startLivePoll(input: {
  question: string
  options: Array<{ label: string; keyword?: string; color?: string }>
  durationSeconds: number
  allowVoteChange?: boolean
}): LivePollState {
  const store = getStore()
  const cleanOptions: PollOptionState[] = input.options
    .slice(0, 4)
    .map((opt, idx) => {
      const label = String(opt.label ?? '').trim() || `Opción ${idx + 1}`
      const keyword = String(opt.keyword ?? label).trim() || label
      return {
        id: `opt-${idx + 1}`,
        label,
        keyword,
        votes: 0,
        color: opt.color || DEFAULT_POLL_COLORS[idx % DEFAULT_POLL_COLORS.length],
      }
    })
  const finalOptions =
    cleanOptions.length >= 2 ? cleanOptions : createInitialPollState().options
  const durationSeconds = Math.max(10, Math.min(3600, Math.round(input.durationSeconds || 60)))
  const now = Date.now()
  store.pollVoters = new Map()
  store.pollState = {
    status: 'running',
    question: input.question.trim() || 'Encuesta en vivo',
    durationSeconds,
    remainingSeconds: durationSeconds,
    startedAt: now,
    endsAt: now + durationSeconds * 1000,
    allowVoteChange: input.allowVoteChange !== false,
    options: finalOptions,
    totalVotes: 0,
    recentVotes: [],
  }
  return getLivePollState()
}

export function stopLivePoll(): LivePollState {
  const store = getStore()
  const poll = syncPollTimer(store.pollState ?? createInitialPollState())
  store.pollState = {
    ...poll,
    status: 'finished',
    endsAt: undefined,
  }
  return getLivePollState()
}

export function resetLivePoll(): LivePollState {
  const store = getStore()
  const prev = store.pollState ?? createInitialPollState()
  store.pollVoters = new Map()
  store.pollState = {
    ...prev,
    status: 'idle',
    remainingSeconds: prev.durationSeconds,
    startedAt: undefined,
    endsAt: undefined,
    options: prev.options.map((o) => ({ ...o, votes: 0 })),
    totalVotes: 0,
    recentVotes: [],
  }
  return getLivePollState()
}

export function adjustManualPollVote(optionId: string, delta: number): LivePollState {
  const store = getStore()
  const poll = store.pollState ?? createInitialPollState()
  const nextOptions = poll.options.map((o) =>
    o.id === optionId ? { ...o, votes: Math.max(0, o.votes + Math.round(delta)) } : o,
  )
  store.pollState = {
    ...poll,
    options: nextOptions,
    totalVotes: nextOptions.reduce((sum, o) => sum + o.votes, 0),
  }
  return getLivePollState()
}

function recordChatPollVote(event: {
  username: string
  displayName: string
  comment: string
}): void {
  const store = getStore()
  const poll = store.pollState
  if (!poll || poll.status !== 'running') return
  syncPollTimer(poll)
  if (poll.status !== 'running') return

  const matched = matchPollOption(event.comment, poll.options)
  if (!matched) return

  const voters = store.pollVoters ?? new Map<string, string>()
  store.pollVoters = voters
  const voterKey = String(event.username ?? 'desconocido').replace(/^@+/, '').trim().toLowerCase()
  if (!voterKey || voterKey === 'desconocido') return

  const previousOptionId = voters.get(voterKey)
  if (previousOptionId === matched.id) return
  if (previousOptionId && !poll.allowVoteChange) return

  if (previousOptionId) {
    const prevOpt = poll.options.find((o) => o.id === previousOptionId)
    if (prevOpt && prevOpt.votes > 0) prevOpt.votes -= 1
  }
  matched.votes += 1
  voters.set(voterKey, matched.id)
  poll.totalVotes = poll.options.reduce((sum, o) => sum + o.votes, 0)

  const entry: PollVoteEntry = {
    username: String(event.username).replace(/^@+/, '').trim(),
    displayName: event.displayName || event.username,
    optionId: matched.id,
    optionLabel: matched.label,
    at: new Date().toLocaleTimeString('es-CO', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
  }
  poll.recentVotes = [entry, ...poll.recentVotes.slice(0, 19)]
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
        roomTotalLikes: 0,
        topLikers: [],
        uniqueLikersCount: 0,
        listenerVersion: 0,
      },
      directConnection: null,
      currentUsername: '',
      likersMap: new Map(),
      likeRemainders: new Map(),
    }
  }
  if (!globalRef.__wowmediaTikTokStore.likersMap) {
    globalRef.__wowmediaTikTokStore.likersMap = new Map()
  }
  if (!globalRef.__wowmediaTikTokStore.likeRemainders) {
    globalRef.__wowmediaTikTokStore.likeRemainders = new Map()
  }
  if (!globalRef.__wowmediaTikTokStore.lastRoomIds) {
    globalRef.__wowmediaTikTokStore.lastRoomIds = {}
  }
  // Actualizar siempre el dispatcher para que conexiones abiertas usen la versión más reciente
  globalRef.__wowmediaTikTokStore.dispatchEvent = applyTikTokEvent
  return globalRef.__wowmediaTikTokStore
}

function buildTopLikers(likersMap: Map<string, TikTokLikerEntry>, limit = 25): TikTokLikerEntry[] {
  return Array.from(likersMap.values())
    .sort((a, b) => b.likes - a.likes || b.lastAt.localeCompare(a.lastAt))
    .slice(0, limit)
}

export function getTikTokConnectorStatus(): TikTokConnectorStatus {
  const store = getStore()
  const likersMap = store.likersMap ?? new Map<string, TikTokLikerEntry>()
  return {
    ...store.status,
    roomTotalLikes: store.status.roomTotalLikes ?? 0,
    topLikers: buildTopLikers(likersMap, 25),
    uniqueLikersCount: likersMap.size,
  }
}

/**
 * Reinicia el contador de likes de la sesión y el ranking de usuarios sin desconectar el LIVE.
 */
export function resetTikTokLikes(): void {
  const store = getStore()
  store.likersMap?.clear()
  store.likeRemainders?.clear()
  store.status = {
    ...store.status,
    likesReceived: 0,
    topLikers: [],
    uniqueLikersCount: 0,
  }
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

/**
 * Extrae el roomId real desde el HTML moderno de TikTok (`__UNIVERSAL_DATA_FOR_REHYDRATION__` o `SIGI_STATE`).
 * Evita depender de `tiktok-live-connector`, que solo busca `SIGI_STATE` y suele recibir HTTP 403 en `api-live`.
 */
async function resolveRoomFromProfileHtml(
  username: string,
  pagePath: '' | '/live' = '',
): Promise<{
  roomId?: string
  isLive?: boolean
  displayName?: string
  avatarUrl?: string
}> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 7500)
  try {
    const res = await fetch(`https://www.tiktok.com/@${encodeURIComponent(username)}${pagePath}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'es-419,es;q=0.9,en;q=0.8',
      },
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!res.ok) return {}
    const html = await res.text()

    const universalMatch = html.match(
      /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/,
    )
    if (universalMatch?.[1]) {
      try {
        const data = JSON.parse(universalMatch[1]) as Record<string, unknown>
        const defaultScope = data.__DEFAULT_SCOPE__ as Record<string, unknown> | undefined
        const userDetail = defaultScope?.['webapp.user-detail'] as Record<string, unknown> | undefined
        const userInfo = userDetail?.userInfo as Record<string, unknown> | undefined
        const user = userInfo?.user as Record<string, unknown> | undefined
        const rawRoomId =
          typeof user?.roomId === 'string' && user.roomId !== '0' ? user.roomId : undefined
        if (rawRoomId) {
          return {
            roomId: rawRoomId,
            isLive: true,
            displayName: typeof user?.nickname === 'string' ? user.nickname : undefined,
            avatarUrl: extractUserAvatar(user),
          }
        }
      } catch {
        // Continuar con los demás extractores
      }
    }

    const sigiMatch = html.match(/<script id="SIGI_STATE"[^>]*>([\s\S]*?)<\/script>/)
    if (sigiMatch?.[1]) {
      try {
        const sigi = JSON.parse(sigiMatch[1]) as Record<string, unknown>
        const liveRoomNode = sigi.LiveRoom as
          | { liveRoomUserInfo?: { user?: Record<string, unknown>; liveRoom?: Record<string, unknown> } }
          | undefined
        const liveUser = liveRoomNode?.liveRoomUserInfo?.user
        const liveRoom = liveRoomNode?.liveRoomUserInfo?.liveRoom
        const liveRoomId =
          typeof liveUser?.roomId === 'string' && liveUser.roomId !== '0'
            ? liveUser.roomId
            : typeof liveRoom?.roomId === 'string' && liveRoom.roomId !== '0'
              ? liveRoom.roomId
              : undefined
        if (liveRoomId) {
          return {
            roomId: liveRoomId,
            isLive: Number(liveRoom?.status ?? liveUser?.status ?? 2) === 2,
            displayName: typeof liveUser?.nickname === 'string' ? liveUser.nickname : undefined,
            avatarUrl: extractUserAvatar(liveUser),
          }
        }

        const userModule = sigi.UserModule as
          | { users?: Record<string, Record<string, unknown>> }
          | undefined
        const usersMap = userModule?.users ?? {}
        const matchedKey =
          Object.keys(usersMap).find((k) => k.toLowerCase() === username.toLowerCase()) ??
          Object.keys(usersMap)[0]
        const user = matchedKey ? usersMap[matchedKey] : undefined
        const rawRoomId =
          typeof user?.roomId === 'string' && user.roomId !== '0' ? user.roomId : undefined
        if (rawRoomId) {
          return {
            roomId: rawRoomId,
            isLive: true,
            displayName: typeof user?.nickname === 'string' ? user.nickname : undefined,
            avatarUrl: extractUserAvatar(user),
          }
        }
      } catch {
        // Continuar
      }
    }

    // Último fallback directo en HTML cuando TikTok incrusta room_id en JSON
    const regexMatch = html.match(/"roomId"\s*:\s*"(\d{15,24})"/)
    if (regexMatch?.[1]) {
      return { roomId: regexMatch[1], isLive: true }
    }

    return {}
  } catch {
    return {}
  } finally {
    clearTimeout(timer)
  }
}

async function resolveRoomFromApiLive(username: string): Promise<{
  roomId?: string
  isLive?: boolean
  status?: number
  displayName?: string
  avatarUrl?: string
}> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 7000)
  try {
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
    if (!res.ok) return {}
    const json = (await res.json()) as {
      data?: {
        user?: Record<string, unknown>
        liveRoom?: Record<string, unknown>
      }
    }
    const user = json.data?.user
    const liveRoom = json.data?.liveRoom
    const rawRoomId =
      typeof user?.roomId === 'string' && user.roomId !== '0'
        ? user.roomId
        : typeof liveRoom?.roomId === 'string' && liveRoom.roomId !== '0'
          ? liveRoom.roomId
          : typeof liveRoom?.id_str === 'string' && liveRoom.id_str !== '0'
            ? liveRoom.id_str
            : undefined
    const status = Number(user?.status ?? liveRoom?.status ?? 0)
    const isLive = Boolean(rawRoomId && status === 2)
    return {
      roomId: rawRoomId,
      isLive,
      status,
      displayName: typeof user?.nickname === 'string' ? user.nickname : undefined,
      avatarUrl: extractUserAvatar(user),
    }
  } catch {
    return {}
  } finally {
    clearTimeout(timer)
  }
}

async function disconnectWithTimeout(handle: DirectConnectionHandle | null, timeoutMs = 2000): Promise<void> {
  if (!handle) return
  try {
    await Promise.race([
      Promise.resolve(handle.disconnect()),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ])
  } catch {
    // Ignorar errores al cerrar sesión previa
  }
}

async function connectDirectTikTok(rawUsername: string, preferredRoomId?: string): Promise<void> {
  const store = getStore()
  const username = rawUsername.replace(/^@+/, '').trim()
  if (!username) return
  const userKey = username.toLowerCase()
  const cleanPreferredRoomId =
    preferredRoomId && /^\d{10,24}$/.test(preferredRoomId.trim()) ? preferredRoomId.trim() : undefined

  const dispatch = (ev: TikTokWorkerEvent) => (store.dispatchEvent ?? applyTikTokEvent)(ev)

  const mySeq = (store.connectSeq ?? 0) + 1
  store.connectSeq = mySeq
  const isStale = () => store.connectSeq !== mySeq

  const prevConn = store.directConnection
  store.directConnection = null
  store.flushPendingCombos?.('reconnect')
  store.flushPendingCombos = undefined
  await disconnectWithTimeout(prevConn)
  if (isStale()) return

  store.currentUsername = username
  await dispatch({ type: 'status', status: 'connecting', username })

  try {
    const { TikTokLiveConnection, WebcastEvent, ControlEvent, RoomIdRouteConfig } = await import(
      'tiktok-live-connector'
    )
    // Evitar que la librería golpee el endpoint de pago Business de Euler Stream (HTTP 401)
    if (RoomIdRouteConfig) {
      RoomIdRouteConfig.skipFetchRoomIdFromEulerRoute = true
    }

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

    const firstPositiveNumber = (...values: unknown[]): number => {
      for (const value of values) {
        const n = Number(value)
        if (Number.isFinite(n) && n > 0) return n
      }
      return 0
    }

    const firstNonEmptyString = (...values: unknown[]): string => {
      for (const value of values) {
        if (typeof value === 'string' && value.trim()) return value.trim()
      }
      return ''
    }

    type PendingComboPayload = Omit<Extract<TikTokWorkerEvent, { type: 'gift' }>, 'repeatCount' | 'points'> & {
      pointsPerUnit: number
    }
    type ComboEntry = {
      sentCount: number
      maxCount: number
      payload: PendingComboPayload
      timer: ReturnType<typeof setTimeout> | null
      updatedAt: number
    }
    const comboTracker = new Map<string, ComboEntry>()

    const emitComboDelta = (key: string, entry: ComboEntry, reason: string) => {
      if (entry.timer) {
        clearTimeout(entry.timer)
        entry.timer = null
      }
      const delta = entry.maxCount - entry.sentCount
      if (delta <= 0) return
      entry.sentCount = entry.maxCount
      entry.updatedAt = Date.now()
      const totalPts = entry.payload.pointsPerUnit * delta
      console.log(
        `[TikTok GIFT:${reason}] @${entry.payload.username} -> ${entry.payload.giftName} (id=${entry.payload.giftId}) x${delta} = ${totalPts} pts [key=${key}]`,
      )
      void dispatch({
        ...entry.payload,
        repeatCount: delta,
        points: totalPts,
      })
    }

    const flushAllCombos = (reason: string) => {
      for (const [key, entry] of comboTracker.entries()) {
        emitComboDelta(key, entry, reason)
        comboTracker.delete(key)
      }
    }
    store.flushPendingCombos = flushAllCombos

    const attachListeners = (conn: InstanceType<typeof TikTokLiveConnection>) => {
      conn.on(ControlEvent.ERROR, (payload: { info?: string; exception?: unknown }) => {
        if (isStale()) return
        const info = payload?.info ?? ''
        const errText = info || String(payload?.exception ?? 'Error de conexión con TikTok Live')
        // Un fallo al decodificar un mensaje puntual no debe marcar la transmisión como desconectada
        if (/decoding|decoded data/i.test(errText)) {
          console.warn('[TikTok WARN] Mensaje omitido por decodificación:', errText)
          return
        }
        console.error('[TikTok ERROR]', errText)
        void dispatch({
          type: 'status',
          status: 'error',
          username,
          error: errText,
        })
      })

      conn.on(WebcastEvent.GIFT, (rawEvent) => {
        if (isStale()) return
        const event = rawEvent as unknown as Record<string, unknown>
        const user = event.user as Record<string, unknown> | undefined
        const toUser = event.toUser as Record<string, unknown> | undefined
        const common = event.common as Record<string, unknown> | undefined
        const giftObj = event.gift as Record<string, unknown> | undefined
        const giftDetails = event.giftDetails as Record<string, unknown> | undefined
        const extInfo = event.extendedGiftInfo as Record<string, unknown> | undefined

        const donorUser = firstNonEmptyString(user?.uniqueId, user?.displayId) || 'desconocido'
        const displayName = firstNonEmptyString(user?.nickname, donorUser) || donorUser
        const toUsername = firstNonEmptyString(toUser?.uniqueId, toUser?.displayId) || undefined
        const toDisplayName =
          firstNonEmptyString(toUser?.nickname, event.toMemberNickname, toUsername) || undefined
        const receiverName = toDisplayName ?? toUsername ?? ''

        const giftType = firstPositiveNumber(
          giftObj?.type,
          giftDetails?.giftType,
          extInfo?.type,
          event.giftType,
        )
        const isStreakGift = giftType === 1
        const isRepeatEnd = event.repeatEnd === true || Number(event.repeatEnd) === 1
        const repeatCount = Math.max(1, firstPositiveNumber(event.repeatCount, event.comboCount, 1))
        const giftId = firstPositiveNumber(event.giftId, giftObj?.id, extInfo?.id)
        const msgId = String(common?.msgId ?? '').trim()
        const groupId = String(event.groupId ?? '').trim()

        if (msgId && msgId !== '0' && markGiftSeen(`msg:${msgId}`)) return

        const giftName =
          firstNonEmptyString(extInfo?.name, giftObj?.name, giftDetails?.giftName, event.giftName) ||
          `Gift#${giftId}`
        const pointsPerUnit = firstPositiveNumber(
          giftObj?.diamondCount,
          extInfo?.diamond_count,
          extInfo?.diamondCount,
          giftDetails?.diamondCount,
          event.diamondCount,
        )
        const giftIconUrl = extractGiftIconUrl(event)

        const basePayload: PendingComboPayload = {
          type: 'gift',
          username: donorUser,
          displayName,
          avatarUrl: extractUserAvatar(user),
          giftName,
          giftId,
          giftIconUrl,
          pointsPerUnit,
          toUsername,
          toDisplayName,
        }

        if (isStreakGift && groupId && groupId !== '0') {
          const now = Date.now()
          if (comboTracker.size > 300) {
            for (const [k, v] of comboTracker.entries()) {
              if (!v.timer && now - v.updatedAt > 600000) comboTracker.delete(k)
            }
          }
          const comboKey = `${donorUser}:${giftId}:${groupId}`
          const existing = comboTracker.get(comboKey)
          const entry: ComboEntry = existing ?? {
            sentCount: 0,
            maxCount: 0,
            payload: basePayload,
            timer: null,
            updatedAt: now,
          }
          if (repeatCount > entry.maxCount) {
            entry.maxCount = repeatCount
          }
          entry.payload = {
            ...entry.payload,
            pointsPerUnit: Math.max(entry.payload.pointsPerUnit, pointsPerUnit),
            giftIconUrl: entry.payload.giftIconUrl ?? giftIconUrl,
            toUsername: entry.payload.toUsername ?? toUsername,
            toDisplayName: entry.payload.toDisplayName ?? toDisplayName,
          }
          entry.updatedAt = now
          comboTracker.set(comboKey, entry)

          if (isRepeatEnd) {
            emitComboDelta(comboKey, entry, 'end')
            return
          }

          if (entry.timer) clearTimeout(entry.timer)
          const flushDelayMs = pointsPerUnit >= 50 ? 800 : 2000
          entry.timer = setTimeout(() => emitComboDelta(comboKey, entry, 'timeout'), flushDelayMs)
          return
        }

        console.log(
          `[TikTok GIFT] @${donorUser} -> ${giftName} (id=${giftId}, type=${giftType}, combo=${String(giftObj?.combo ?? extInfo?.combo ?? false)}, repeatEnd=${String(event.repeatEnd ?? '')}) x${repeatCount} = ${pointsPerUnit * repeatCount} pts${receiverName ? ` [para: ${receiverName}]` : ''}`,
        )

        void dispatch({
          ...basePayload,
          repeatCount,
          points: pointsPerUnit * repeatCount,
        })
      })

      conn.on(WebcastEvent.MEMBER, (rawEvent) => {
        if (isStale()) return
        const event = rawEvent as unknown as Record<string, unknown>
        const user = event.user as Record<string, unknown> | undefined
        void dispatch({
          type: 'member',
          username: String(user?.uniqueId ?? user?.displayId ?? 'desconocido'),
          displayName: String(user?.nickname ?? user?.displayId ?? 'Espectador'),
          avatarUrl: extractUserAvatar(user),
        })
      })

      conn.on(WebcastEvent.LIKE, (rawEvent) => {
        if (isStale()) return
        const event = rawEvent as unknown as Record<string, unknown>
        const user = event.user as Record<string, unknown> | undefined
        // En protobuf v3 (tiktok-live-connector 2.x), los campos se llaman `count` y `total` (string int64).
        // En v1/v2 se llaman `likeCount` y `totalLikeCount`.
        const likeCount = Math.max(1, firstPositiveNumber(event.count, event.likeCount, 1))
        const totalLikeCount = firstPositiveNumber(event.total, event.totalLikeCount)
        const username =
          firstNonEmptyString(user?.uniqueId, user?.displayId, user?.nickname) || 'desconocido'
        const displayName = firstNonEmptyString(user?.nickname, username) || 'Espectador'
        void dispatch({
          type: 'like',
          username,
          displayName,
          avatarUrl: extractUserAvatar(user),
          likeCount,
          totalLikeCount: totalLikeCount > 0 ? totalLikeCount : undefined,
        })
      })

      conn.on(WebcastEvent.CHAT, (rawEvent) => {
        if (isStale()) return
        const event = rawEvent as unknown as Record<string, unknown>
        const user = event.user as Record<string, unknown> | undefined
        // En protobuf v3 el comentario llega en `content`; en v1/v2 en `comment`
        const comment = firstNonEmptyString(event.content, event.comment)
        if (!comment) return
        const username =
          firstNonEmptyString(user?.uniqueId, user?.displayId, user?.nickname) || 'desconocido'
        const displayName = firstNonEmptyString(user?.nickname, username) || 'Espectador'
        void dispatch({
          type: 'chat',
          username,
          displayName,
          avatarUrl: extractUserAvatar(user),
          comment,
        })
      })

      conn.on(WebcastEvent.ROOM_USER, (rawEvent) => {
        if (isStale()) return
        const event = rawEvent as unknown as Record<string, unknown>
        const count = Number(event.total ?? event.viewerCount ?? event.totalUser ?? 0)
        if (Number.isFinite(count) && count >= 0) {
          void dispatch({ type: 'roomInfo', viewerCount: count })
        }
      })

      conn.on(WebcastEvent.GIFT_BROADCAST, (rawEvent) => {
        const event = rawEvent as unknown as Record<string, unknown>
        console.log('[TikTok GIFT_BROADCAST]', JSON.stringify(event?.data ?? event).slice(0, 300))
      })

      conn.on(WebcastEvent.STREAM_END, () => {
        if (isStale()) return
        flushAllCombos('stream_end')
        void dispatch({
          type: 'status',
          status: 'disconnected',
          username,
          error: 'La transmisión en vivo de TikTok finalizó.',
        })
        store.directConnection = null
      })
    }

    const cachedRoomId = store.lastRoomIds?.[userKey]
    const knownRoomId = cleanPreferredRoomId ?? cachedRoomId
    const tryConnectAttempt = async (attempt: {
      label: string
      roomId?: string
      fetchRoomInfoOnConnect: boolean
    }): Promise<{
      connection: InstanceType<typeof TikTokLiveConnection>
      state: { roomId?: string }
    } | null> => {
      if (isStale()) return null
      const candidate = new TikTokLiveConnection(username, {
        processInitialData: false,
        fetchRoomInfoOnConnect: attempt.fetchRoomInfoOnConnect,
        enableExtendedGiftInfo: true,
      })
      attachListeners(candidate)
      store.directConnection = candidate as unknown as DirectConnectionHandle
      try {
        console.log(`[TikTok CONNECT] intento "${attempt.label}" para @${username}...`)
        const nextState = (await (attempt.roomId
          ? candidate.connect(attempt.roomId)
          : candidate.connect())) as { roomId?: string }
        return { connection: candidate, state: nextState }
      } catch (err) {
        lastError = err
        console.warn(
          `[TikTok CONNECT] falló "${attempt.label}":`,
          err instanceof Error ? `${err.name}: ${err.message}` : String(err),
        )
        store.directConnection = null
        await disconnectWithTimeout(candidate as unknown as DirectConnectionHandle, 1200)
        return null
      }
    }

    let connection: InstanceType<typeof TikTokLiveConnection> | null = null
    let state: { roomId?: string } | null = null
    let lastError: unknown = null
    let preResolved: Awaited<ReturnType<typeof resolveRoomFromApiLive>> = {}

    // Paso 1: Si ya conocemos el Room ID (enviado o en caché), ir directo al WebSocket sin golpear api-live ni SIGI_STATE
    if (knownRoomId) {
      const directHit = await tryConnectAttempt({
        label: cleanPreferredRoomId ? 'roomId-directo' : 'roomId-cache',
        roomId: knownRoomId,
        fetchRoomInfoOnConnect: false,
      })
      if (directHit) {
        connection = directHit.connection
        state = directHit.state
      }
    }

    // Paso 2: Si no había Room ID o ya no está vigente, resolver en paralelo usando HTML moderno (__UNIVERSAL_DATA_FOR_REHYDRATION__), /live y api-live
    if (!connection && !isStale()) {
      const [htmlProfile, htmlLive, apiInfo] = await Promise.all([
        resolveRoomFromProfileHtml(username, ''),
        resolveRoomFromProfileHtml(username, '/live'),
        resolveRoomFromApiLive(username),
      ])
      if (isStale()) return

      const candidateRoomIds = Array.from(
        new Set(
          [htmlLive.roomId, htmlProfile.roomId, apiInfo.roomId].filter(
            (id): id is string => Boolean(id && id !== knownRoomId),
          ),
        ),
      )

      preResolved = {
        roomId: candidateRoomIds[0] ?? apiInfo.roomId ?? htmlProfile.roomId ?? htmlLive.roomId,
        isLive: Boolean(htmlLive.isLive || htmlProfile.isLive || apiInfo.isLive),
        status: apiInfo.status,
        displayName: apiInfo.displayName ?? htmlLive.displayName ?? htmlProfile.displayName,
        avatarUrl: apiInfo.avatarUrl ?? htmlLive.avatarUrl ?? htmlProfile.avatarUrl,
      }

      console.log(
        `[TikTok CONNECT] @${username} candidatos=${candidateRoomIds.join(',') || 'none'} isLive=${String(preResolved.isLive)}`,
      )

      const fallbackAttempts: Array<{
        label: string
        roomId?: string
        fetchRoomInfoOnConnect: boolean
      }> = candidateRoomIds.map((rid, idx) => ({
        label: `roomId-resolved-${idx + 1}`,
        roomId: rid,
        fetchRoomInfoOnConnect: false,
      }))
      fallbackAttempts.push({ label: 'auto-sin-info', fetchRoomInfoOnConnect: false })

      for (const attempt of fallbackAttempts) {
        const res = await tryConnectAttempt(attempt)
        if (res) {
          connection = res.connection
          state = res.state
          break
        }
      }
    }

    if (!connection || !state) {
      throw lastError ?? new Error(`No se pudo vincular con @${username}.`)
    }
    if (isStale()) {
      await disconnectWithTimeout(connection as unknown as DirectConnectionHandle, 1200)
      return
    }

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

    const resolvedRoomId = state?.roomId
      ? String(state.roomId)
      : (preResolved.roomId ?? knownRoomId)
    if (resolvedRoomId) {
      store.lastRoomIds = { ...(store.lastRoomIds ?? {}), [userKey]: resolvedRoomId }
    }

    console.log(`[TikTok] Listener v4 activo para @${username} (roomId=${resolvedRoomId ?? ''})`)
    await dispatch({
      type: 'status',
      status: 'connected',
      username,
      roomId: resolvedRoomId,
      roomDisplayName,
      roomAvatarUrl,
      viewerCount,
    })
  } catch (err) {
    if (isStale()) return
    const rawMsg = err instanceof Error ? err.message : String(err)
    const isBlockedRoomLookup = /SIGI_STATE|403|Failed to retrieve Room ID from all sources/i.test(
      rawMsg,
    )
    const friendlyMsg = isBlockedRoomLookup
      ? `TikTok bloqueó temporalmente la búsqueda automática del LIVE de @${username} (HTTP 403). Espera unos segundos o pega el Room ID directo para conectar sin esperar.`
      : /offline|not live|isn't online/i.test(rawMsg)
        ? `@${username} no está transmitiendo en vivo o TikTok bloqueó la verificación.`
        : /rate limit|429/i.test(rawMsg)
          ? `Límite temporal de conexión alcanzado. Espera 30 segundos y vuelve a intentar.`
          : rawMsg
    console.error(`[TikTok CONNECT] Error final para @${username}:`, rawMsg)
    await dispatch({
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
  store.connectSeq = (store.connectSeq ?? 0) + 1
  store.flushPendingCombos?.('disconnect')
  store.flushPendingCombos = undefined
  const prev = store.directConnection
  store.directConnection = null
  await disconnectWithTimeout(prev)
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

  const runDirectFallback = () => {
    if (cmd.type === 'connect') {
      void connectDirectTikTok(cmd.username, cmd.roomId)
    } else if (cmd.type === 'disconnect') {
      void disconnectDirectTikTok()
    }
  }

  if (!ctrlPort) {
    runDirectFallback()
    return
  }

  const body = JSON.stringify(cmd)
  let fallbackTriggered = false
  const triggerFallback = () => {
    if (fallbackTriggered) return
    fallbackTriggered = true
    runDirectFallback()
  }

  const req = http.request(
    {
      hostname: '127.0.0.1',
      port: Number(ctrlPort),
      path: '/tiktok-cmd',
      method: 'POST',
      timeout: 2500,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        'x-internal-token': internalToken ?? '',
      },
    },
    (res) => {
      res.resume()
      if ((res.statusCode ?? 500) >= 400) {
        triggerFallback()
      }
    },
  )
  req.on('timeout', () => {
    req.destroy()
    triggerFallback()
  })
  req.on('error', () => {
    triggerFallback()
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
      roomTotalLikes: event.status === 'connected' ? 0 : store.status.roomTotalLikes,
      topLikers: event.status === 'connected' ? [] : store.status.topLikers,
      uniqueLikersCount: event.status === 'connected' ? 0 : store.status.uniqueLikersCount,
      listenerVersion: event.status === 'connected' ? 4 : store.status.listenerVersion,
    }

    if (event.status === 'connected') {
      store.likersMap?.clear()
      store.likeRemainders?.clear()
    }

    if (event.status === 'connected' && event.username) {
      if (event.roomId) {
        store.lastRoomIds = {
          ...(store.lastRoomIds ?? {}),
          [event.username.replace(/^@+/, '').toLowerCase()]: String(event.roomId),
        }
      }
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
    const delta = Math.max(1, Math.round(Number(event.likeCount ?? 1) || 1))
    const nextRoomTotal =
      typeof event.totalLikeCount === 'number' && Number.isFinite(event.totalLikeCount) && event.totalLikeCount > 0
        ? Math.max(store.status.roomTotalLikes ?? 0, Math.round(event.totalLikeCount))
        : (store.status.roomTotalLikes ?? 0)

    const cleanUser = String(event.username ?? 'desconocido').replace(/^@+/, '').trim() || 'desconocido'
    const userKey = cleanUser.toLowerCase()
    const likersMap = store.likersMap ?? new Map<string, TikTokLikerEntry>()
    store.likersMap = likersMap

    if (userKey !== 'desconocido') {
      const prev = likersMap.get(userKey)
      likersMap.set(userKey, {
        username: prev?.username || cleanUser,
        displayName:
          event.displayName && event.displayName !== 'Espectador'
            ? event.displayName
            : (prev?.displayName || cleanUser),
        avatarUrl: event.avatarUrl || prev?.avatarUrl,
        likes: (prev?.likes ?? 0) + delta,
        lastAt: new Date().toISOString(),
      })

      // Limitar el tamaño en memoria en directos muy masivos conservando a los que más dan tap-taps
      if (likersMap.size > 600) {
        const sorted = Array.from(likersMap.entries()).sort((a, b) => b[1].likes - a[1].likes)
        likersMap.clear()
        for (const [k, v] of sorted.slice(0, 400)) {
          likersMap.set(k, v)
        }
      }
    }

    store.status = {
      ...store.status,
      likesReceived: store.status.likesReceived + delta,
      roomTotalLikes: nextRoomTotal,
      uniqueLikersCount: likersMap.size,
      listenerVersion: Math.max(store.status.listenerVersion ?? 0, 3),
    }
    await applyLikeToState({ ...event, likeCount: delta })
    return
  }

  if (event.type === 'chat') {
    store.status = {
      ...store.status,
      listenerVersion: 4,
    }
    recordChatPollVote(event)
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
  const byName = catalog.find((g) => normalizeGiftKey(g.name) === key) ?? null
  // Si TikTok envió un ID oficial distinto al del regalo en catálogo, evitar usar el precio de otro regalo homónimo
  if (
    byName &&
    giftId > 0 &&
    typeof byName.tiktokGiftId === 'number' &&
    byName.tiktokGiftId > 0 &&
    byName.tiktokGiftId !== giftId
  ) {
    return null
  }
  return byName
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
      const donorKey = normalizeDonorHandleKey(donorHandle)
      const donorAccountName = event.displayName?.trim() || donorHandle
      const isMetasMode = state.activeEvent === 'Metas'
      const collectionBlocked =
        Boolean(state.collectionPaused) || (isMetasMode && !isMetasCollecting(state))

      // Si la recolección está detenida o Metas aún no inicia, conservar la conexión y el registro
      // sin sumar puntos ni modificar activaciones por icono.
      const routing = collectionBlocked
        ? { participant: null, reason: null, triggeredIcon: false }
        : resolveGiftRouting(state, {
            donorHandle,
            giftName: catalogItem?.name ?? event.giftName,
            tiktokGiftId: event.giftId || catalogItem?.tiktokGiftId,
            receiverUser: event.toUsername,
            receiverName: event.toDisplayName,
          })
      const participant = routing.participant

      // En Metas no se usan ni modifican iconos activadores
      const nextDonorIconActivations =
        !isMetasMode && routing.triggeredIcon && participant && donorKey
          ? {
              ...(state.donorIconActivations ?? {}),
              [donorKey]: participant.id,
            }
          : state.donorIconActivations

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

      const routingNote = state.collectionPaused
        ? ' [recolección detenida]'
        : isMetasMode && !isMetasCollecting(state)
          ? ' [meta en espera]'
          : routing.reason === 'metas_all_gifts'
            ? ' [meta · todos los regalos]'
            : routing.triggeredIcon
              ? ' [icono activador]'
              : routing.reason === 'icon_activation'
                ? ' [por icono activador]'
                : ''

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
        detail: `Regalo ${giftLabel}${event.repeatCount > 1 ? ` x${event.repeatCount}` : ''}${event.toDisplayName ? ` (para ${event.toDisplayName})` : ''}${routingNote}`,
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

      // Avanzar niveles de Metas (Escenario) automáticamente también con regalos reales de TikTok
      const goalAdvance = advanceGoalLevelIfReached(state, nextParticipants, nextEventScores)
      const finalHistory =
        goalAdvance.levelsGained > 0
          ? appendCollectionHistory(nextHistory, {
              timeLabel: timeStr,
              room: state.room,
              mode: 'Metas',
              round: currentRound,
              kind: 'assign_gift',
              participantId: participant?.id ?? 0,
              participantName: updatedTarget?.name ?? 'Metas',
              participantUser: updatedTarget?.user ?? '—',
              donorOrActor: 'Sistema',
              detail:
                goalAdvance.newLevel === 4
                  ? `Meta Escenario completada → FEVERTIME ∞ (+${goalAdvance.extraAdded}s)`
                  : `Nivel completado → LV${goalAdvance.newLevel} (+${goalAdvance.extraAdded}s)`,
              pointsDelta: 0,
            })
          : nextHistory

      return {
        ...goalAdvance.state,
        participants: nextParticipants,
        donorIconActivations: nextDonorIconActivations,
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
            isTriggerIcon: routing.triggeredIcon || undefined,
            activationSource: routing.reason ?? undefined,
          },
          ...state.giftEvents.slice(0, 199),
        ],
        collectionHistory: finalHistory,
        mechanics: collectionBlocked
          ? state.mechanics
          : {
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
    const store = getStore()
    const remainders = store.likeRemainders ?? new Map<number, number>()
    store.likeRemainders = remainders

    await updateLiveState((state) => {
      const cfg = state.configs[state.activeEvent]
      if (!cfg.tapTapEnabled) return null
      if (state.collectionPaused) return null
      if (state.activeEvent === 'Metas' && !isMetasCollecting(state)) return null

      const likeCount = Math.max(1, Math.round(Number(event.likeCount ?? 1) || 1))
      const likesPerPoint = Math.max(1, cfg.tapTapLikesPerPoint || 100)
      const ptsValue = Math.max(1, cfg.tapTapPointsValue || 1)

      const donorHandle = `@${event.username.replace(/^@+/, '')}`
      const donorAccountName = event.displayName?.trim() || donorHandle
      const activeList = state.participants.filter((p) => p.active)
      const participant =
        state.activeEvent === 'Metas'
          ? ((state.goals?.representativeId
              ? activeList.find((p) => p.id === state.goals.representativeId)
              : undefined) ?? activeList[0] ?? null)
          : (activeList.find((p) => p.user.toLowerCase() === donorHandle.toLowerCase()) ?? null)

      if (!participant) return null

      // Acumular likes pendientes entre ráfagas para que 100 likes = 10 pts realmente sume
      const accumulated = (remainders.get(participant.id) ?? 0) + likeCount
      const batches = Math.floor(accumulated / likesPerPoint)
      remainders.set(participant.id, accumulated % likesPerPoint)
      const pointsEarned = batches * ptsValue
      if (pointsEarned <= 0) return null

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
        detail: `Tap-Tap (${batches * likesPerPoint} likes acumulados)`,
        pointsDelta: pointsEarned,
        resultingScore: updatedTarget?.score,
      })

      // Mantener siempre Activaciones (p.score) y además sumar al marcador propio de la dinámica activa
      const nextEventScores =
        state.activeEvent !== 'Activaciones'
          ? addToEventScores(state.eventScores, state.activeEvent, participant.id, pointsEarned)
          : state.eventScores

      const goalAdvance = advanceGoalLevelIfReached(state, nextParticipants, nextEventScores)
      return {
        ...goalAdvance.state,
        participants: nextParticipants,
        eventScores: nextEventScores,
        collectionHistory: nextHistory,
      }
    })
  } catch (err) {
    console.error('[TikTok connector] Error aplicando likes al estado:', err)
  }
}

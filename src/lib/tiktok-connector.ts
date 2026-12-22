/**
 * Módulo servidor-only para comunicarse con el worker TikTok que corre en el proceso
 * principal de Electron (o en un proceso hijo en modo web).
 *
 * En modo Electron: Electron escucha los eventos del worker y los reenvía al servidor
 * Next.js mediante HTTP al endpoint interno /api/wowmedia/tiktok-push.
 *
 * Este módulo expone:
 *   - getTikTokConnectorStatus()   → estado actual de la conexión
 *   - sendTikTokConnectorCommand() → envía un comando al worker (vía global inyectado por Electron)
 *   - applyTikTokEvent()           → procesa un evento recibido del worker y actualiza el estado en vivo
 */

import 'server-only'
import http from 'http'
import { getLiveState, saveLiveState } from '@/lib/wowmedia-store'
import type { WowmediaLiveState, GiftCatalogItem } from '@/types/wowmedia'

export type TikTokConnectorStatus = {
  status: 'disconnected' | 'connecting' | 'connected' | 'error'
  username: string
  roomId?: string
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
  | { type: 'status'; status: TikTokConnectorStatus['status']; username: string; roomId?: string; error?: string }
  | { type: 'gift'; username: string; displayName: string; giftName: string; giftId: number; repeatCount: number; points: number }
  | { type: 'member'; username: string; displayName: string }
  | { type: 'like'; username: string; displayName: string; likeCount: number }

// Estado en memoria del módulo (singleton en el proceso Next.js)
let _status: TikTokConnectorStatus = {
  status: 'disconnected',
  username: '',
  giftsReceived: 0,
  membersJoined: 0,
  likesReceived: 0,
}

export function getTikTokConnectorStatus(): TikTokConnectorStatus {
  return { ..._status }
}

/**
 * Envía un comando al worker TikTok mediante el endpoint de control interno de Electron.
 * La variable de entorno WOWMEDIA_ELECTRON_CTRL_PORT indica el puerto del servidor de control
 * que corre en el proceso principal de Electron. Si no está definida (modo web puro),
 * la operación no tiene efecto.
 */
export function sendTikTokConnectorCommand(cmd: TikTokWorkerCommand): void {
  let ctrlPort = process.env.WOWMEDIA_ELECTRON_CTRL_PORT
  const internalToken = process.env.WOWMEDIA_INTERNAL_TOKEN

  // En modo dev el puerto se escribe en userData después de que Electron arranca
  if (!ctrlPort) {
    try {
      // Node.js nativo — disponible en el runtime de Next.js standalone
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fs = require('fs') as typeof import('fs')
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const path = require('path') as typeof import('path')
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const os = require('os') as typeof import('os')
      const appName = 'WOWMEDIA LIVE'
      const ctrlFile = path.join(os.homedir(), 'AppData', 'Roaming', appName, 'ctrl-port.txt')
      if (fs.existsSync(ctrlFile)) {
        ctrlPort = fs.readFileSync(ctrlFile, 'utf8').trim()
      }
    } catch { /* ignorar — solo aplica en modo dev */ }
  }

  if (!ctrlPort) {
    if (cmd.type === 'disconnect') {
      _status = { ..._status, status: 'disconnected', username: '', roomId: undefined, error: undefined }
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
  req.on('error', (err) => {
    console.warn('[TikTok connector] Error enviando comando al servidor de control:', err.message)
  })
  req.write(body)
  req.end()
}

/**
 * Procesa un evento recibido del worker TikTok y actualiza el estado en vivo.
 * Llamado desde el endpoint /api/wowmedia/tiktok-push (HTTP interno de Electron).
 */
export async function applyTikTokEvent(event: TikTokWorkerEvent): Promise<void> {
  if (event.type === 'status') {
    _status = {
      ..._status,
      status: event.status,
      username: event.username,
      roomId: event.roomId,
      error: event.error,
      connectedAt: event.status === 'connected' ? new Date().toISOString() : _status.connectedAt,
      giftsReceived: event.status === 'connected' ? 0 : _status.giftsReceived,
      membersJoined: event.status === 'connected' ? 0 : _status.membersJoined,
      likesReceived: event.status === 'connected' ? 0 : _status.likesReceived,
    }
    // Cuando se conecta, reflejar la sala en el estado en vivo
    if (event.status === 'connected' && event.username) {
      try {
        const current = await getLiveState()
        await saveLiveState({
          ...current,
          room: `@${event.username}`,
          connected: true,
        })
      } catch { /* no bloquear */ }
    }
    if (event.status === 'disconnected' || event.status === 'error') {
      try {
        const current = await getLiveState()
        await saveLiveState({ ...current, connected: false })
      } catch { /* no bloquear */ }
    }
    return
  }

  if (event.type === 'gift') {
    _status = { ..._status, giftsReceived: _status.giftsReceived + 1 }
    await applyGiftToState(event)
    return
  }

  if (event.type === 'member') {
    _status = { ..._status, membersJoined: _status.membersJoined + 1 }
    return
  }

  if (event.type === 'like') {
    _status = { ..._status, likesReceived: _status.likesReceived + (event.likeCount ?? 1) }
    await applyLikeToState(event)
  }
}

// ---------------------------------------------------------------------------
// Lógica interna de aplicación de eventos al estado en vivo
// ---------------------------------------------------------------------------

/**
 * Busca el regalo en el catálogo por nombre (sin distinción de mayúsculas) o por
 * similitud aproximada. Si no existe, devuelve null para usar los points del evento.
 */
function matchGiftInCatalog(
  giftName: string,
  catalog: GiftCatalogItem[],
): GiftCatalogItem | null {
  const name = giftName.toLowerCase().trim()
  return (
    catalog.find((g) => g.name.toLowerCase() === name) ??
    catalog.find((g) => name.includes(g.name.toLowerCase()) || g.name.toLowerCase().includes(name)) ??
    null
  )
}

async function applyGiftToState(event: Extract<TikTokWorkerEvent, { type: 'gift' }>): Promise<void> {
  try {
    const state = await getLiveState()
    const catalogItem = matchGiftInCatalog(event.giftName, state.giftCatalog)
    const pointsPerUnit = catalogItem?.points ?? Math.max(1, event.points)
    const totalPoints = event.repeatCount > 1 ? pointsPerUnit * event.repeatCount : pointsPerUnit

    const donorHandle = `@${event.username}`

    // Buscar si el donador ya es un participante activo
    const participant =
      state.participants.find(
        (p) => p.active && p.user.toLowerCase() === donorHandle.toLowerCase(),
      ) ?? null

    const activeMech = state.mechanics[state.activeEvent]
    const multiplier = activeMech.multiplierActive ? activeMech.multiplierFactor : 1
    const effectivePoints = totalPoints * multiplier

    // Actualizar puntaje del participante si existe
    const nextParticipants = participant
      ? state.participants.map((p) =>
          p.id === participant.id
            ? { ...p, score: p.score + effectivePoints, gift: catalogItem?.name ?? event.giftName }
            : p,
        )
      : state.participants

    const now = new Date()
    const timeStr = [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((n) => String(n).padStart(2, '0'))
      .join(':')

    const nextEventId = Math.max(0, ...state.giftEvents.map((g) => g.id)) + 1

    const nextState: WowmediaLiveState = {
      ...state,
      participants: nextParticipants,
      totalEventsCount: state.totalEventsCount + 1,
      giftEvents: [
        {
          id: nextEventId,
          donor: donorHandle,
          gift: catalogItem?.name ?? event.giftName,
          points: effectivePoints,
          time: timeStr,
          participantId: participant?.id ?? 0,
          room: state.room,
        },
        ...state.giftEvents.slice(0, 199), // máximo 200 en memoria
      ],
      mechanics: {
        ...state.mechanics,
        [state.activeEvent]: {
          ...activeMech,
          multiplierGiftProgress: activeMech.multiplierGiftProgress + 1,
        },
      },
    }

    await saveLiveState(nextState)
  } catch (err) {
    console.error('[TikTok connector] Error aplicando regalo al estado:', err)
  }
}

async function applyLikeToState(event: Extract<TikTokWorkerEvent, { type: 'like' }>): Promise<void> {
  try {
    const state = await getLiveState()
    const cfg = state.configs[state.activeEvent]
    if (!cfg.tapTapEnabled) return

    const likeCount = event.likeCount ?? 1
    const pointsEarned = Math.floor(likeCount / cfg.tapTapLikesPerPoint) * cfg.tapTapPointsValue
    if (pointsEarned <= 0) return

    const donorHandle = `@${event.username}`
    const participant =
      state.participants.find(
        (p) => p.active && p.user.toLowerCase() === donorHandle.toLowerCase(),
      ) ?? null

    if (!participant) return

    const nextParticipants = state.participants.map((p) =>
      p.id === participant.id ? { ...p, score: p.score + pointsEarned } : p,
    )

    await saveLiveState({ ...state, participants: nextParticipants })
  } catch (err) {
    console.error('[TikTok connector] Error aplicando likes al estado:', err)
  }
}

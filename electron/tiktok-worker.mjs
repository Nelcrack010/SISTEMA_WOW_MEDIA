/**
 * Proceso hijo que mantiene la conexión real con TikTok Live Connector.
 * Se comunica con el proceso principal de Electron mediante process.send / process.on('message').
 */

import { TikTokLiveConnection, WebcastEvent, ControlEvent } from 'tiktok-live-connector'

let connection = null
let currentUsername = null

function send(msg) {
  if (process.send) process.send(msg)
}

function extractAvatarUrl(user) {
  if (!user) return undefined
  const candidates = [
    user.profilePictureUrl,
    user.profilePicture?.urls,
    user.avatarThumb?.urlList,
    user.avatar_thumb?.url_list,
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

async function connect(username) {
  if (connection) {
    try { await connection.disconnect() } catch { /* ignorar */ }
    connection = null
  }

  currentUsername = username.replace(/^@+/, '').trim()
  send({ type: 'status', status: 'connecting', username: currentUsername })

  connection = new TikTokLiveConnection(currentUsername, {
    processInitialData: false,
    enableExtendedGiftInfo: true,
  })

  connection.on(ControlEvent.ERROR, ({ info, exception }) => {
    send({
      type: 'status',
      status: 'error',
      username: currentUsername,
      error: info ?? String(exception ?? 'Error desconocido'),
    })
  })

  // Regalos reales — con nombre y valor de diamantes extendidos
  connection.on(WebcastEvent.GIFT, (event) => {
    const user = event.user
    const donor = user?.uniqueId ?? user?.displayId ?? 'desconocido'
    const displayName = user?.nickname ?? donor
    const isFinal = event.repeatEnd === true || event.giftType !== 1
    if (!isFinal) return

    const repeatCount = event.repeatCount ?? 1
    const giftName = event.extendedGiftInfo?.name ?? `Gift#${event.giftId}`
    const pointsPerUnit = event.extendedGiftInfo?.diamondCount ?? event.diamondCount ?? 0

    send({
      type: 'gift',
      username: donor,
      displayName,
      avatarUrl: extractAvatarUrl(user),
      giftName,
      giftId: event.giftId,
      repeatCount,
      points: pointsPerUnit * repeatCount,
    })
  })

  // Nuevos espectadores que entran a la sala
  connection.on(WebcastEvent.MEMBER, (event) => {
    const user = event.user
    send({
      type: 'member',
      username: user?.uniqueId ?? user?.displayId ?? 'desconocido',
      displayName: user?.nickname ?? user?.displayId ?? 'Espectador',
      avatarUrl: extractAvatarUrl(user),
    })
  })

  // Likes (Tap-Tap)
  connection.on(WebcastEvent.LIKE, (event) => {
    const user = event.user
    send({
      type: 'like',
      username: user?.uniqueId ?? user?.displayId ?? 'desconocido',
      displayName: user?.nickname ?? user?.displayId ?? 'Espectador',
      avatarUrl: extractAvatarUrl(user),
      likeCount: event.likeCount ?? 1,
    })
  })

  // Espectadores en vivo
  connection.on(WebcastEvent.ROOM_USER, (event) => {
    const viewerCount = Number(event.viewerCount ?? 0)
    if (Number.isFinite(viewerCount) && viewerCount >= 0) {
      send({ type: 'roomInfo', viewerCount })
    }
  })

  // Fin de transmisión
  connection.on(WebcastEvent.STREAM_END, () => {
    send({
      type: 'status',
      status: 'disconnected',
      username: currentUsername,
      error: 'La transmisión en vivo de TikTok finalizó.',
    })
    connection = null
  })

  try {
    const state = await connection.connect()
    let roomDisplayName
    let roomAvatarUrl
    let viewerCount

    try {
      const info = await connection.fetchRoomInfo()
      const dataNode = info?.data ?? info
      const owner = dataNode?.owner
      if (typeof owner?.nickname === 'string') roomDisplayName = owner.nickname
      roomAvatarUrl = extractAvatarUrl(owner)
      if (typeof dataNode?.user_count === 'number') viewerCount = dataNode.user_count
    } catch {
      // Datos adicionales opcionales
    }

    send({
      type: 'status',
      status: 'connected',
      username: currentUsername,
      roomId: state.roomId,
      roomDisplayName,
      roomAvatarUrl,
      viewerCount,
    })
  } catch (err) {
    const rawMsg = err?.message ?? String(err)
    const friendlyMsg = /offline|not live|room_id|isn't online/i.test(rawMsg)
      ? `@${currentUsername} no está transmitiendo en vivo en este momento.`
      : rawMsg
    send({
      type: 'status',
      status: 'error',
      username: currentUsername,
      error: friendlyMsg,
    })
    connection = null
  }
}

async function disconnect() {
  if (connection) {
    try { await connection.disconnect() } catch { /* ignorar */ }
    connection = null
  }
  send({ type: 'status', status: 'disconnected', username: currentUsername ?? '' })
}

process.on('message', async (msg) => {
  if (!msg?.type) return
  if (msg.type === 'connect') await connect(msg.username)
  if (msg.type === 'disconnect') await disconnect()
})

process.on('SIGTERM', async () => {
  await disconnect()
  process.exit(0)
})

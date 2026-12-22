/**
 * Proceso hijo que mantiene la conexión con TikTok Live Connector.
 * Se comunica con el proceso principal de Electron mediante process.send / process.on('message').
 *
 * Mensajes que recibe (desde main.cjs):
 *   { type: 'connect',    username: string, serverUrl: string }
 *   { type: 'disconnect' }
 *
 * Mensajes que envía (al main.cjs):
 *   { type: 'status',  status: 'connecting'|'connected'|'disconnected'|'error', username, roomId?, error? }
 *   { type: 'gift',    username, displayName, giftName, giftId, repeatCount, points }
 *   { type: 'member',  username, displayName }
 *   { type: 'like',    username, displayName, likeCount }
 */

import { TikTokLiveConnection, WebcastEvent, ControlEvent } from 'tiktok-live-connector'

let connection = null
let currentUsername = null
let serverUrl = null

function send(msg) {
  if (process.send) process.send(msg)
}

async function connect(username, url) {
  if (connection) {
    try { await connection.disconnect() } catch { /* ignorar */ }
    connection = null
  }

  currentUsername = username.replace(/^@/, '').trim()
  serverUrl = url

  send({ type: 'status', status: 'connecting', username: currentUsername })

  connection = new TikTokLiveConnection(currentUsername, {
    processInitialData: false,
    enableExtendedGiftInfo: false,
  })

  connection.on(ControlEvent.ERROR, ({ info, exception }) => {
    send({
      type: 'status',
      status: 'error',
      username: currentUsername,
      error: info ?? String(exception ?? 'Error desconocido'),
    })
  })

  // Regalos — evento principal para sumar puntos
  connection.on(WebcastEvent.GIFT, (event) => {
    const user = event.user
    const username = user?.uniqueId ?? user?.displayId ?? 'desconocido'
    const displayName = user?.nickname ?? username

    // repeat_end evita contar cada tick de un regalo en racha; solo el final cuenta
    const isFinal = event.repeatEnd === true || event.giftType !== 1
    if (!isFinal) return

    const repeatCount = event.repeatCount ?? 1
    const giftName = event.extendedGiftInfo?.name ?? `Gift#${event.giftId}`
    // diamondCount es el costo en diamantes por unidad según TikTok
    const pointsPerUnit = event.extendedGiftInfo?.diamondCount ?? event.diamondCount ?? 0
    const totalPoints = pointsPerUnit * repeatCount

    send({
      type: 'gift',
      username,
      displayName,
      giftName,
      giftId: event.giftId,
      repeatCount,
      points: totalPoints,
    })
  })

  // Nuevos miembros que se unen al live
  connection.on(WebcastEvent.MEMBER, (event) => {
    const user = event.user
    send({
      type: 'member',
      username: user?.uniqueId ?? user?.displayId ?? 'desconocido',
      displayName: user?.nickname ?? user?.displayId ?? 'Espectador',
    })
  })

  // Likes (Tap-Tap)
  connection.on(WebcastEvent.LIKE, (event) => {
    const user = event.user
    send({
      type: 'like',
      username: user?.uniqueId ?? user?.displayId ?? 'desconocido',
      displayName: user?.nickname ?? user?.displayId ?? 'Espectador',
      likeCount: event.likeCount ?? 1,
    })
  })

  try {
    const state = await connection.connect()
    send({
      type: 'status',
      status: 'connected',
      username: currentUsername,
      roomId: state.roomId,
    })
  } catch (err) {
    send({
      type: 'status',
      status: 'error',
      username: currentUsername,
      error: err?.message ?? String(err),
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
  if (msg.type === 'connect') await connect(msg.username, msg.serverUrl)
  if (msg.type === 'disconnect') await disconnect()
})

process.on('SIGTERM', async () => {
  await disconnect()
  process.exit(0)
})

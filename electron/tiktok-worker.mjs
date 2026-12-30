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

function extractGiftIconUrl(event) {
  const giftObj = event.gift
  const extInfo = event.extendedGiftInfo
  const giftDetails = event.giftDetails
  const candidates = [
    extInfo?.image?.url_list,
    extInfo?.image?.urlList,
    extInfo?.icon?.url_list,
    extInfo?.icon?.urlList,
    giftObj?.image?.urlList,
    giftObj?.image?.url_list,
    giftObj?.icon?.urlList,
    giftObj?.icon?.url_list,
    giftDetails?.giftImage?.giftPictureUrl,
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

async function resolveRoomFromApiLive(username) {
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
      signal: controller.signal,
    })
    clearTimeout(timer)
    if (!res.ok) return {}
    const json = await res.json()
    const user = json?.data?.user
    const rawRoomId =
      typeof user?.roomId === 'string' && user.roomId !== '0'
        ? user.roomId
        : undefined
    const status = Number(user?.status ?? json?.data?.liveRoom?.status ?? 0)
    return {
      roomId: rawRoomId,
      isLive: Boolean(rawRoomId && status === 2),
      displayName: typeof user?.nickname === 'string' ? user.nickname : undefined,
      avatarUrl: extractAvatarUrl(user),
    }
  } catch {
    return {}
  }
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

  const seenGiftKeys = new Map()
  const markGiftSeen = (key) => {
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

  // Regalos reales — compatible con protobuf v3 (event.gift, repeatEnd numérico 0/1) y extendedGiftInfo
  connection.on(WebcastEvent.GIFT, (event) => {
    const user = event.user
    const toUser = event.toUser
    const common = event.common
    const giftObj = event.gift
    const giftDetails = event.giftDetails
    const extInfo = event.extendedGiftInfo

    const donor = user?.uniqueId ?? user?.displayId ?? 'desconocido'
    const displayName = user?.nickname ?? donor
    const toUsername =
      typeof toUser?.uniqueId === 'string' && toUser.uniqueId.trim()
        ? toUser.uniqueId.trim()
        : typeof toUser?.displayId === 'string' && toUser.displayId.trim()
          ? toUser.displayId.trim()
          : undefined
    const toDisplayName =
      String(toUser?.nickname ?? event.toMemberNickname ?? toUsername ?? '').trim() || undefined
    const receiverName = toDisplayName ?? toUsername ?? ''

    const giftType = Number(
      giftObj?.type ?? giftDetails?.giftType ?? extInfo?.type ?? event.giftType ?? 0,
    )
    const isComboGift = giftType === 1 || giftObj?.combo === true || extInfo?.combo === true
    const isRepeatEnd = event.repeatEnd === true || Number(event.repeatEnd) === 1
    if (isComboGift && !isRepeatEnd) return

    const repeatCount = Math.max(1, Number(event.repeatCount ?? 1) || 1)
    const giftId = Number(event.giftId ?? giftObj?.id ?? extInfo?.id ?? 0) || 0
    const msgId = String(common?.msgId ?? '').trim()
    const groupId = String(event.groupId ?? '').trim()

    if (msgId && markGiftSeen(`msg:${msgId}`)) return
    if (isComboGift && groupId && groupId !== '0') {
      if (markGiftSeen(`grp:${donor}:${giftId}:${groupId}`)) return
    }

    const giftName =
      extInfo?.name ?? giftObj?.name ?? giftDetails?.giftName ?? event.giftName ?? `Gift#${giftId}`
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
      `[TikTok GIFT] @${donor} -> ${giftName} (id=${giftId}) x${repeatCount} = ${pointsPerUnit * repeatCount} pts${receiverName ? ` [para: ${receiverName}]` : ''}`,
    )

    send({
      type: 'gift',
      username: donor,
      displayName,
      avatarUrl: extractAvatarUrl(user),
      giftName,
      giftId,
      giftIconUrl: extractGiftIconUrl(event),
      repeatCount,
      points: pointsPerUnit * repeatCount,
      toUsername,
      toDisplayName,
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
    const viewerCount = Number(event.total ?? event.viewerCount ?? event.totalUser ?? 0)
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
    // Resolver roomId directo desde api-live/user/room/ para evitar fallos cuando el HTML devuelve SIGI_STATE vacío
    const preResolved = await resolveRoomFromApiLive(currentUsername)
    if (preResolved.roomId && preResolved.isLive === false) {
      throw new Error(`@${currentUsername} no está transmitiendo en vivo en este momento.`)
    }

    const state = preResolved.roomId
      ? await connection.connect(preResolved.roomId)
      : await connection.connect()
    let roomDisplayName = preResolved.displayName
    let roomAvatarUrl = preResolved.avatarUrl
    let viewerCount

    try {
      const info = await connection.fetchRoomInfo()
      const dataNode = info?.data ?? info
      const owner = dataNode?.owner
      if (typeof owner?.nickname === 'string') roomDisplayName = owner.nickname
      roomAvatarUrl = extractAvatarUrl(owner) ?? roomAvatarUrl
      if (typeof dataNode?.user_count === 'number') viewerCount = dataNode.user_count
    } catch {
      // Datos adicionales opcionales
    }

    send({
      type: 'status',
      status: 'connected',
      username: currentUsername,
      roomId: state?.roomId ?? preResolved.roomId,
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

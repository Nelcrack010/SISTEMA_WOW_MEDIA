/**
 * Proceso hijo que mantiene la conexión real con TikTok Live Connector.
 * Se comunica con el proceso principal de Electron mediante process.send / process.on('message').
 */

import {
  TikTokLiveConnection,
  WebcastEvent,
  ControlEvent,
  RoomIdRouteConfig,
} from 'tiktok-live-connector'

// Evitar que la librería golpee el endpoint de pago Business de Euler Stream (HTTP 401)
if (RoomIdRouteConfig) {
  RoomIdRouteConfig.skipFetchRoomIdFromEulerRoute = true
}

let connection = null
let currentUsername = null
let flushPendingCombos = null
const lastRoomIds = new Map()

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

async function resolveRoomFromProfileHtml(username, pagePath = '') {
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
      signal: controller.signal,
    })
    if (!res.ok) return {}
    const html = await res.text()

    const universalMatch = html.match(
      /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/,
    )
    if (universalMatch?.[1]) {
      try {
        const data = JSON.parse(universalMatch[1])
        const user = data?.__DEFAULT_SCOPE__?.['webapp.user-detail']?.userInfo?.user
        const rawRoomId =
          typeof user?.roomId === 'string' && user.roomId !== '0' ? user.roomId : undefined
        if (rawRoomId) {
          return {
            roomId: rawRoomId,
            isLive: true,
            displayName: typeof user?.nickname === 'string' ? user.nickname : undefined,
            avatarUrl: extractAvatarUrl(user),
          }
        }
      } catch {
        /* continuar */
      }
    }

    const sigiMatch = html.match(/<script id="SIGI_STATE"[^>]*>([\s\S]*?)<\/script>/)
    if (sigiMatch?.[1]) {
      try {
        const sigi = JSON.parse(sigiMatch[1])
        const liveUser = sigi?.LiveRoom?.liveRoomUserInfo?.user
        const liveRoom = sigi?.LiveRoom?.liveRoomUserInfo?.liveRoom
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
            avatarUrl: extractAvatarUrl(liveUser),
          }
        }
        const usersMap = sigi?.UserModule?.users ?? {}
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
            avatarUrl: extractAvatarUrl(user),
          }
        }
      } catch {
        /* continuar */
      }
    }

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

async function resolveRoomFromApiLive(username) {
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
      signal: controller.signal,
    })
    if (!res.ok) return {}
    const json = await res.json()
    const user = json?.data?.user
    const liveRoom = json?.data?.liveRoom
    const rawRoomId =
      typeof user?.roomId === 'string' && user.roomId !== '0'
        ? user.roomId
        : typeof liveRoom?.roomId === 'string' && liveRoom.roomId !== '0'
          ? liveRoom.roomId
          : typeof liveRoom?.id_str === 'string' && liveRoom.id_str !== '0'
            ? liveRoom.id_str
            : undefined
    const status = Number(user?.status ?? liveRoom?.status ?? 0)
    return {
      roomId: rawRoomId,
      isLive: Boolean(rawRoomId && status === 2),
      status,
      displayName: typeof user?.nickname === 'string' ? user.nickname : undefined,
      avatarUrl: extractAvatarUrl(user),
    }
  } catch {
    return {}
  } finally {
    clearTimeout(timer)
  }
}

async function disconnectWithTimeout(handle, timeoutMs = 2000) {
  if (!handle) return
  try {
    await Promise.race([
      Promise.resolve(handle.disconnect()),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ])
  } catch {
    /* ignorar */
  }
}

let connectSeq = 0

async function connect(username, preferredRoomId) {
  const mySeq = ++connectSeq
  const isStale = () => connectSeq !== mySeq

  const prevConn = connection
  connection = null
  if (typeof flushPendingCombos === 'function') {
    flushPendingCombos('reconnect')
    flushPendingCombos = null
  }
  await disconnectWithTimeout(prevConn)
  if (isStale()) return

  currentUsername = username.replace(/^@+/, '').trim()
  const userKey = currentUsername.toLowerCase()
  const cleanPreferredRoomId =
    typeof preferredRoomId === 'string' && /^\d{10,24}$/.test(preferredRoomId.trim())
      ? preferredRoomId.trim()
      : undefined
  send({ type: 'status', status: 'connecting', username: currentUsername })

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

  const firstPositiveNumber = (...values) => {
    for (const value of values) {
      const n = Number(value)
      if (Number.isFinite(n) && n > 0) return n
    }
    return 0
  }

  const firstNonEmptyString = (...values) => {
    for (const value of values) {
      if (typeof value === 'string' && value.trim()) return value.trim()
    }
    return ''
  }

  const comboTracker = new Map()
  const emitComboDelta = (key, entry, reason) => {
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
    send({
      ...entry.payload,
      repeatCount: delta,
      points: totalPts,
    })
  }
  const flushAllCombos = (reason) => {
    for (const [key, entry] of comboTracker.entries()) {
      emitComboDelta(key, entry, reason)
      comboTracker.delete(key)
    }
  }
  flushPendingCombos = flushAllCombos

  const attachListeners = (conn) => {
    conn.on(ControlEvent.ERROR, ({ info, exception }) => {
      if (isStale()) return
      const errText = info ?? String(exception ?? 'Error desconocido')
      if (/decoding|decoded data/i.test(errText)) {
        console.warn('[TikTok WARN] Mensaje omitido por decodificación:', errText)
        return
      }
      console.error('[TikTok ERROR]', errText)
      send({
        type: 'status',
        status: 'error',
        username: currentUsername,
        error: errText,
      })
    })

    conn.on(WebcastEvent.GIFT, (event) => {
      if (isStale()) return
      const user = event.user
      const toUser = event.toUser
      const common = event.common
      const giftObj = event.gift
      const giftDetails = event.giftDetails
      const extInfo = event.extendedGiftInfo

      const donor = firstNonEmptyString(user?.uniqueId, user?.displayId) || 'desconocido'
      const displayName = firstNonEmptyString(user?.nickname, donor) || donor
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

      const basePayload = {
        type: 'gift',
        username: donor,
        displayName,
        avatarUrl: extractAvatarUrl(user),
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
        const comboKey = `${donor}:${giftId}:${groupId}`
        const entry = comboTracker.get(comboKey) ?? {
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
        `[TikTok GIFT] @${donor} -> ${giftName} (id=${giftId}, type=${giftType}, combo=${String(giftObj?.combo ?? extInfo?.combo ?? false)}, repeatEnd=${String(event.repeatEnd ?? '')}) x${repeatCount} = ${pointsPerUnit * repeatCount} pts${receiverName ? ` [para: ${receiverName}]` : ''}`,
      )

      send({
        ...basePayload,
        repeatCount,
        points: pointsPerUnit * repeatCount,
      })
    })

    conn.on(WebcastEvent.MEMBER, (event) => {
      if (isStale()) return
      const user = event.user
      send({
        type: 'member',
        username: user?.uniqueId ?? user?.displayId ?? 'desconocido',
        displayName: user?.nickname ?? user?.displayId ?? 'Espectador',
        avatarUrl: extractAvatarUrl(user),
      })
    })

    conn.on(WebcastEvent.LIKE, (event) => {
      if (isStale()) return
      const user = event.user
      const likeCount = Math.max(1, firstPositiveNumber(event.count, event.likeCount, 1))
      const totalLikeCount = firstPositiveNumber(event.total, event.totalLikeCount)
      const username = firstNonEmptyString(user?.uniqueId, user?.displayId, user?.nickname) || 'desconocido'
      const displayName = firstNonEmptyString(user?.nickname, username) || 'Espectador'
      send({
        type: 'like',
        username,
        displayName,
        avatarUrl: extractAvatarUrl(user),
        likeCount,
        totalLikeCount: totalLikeCount > 0 ? totalLikeCount : undefined,
      })
    })

    conn.on(WebcastEvent.CHAT, (event) => {
      if (isStale()) return
      const user = event.user
      const comment = firstNonEmptyString(event.content, event.comment)
      if (!comment) return
      const username = firstNonEmptyString(user?.uniqueId, user?.displayId, user?.nickname) || 'desconocido'
      const displayName = firstNonEmptyString(user?.nickname, username) || 'Espectador'
      send({
        type: 'chat',
        username,
        displayName,
        avatarUrl: extractAvatarUrl(user),
        comment,
      })
    })

    conn.on(WebcastEvent.ROOM_USER, (event) => {
      if (isStale()) return
      const viewerCount = Number(event.total ?? event.viewerCount ?? event.totalUser ?? 0)
      if (Number.isFinite(viewerCount) && viewerCount >= 0) {
        send({ type: 'roomInfo', viewerCount })
      }
    })

    conn.on(WebcastEvent.GIFT_BROADCAST, (rawEvent) => {
      console.log('[TikTok GIFT_BROADCAST]', JSON.stringify(rawEvent?.data ?? rawEvent).slice(0, 300))
    })

    conn.on(WebcastEvent.STREAM_END, () => {
      if (isStale()) return
      flushAllCombos('stream_end')
      send({
        type: 'status',
        status: 'disconnected',
        username: currentUsername,
        error: 'La transmisión en vivo de TikTok finalizó.',
      })
      connection = null
    })
  }

  try {
    const cachedRoomId = lastRoomIds.get(userKey)
    const knownRoomId = cleanPreferredRoomId ?? cachedRoomId
    let activeConn = null
    let state = null
    let lastError = null
    let preResolved = {}

    const tryAttempt = async (attempt) => {
      if (isStale()) return null
      const candidate = new TikTokLiveConnection(currentUsername, {
        processInitialData: false,
        fetchRoomInfoOnConnect: attempt.fetchRoomInfoOnConnect,
        enableExtendedGiftInfo: true,
      })
      attachListeners(candidate)
      connection = candidate
      try {
        console.log(`[TikTok CONNECT] intento "${attempt.label}" para @${currentUsername}...`)
        const nextState = attempt.roomId
          ? await candidate.connect(attempt.roomId)
          : await candidate.connect()
        return { activeConn: candidate, state: nextState }
      } catch (err) {
        lastError = err
        console.warn(`[TikTok CONNECT] falló "${attempt.label}":`, err?.message ?? String(err))
        connection = null
        await disconnectWithTimeout(candidate, 1200)
        return null
      }
    }

    if (knownRoomId) {
      const hit = await tryAttempt({
        label: cleanPreferredRoomId ? 'roomId-directo' : 'roomId-cache',
        roomId: knownRoomId,
        fetchRoomInfoOnConnect: false,
      })
      if (hit) {
        activeConn = hit.activeConn
        state = hit.state
      }
    }

    if (!activeConn && !isStale()) {
      const [htmlProfile, htmlLive, apiInfo] = await Promise.all([
        resolveRoomFromProfileHtml(currentUsername, ''),
        resolveRoomFromProfileHtml(currentUsername, '/live'),
        resolveRoomFromApiLive(currentUsername),
      ])
      if (isStale()) return

      const candidateRoomIds = Array.from(
        new Set([htmlLive.roomId, htmlProfile.roomId, apiInfo.roomId].filter((id) => id && id !== knownRoomId)),
      )
      preResolved = {
        roomId: candidateRoomIds[0] ?? apiInfo.roomId ?? htmlProfile.roomId ?? htmlLive.roomId,
        displayName: apiInfo.displayName ?? htmlLive.displayName ?? htmlProfile.displayName,
        avatarUrl: apiInfo.avatarUrl ?? htmlLive.avatarUrl ?? htmlProfile.avatarUrl,
      }

      const fallbackAttempts = candidateRoomIds.map((rid, idx) => ({
        label: `roomId-resolved-${idx + 1}`,
        roomId: rid,
        fetchRoomInfoOnConnect: false,
      }))
      fallbackAttempts.push({ label: 'auto-sin-info', fetchRoomInfoOnConnect: false })

      for (const attempt of fallbackAttempts) {
        const hit = await tryAttempt(attempt)
        if (hit) {
          activeConn = hit.activeConn
          state = hit.state
          break
        }
      }
    }

    if (!activeConn || !state) {
      throw lastError ?? new Error(`No se pudo vincular con @${currentUsername}.`)
    }
    if (isStale()) {
      await disconnectWithTimeout(activeConn, 1200)
      return
    }

    let roomDisplayName = preResolved.displayName
    let roomAvatarUrl = preResolved.avatarUrl
    let viewerCount

    try {
      const info = await activeConn.fetchRoomInfo()
      const dataNode = info?.data ?? info
      const owner = dataNode?.owner
      if (typeof owner?.nickname === 'string') roomDisplayName = owner.nickname
      roomAvatarUrl = extractAvatarUrl(owner) ?? roomAvatarUrl
      if (typeof dataNode?.user_count === 'number') viewerCount = dataNode.user_count
    } catch {
      // Datos adicionales opcionales
    }

    const resolvedRoomId = state?.roomId ? String(state.roomId) : (preResolved.roomId ?? knownRoomId)
    if (resolvedRoomId) lastRoomIds.set(userKey, resolvedRoomId)

    console.log(`[TikTok] Worker listener v4 activo para @${currentUsername} (roomId=${resolvedRoomId ?? ''})`)
    send({
      type: 'status',
      status: 'connected',
      username: currentUsername,
      roomId: resolvedRoomId,
      roomDisplayName,
      roomAvatarUrl,
      viewerCount,
    })
  } catch (err) {
    if (isStale()) return
    const rawMsg = err?.message ?? String(err)
    const isBlockedRoomLookup = /SIGI_STATE|403|Failed to retrieve Room ID from all sources/i.test(rawMsg)
    const friendlyMsg = isBlockedRoomLookup
      ? `TikTok bloqueó temporalmente la búsqueda automática del LIVE de @${currentUsername} (HTTP 403). Espera unos segundos o ingresa el Room ID directo.`
      : /offline|not live|isn't online/i.test(rawMsg)
        ? `@${currentUsername} no está transmitiendo en vivo o TikTok bloqueó la verificación.`
        : /rate limit|429/i.test(rawMsg)
          ? 'Límite temporal de conexión alcanzado. Espera 30 segundos y vuelve a intentar.'
          : rawMsg
    console.error(`[TikTok CONNECT] Error final para @${currentUsername}:`, rawMsg)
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
  connectSeq += 1
  if (typeof flushPendingCombos === 'function') {
    flushPendingCombos('disconnect')
    flushPendingCombos = null
  }
  const prev = connection
  connection = null
  await disconnectWithTimeout(prev)
  send({ type: 'status', status: 'disconnected', username: currentUsername ?? '' })
}

process.on('message', async (msg) => {
  if (!msg?.type) return
  if (msg.type === 'connect') await connect(msg.username, msg.roomId)
  if (msg.type === 'disconnect') await disconnect()
})

process.on('SIGTERM', async () => {
  await disconnect()
  process.exit(0)
})

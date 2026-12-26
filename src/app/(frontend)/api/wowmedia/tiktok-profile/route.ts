import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export type TikTokProfileResult = {
  found: boolean
  username: string
  displayName: string
  avatarUrl?: string
  verified?: boolean
  followers?: number
  signature?: string
  isLive: boolean
  roomId?: string
  viewerCount?: number
  title?: string
  profileUrl: string
  source: 'live' | 'page' | 'oembed' | 'none'
  error?: string
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '').slice(0, 64)
}

function pickFirstUrl(value: unknown): string | undefined {
  if (!value) return undefined
  if (typeof value === 'string' && value.startsWith('http')) return value
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === 'string' && item.startsWith('http')) return item
    }
  }
  if (typeof value === 'object' && value !== null) {
    const obj = value as Record<string, unknown>
    return pickFirstUrl(obj.urlList ?? obj.url_list ?? obj.urls)
  }
  return undefined
}

/**
 * Recorre todos los candidatos posibles de avatar y devuelve la primera URL HTTP válida,
 * evitando detenerse en objetos o arreglos vacíos.
 */
function pickFirstUrlFromList(...values: unknown[]): string | undefined {
  for (const value of values) {
    const hit = pickFirstUrl(value)
    if (hit) return hit
  }
  return undefined
}

/**
 * Decodifica entidades HTML básicas en atributos como og:image.
 */
function decodeHtmlAttr(raw: string): string {
  return raw
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x2F;', '/')
    .replaceAll('&#47;', '/')
    .trim()
}

/**
 * Extrae datos del usuario desde el JSON de __UNIVERSAL_DATA_FOR_REHYDRATION__, SIGI_STATE o meta og:image.
 */
function extractPageUserFromHtml(html: string, fallbackUsername: string): Partial<TikTokProfileResult> | null {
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
      const stats = userInfo?.stats as Record<string, unknown> | undefined
      if (user?.uniqueId || user?.nickname) {
        return {
          found: true,
          username: String(user.uniqueId || fallbackUsername),
          displayName: String(user.nickname || user.uniqueId || fallbackUsername),
          avatarUrl: pickFirstUrlFromList(
            user.avatarLarger,
            user.avatarMedium,
            user.avatarThumb,
            user.avatar_larger,
            user.avatar_medium,
            user.avatar_thumb,
          ),
          verified: Boolean(user.verified),
          followers: typeof stats?.followerCount === 'number' ? stats.followerCount : undefined,
          signature: typeof user.signature === 'string' ? user.signature : undefined,
          roomId: typeof user.roomId === 'string' && user.roomId !== '0' ? user.roomId : undefined,
          isLive: typeof user.roomId === 'string' && user.roomId !== '' && user.roomId !== '0',
          source: 'page',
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
      const userModule = sigi.UserModule as { users?: Record<string, Record<string, unknown>>; stats?: Record<string, Record<string, unknown>> } | undefined
      const usersMap = userModule?.users ?? {}
      const matchedKey =
        Object.keys(usersMap).find((k) => k.toLowerCase() === fallbackUsername.toLowerCase()) ??
        Object.keys(usersMap)[0]
      const user = matchedKey ? usersMap[matchedKey] : undefined
      const stats = matchedKey ? userModule?.stats?.[matchedKey] : undefined
      if (user?.uniqueId || user?.nickname) {
        return {
          found: true,
          username: String(user.uniqueId || fallbackUsername),
          displayName: String(user.nickname || user.uniqueId || fallbackUsername),
          avatarUrl: pickFirstUrlFromList(
            user.avatarLarger,
            user.avatarMedium,
            user.avatarThumb,
          ),
          verified: Boolean(user.verified),
          followers: typeof stats?.followerCount === 'number' ? stats.followerCount : undefined,
          signature: typeof user.signature === 'string' ? user.signature : undefined,
          roomId: typeof user.roomId === 'string' && user.roomId !== '0' ? user.roomId : undefined,
          isLive: typeof user.roomId === 'string' && user.roomId !== '' && user.roomId !== '0',
          source: 'page',
        }
      }
    } catch {
      // Continuar con og:image
    }
  }

  const ogImageMatch =
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ??
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ??
    html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)
  if (ogImageMatch?.[1]) {
    const candidate = decodeHtmlAttr(ogImageMatch[1])
    if (candidate.startsWith('http') && !candidate.includes('tiktok_logo')) {
      return {
        found: true,
        username: fallbackUsername,
        displayName: fallbackUsername,
        avatarUrl: candidate,
        source: 'page',
      }
    }
  }

  return null
}

/**
 * Intenta obtener los datos públicos del perfil desde el HTML de TikTok.
 */
async function fetchTikTokPageProfile(username: string): Promise<Partial<TikTokProfileResult> | null> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 7500)
    const res = await fetch(`https://www.tiktok.com/@${encodeURIComponent(username)}`, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'es-419,es;q=0.9,en;q=0.8',
      },
      cache: 'no-store',
      signal: controller.signal,
    })
    clearTimeout(timer)
    if (!res.ok) return null

    const html = await res.text()
    return extractPageUserFromHtml(html, username)
  } catch {
    return null
  }
}

/**
 * Consulta el endpoint público api-live/user/room/ de TikTok, que suele devolver
 * foto de perfil, nombre y estado incluso cuando la cuenta no está transmitiendo en vivo.
 */
async function fetchTikTokApiLiveUser(username: string): Promise<Partial<TikTokProfileResult> | null> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 6000)
    const url = `https://www.tiktok.com/api-live/user/room/?aid=1988&sourceType=54&uniqueId=${encodeURIComponent(username)}`
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        'Accept-Language': 'es-419,es;q=0.9,en;q=0.8',
        Referer: `https://www.tiktok.com/@${encodeURIComponent(username)}`,
      },
      cache: 'no-store',
      signal: controller.signal,
    })
    clearTimeout(timer)
    if (!res.ok) return null

    const json = (await res.json()) as {
      data?: {
        user?: Record<string, unknown>
        stats?: Record<string, unknown>
        liveRoom?: Record<string, unknown>
      }
    }
    const user = json.data?.user
    if (!user?.uniqueId && !user?.nickname) return null

    const roomIdStr = typeof user.roomId === 'string' && user.roomId !== '0' ? user.roomId : undefined
    const status = Number(user.status ?? json.data?.liveRoom?.status ?? 0)
    const isLive = Boolean(roomIdStr && (status === 2 || !status))

    return {
      found: true,
      username: String(user.uniqueId || username),
      displayName: String(user.nickname || user.uniqueId || username),
      avatarUrl: pickFirstUrlFromList(
        user.avatarLarger,
        user.avatarMedium,
        user.avatarThumb,
        user.avatar_larger,
        user.avatar_medium,
        user.avatar_thumb,
      ),
      verified: Boolean(user.verified),
      followers: typeof json.data?.stats?.followerCount === 'number' ? json.data.stats.followerCount : undefined,
      signature: typeof user.signature === 'string' ? user.signature : undefined,
      roomId: roomIdStr,
      isLive,
      source: 'live',
    }
  } catch {
    return null
  }
}

/**
 * Fallback oficial público de TikTok (oEmbed) cuando el HTML está limitado.
 */
async function fetchTikTokOEmbed(username: string): Promise<Partial<TikTokProfileResult> | null> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 4500)
    const targetUrl = `https://www.tiktok.com/@${encodeURIComponent(username)}`
    const res = await fetch(
      `https://www.tiktok.com/oembed?url=${encodeURIComponent(targetUrl)}`,
      {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        cache: 'no-store',
        signal: controller.signal,
      },
    )
    clearTimeout(timer)
    if (!res.ok) return null

    const data = (await res.json()) as Record<string, unknown>
    const authorName = typeof data.author_name === 'string' ? data.author_name : ''
    const authorId = typeof data.author_unique_id === 'string' ? data.author_unique_id : username
    if (!authorName && !data.author_unique_id) return null

    return {
      found: true,
      username: authorId || username,
      displayName: authorName || authorId || username,
      avatarUrl: typeof data.thumbnail_url === 'string' && data.thumbnail_url.startsWith('http')
        ? data.thumbnail_url
        : undefined,
      source: 'oembed',
    }
  } catch {
    return null
  }
}

/**
 * Consulta si la cuenta está en vivo ahora mismo mediante tiktok-live-connector.
 */
async function fetchTikTokLiveInfo(username: string): Promise<Partial<TikTokProfileResult> | null> {
  try {
    const { TikTokLiveConnection } = await import('tiktok-live-connector')
    const conn = new TikTokLiveConnection(username, {
      processInitialData: false,
      enableExtendedGiftInfo: false,
    })

    const isLivePromise = conn.fetchIsLive().catch(() => false)
    const timeoutPromise = new Promise<false>((resolve) => setTimeout(() => resolve(false), 5000))
    const isLive = await Promise.race([isLivePromise, timeoutPromise])
    if (!isLive) {
      return { isLive: false }
    }

    const roomInfo = (await Promise.race([
      conn.fetchRoomInfo().catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
    ])) as Record<string, unknown> | null

    if (!roomInfo) {
      return { isLive: true }
    }

    const dataNode = (roomInfo.data as Record<string, unknown> | undefined) ?? roomInfo
    const owner = dataNode.owner as Record<string, unknown> | undefined
    const roomIdRaw = dataNode.id_str ?? dataNode.id ?? roomInfo.roomId
    const viewerRaw = dataNode.user_count ?? dataNode.viewerCount
    const titleRaw = dataNode.title

    return {
      found: true,
      username:
        typeof owner?.display_id === 'string'
          ? owner.display_id
          : typeof owner?.uniqueId === 'string'
            ? owner.uniqueId
            : typeof owner?.unique_id === 'string'
              ? owner.unique_id
              : username,
      displayName: typeof owner?.nickname === 'string' ? owner.nickname : username,
      avatarUrl: pickFirstUrlFromList(
        owner?.avatar_large,
        owner?.avatarLarge,
        owner?.avatar_medium,
        owner?.avatarMedium,
        owner?.avatar_thumb,
        owner?.avatarThumb,
        owner?.profilePicture,
        owner?.profilePictureUrl,
      ),
      verified: Boolean(owner?.verified),
      isLive: true,
      roomId: roomIdRaw ? String(roomIdRaw) : undefined,
      viewerCount: typeof viewerRaw === 'number' ? viewerRaw : undefined,
      title: typeof titleRaw === 'string' ? titleRaw : undefined,
      source: 'live',
    }
  } catch {
    return null
  }
}

/**
 * GET /api/wowmedia/tiktok-profile?username=usuario
 * Vincula y resuelve datos reales de una cuenta pública de TikTok.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const raw = searchParams.get('username') ?? ''
  const username = normalizeHandle(raw)

  if (!username || username.length < 2) {
    return NextResponse.json(
      { error: 'Ingresa un usuario válido de TikTok.' },
      { status: 400 },
    )
  }

  const profileUrl = `https://www.tiktok.com/@${username}`

  // Ejecutar todas las fuentes en paralelo para obtener nombre y foto incluso si la cuenta está offline
  const [pageInfo, apiLiveInfo, liveInfo, oembedInfo] = await Promise.all([
    fetchTikTokPageProfile(username),
    fetchTikTokApiLiveUser(username),
    fetchTikTokLiveInfo(username),
    fetchTikTokOEmbed(username),
  ])

  const found = Boolean(
    pageInfo?.found || apiLiveInfo?.found || liveInfo?.found || oembedInfo?.found,
  )

  if (!found) {
    const empty: TikTokProfileResult = {
      found: false,
      username,
      displayName: username,
      isLive: Boolean(liveInfo?.isLive || apiLiveInfo?.isLive),
      profileUrl,
      source: 'none',
      error: 'No se pudo obtener el perfil público de TikTok en este momento. Se usará el @usuario ingresado.',
    }
    return NextResponse.json({ profile: empty })
  }

  const avatarUrl = pickFirstUrlFromList(
    liveInfo?.avatarUrl,
    apiLiveInfo?.avatarUrl,
    pageInfo?.avatarUrl,
    oembedInfo?.avatarUrl,
  )

  const result: TikTokProfileResult = {
    found: true,
    username:
      liveInfo?.username ??
      apiLiveInfo?.username ??
      pageInfo?.username ??
      oembedInfo?.username ??
      username,
    displayName:
      (liveInfo?.displayName && liveInfo.displayName !== username ? liveInfo.displayName : undefined) ??
      (apiLiveInfo?.displayName && apiLiveInfo.displayName !== username ? apiLiveInfo.displayName : undefined) ??
      (pageInfo?.displayName && pageInfo.displayName !== username ? pageInfo.displayName : undefined) ??
      oembedInfo?.displayName ??
      liveInfo?.displayName ??
      apiLiveInfo?.displayName ??
      pageInfo?.displayName ??
      username,
    avatarUrl,
    verified: Boolean(liveInfo?.verified || apiLiveInfo?.verified || pageInfo?.verified),
    followers: pageInfo?.followers ?? apiLiveInfo?.followers,
    signature: pageInfo?.signature ?? apiLiveInfo?.signature,
    isLive: Boolean(liveInfo?.isLive || apiLiveInfo?.isLive || pageInfo?.isLive),
    roomId: liveInfo?.roomId ?? apiLiveInfo?.roomId ?? pageInfo?.roomId,
    viewerCount: liveInfo?.viewerCount,
    title: liveInfo?.title,
    profileUrl,
    source: liveInfo?.found
      ? 'live'
      : apiLiveInfo?.found
        ? 'live'
        : pageInfo?.found
          ? 'page'
          : 'oembed',
  }

  return NextResponse.json({ profile: result })
}

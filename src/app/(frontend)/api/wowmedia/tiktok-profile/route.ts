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
 * Intenta obtener los datos públicos del perfil desde el HTML de TikTok.
 */
async function fetchTikTokPageProfile(username: string): Promise<Partial<TikTokProfileResult> | null> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5500)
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
    const match = html.match(
      /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/,
    )
    if (!match?.[1]) return null

    const data = JSON.parse(match[1]) as Record<string, unknown>
    const defaultScope = data.__DEFAULT_SCOPE__ as Record<string, unknown> | undefined
    const userDetail = defaultScope?.['webapp.user-detail'] as Record<string, unknown> | undefined
    const userInfo = userDetail?.userInfo as Record<string, unknown> | undefined
    const user = userInfo?.user as Record<string, unknown> | undefined
    const stats = userInfo?.stats as Record<string, unknown> | undefined

    if (!user?.uniqueId && !user?.nickname) return null

    return {
      found: true,
      username: String(user.uniqueId || username),
      displayName: String(user.nickname || user.uniqueId || username),
      avatarUrl:
        (typeof user.avatarLarger === 'string' && user.avatarLarger) ||
        (typeof user.avatarMedium === 'string' && user.avatarMedium) ||
        (typeof user.avatarThumb === 'string' && user.avatarThumb) ||
        undefined,
      verified: Boolean(user.verified),
      followers: typeof stats?.followerCount === 'number' ? stats.followerCount : undefined,
      signature: typeof user.signature === 'string' ? user.signature : undefined,
      roomId: typeof user.roomId === 'string' && user.roomId !== '0' ? user.roomId : undefined,
      isLive: typeof user.roomId === 'string' && user.roomId !== '' && user.roomId !== '0',
      source: 'page',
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
      avatarUrl: typeof data.thumbnail_url === 'string' ? data.thumbnail_url : undefined,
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
      username: typeof owner?.display_id === 'string' ? owner.display_id : username,
      displayName: typeof owner?.nickname === 'string' ? owner.nickname : username,
      avatarUrl: pickFirstUrl(owner?.avatar_large ?? owner?.avatar_medium ?? owner?.avatar_thumb),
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

  // Ejecutar consultas en paralelo para respuesta rápida
  const [pageInfo, liveInfo, oembedInfo] = await Promise.all([
    fetchTikTokPageProfile(username),
    fetchTikTokLiveInfo(username),
    fetchTikTokOEmbed(username),
  ])

  const found = Boolean(pageInfo?.found || liveInfo?.found || oembedInfo?.found)

  if (!found) {
    const empty: TikTokProfileResult = {
      found: false,
      username,
      displayName: username,
      isLive: Boolean(liveInfo?.isLive),
      profileUrl,
      source: 'none',
      error: 'No se pudo obtener el perfil público de TikTok en este momento. Se usará el @usuario ingresado.',
    }
    return NextResponse.json({ profile: empty })
  }

  const result: TikTokProfileResult = {
    found: true,
    username: liveInfo?.username ?? pageInfo?.username ?? oembedInfo?.username ?? username,
    displayName:
      liveInfo?.displayName ?? pageInfo?.displayName ?? oembedInfo?.displayName ?? username,
    avatarUrl: liveInfo?.avatarUrl ?? pageInfo?.avatarUrl ?? oembedInfo?.avatarUrl,
    verified: Boolean(liveInfo?.verified || pageInfo?.verified),
    followers: pageInfo?.followers,
    signature: pageInfo?.signature,
    isLive: Boolean(liveInfo?.isLive || pageInfo?.isLive),
    roomId: liveInfo?.roomId ?? pageInfo?.roomId,
    viewerCount: liveInfo?.viewerCount,
    title: liveInfo?.title,
    profileUrl,
    source: liveInfo?.found ? 'live' : pageInfo?.found ? 'page' : 'oembed',
  }

  return NextResponse.json({ profile: result })
}

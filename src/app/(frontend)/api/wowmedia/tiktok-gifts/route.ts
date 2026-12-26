import { NextResponse } from 'next/server'
import type { TikTokRemoteGift } from '@/types/wowmedia'

export const dynamic = 'force-dynamic'

const CACHE_TTL_MS = 30 * 60 * 1000

type GiftCache = {
  fetchedAt: number
  gifts: TikTokRemoteGift[]
  matchedByName: Record<string, TikTokRemoteGift>
}

const globalRef = globalThis as typeof globalThis & {
  __wowmediaTikTokGiftCache?: GiftCache
}

// Equivalencias de nombres del catálogo en español hacia los nombres oficiales en TikTok
const SPANISH_TO_TIKTOK: Record<string, string[]> = {
  rosa: ['rose'],
  'rosa x10': ['rose', 'rosa'],
  'rosa blanca': ['white rose'],
  gatito: ['cat', 'cute cat', 'kitten', 'kitty', 'meow'],
  'heart me': ['heart me'],
  pesas: ['weights', 'dumbbell'],
  chile: ['chili', 'chilli'],
  tenis: ['tennis'],
  fresa: ['strawberry'],
  balon: ['football', 'soccer'],
  cafe: ['coffee', 'iced tea'],
  paleta: ['lollipop', 'candy'],
  estrella: ['star', 'wishing star'],
  aplauso: ['clap', 'thumb up', 'thumbs up'],
  naranja: ['orange', 'tangerine'],
  boba: ['boba', 'milk tea'],
  corazon: ['finger heart', 'heart me', 'heart', 'hand heart'],
  tiktok: ['tiktok'],
  helado: ['ice cream cone', 'ice cream'],
  microfono: ['take the mic', 'singing mic', 'microphone', 'mic'],
  confeti: ['confetti'],
  perfume: ['perfume'],
  gafas: ['sunglasses', 'glasses'],
  corona: ['crown', 'tiktok crown', 'little crown', 'royal crown'],
  'fuego artificial': ['fireworks', 'firework'],
  diamante: ['diamond', 'diamond ring'],
  galaxia: ['galaxy'],
  cohete: ['rocket', 'interstellar'],
  leon: ['lion'],
  castillo: ['castle fantasy', 'castle'],
  dragon: ['dragon crown', 'dragon', 'fire dragon'],
  'universo tiktok': ['tiktok universe', 'universe'],
  gg: ['gg'],
  panda: ['panda'],
  fuego: ['fire', 'flame'],
  dona: ['doughnut', 'donut'],
  gorra: ['cap'],
  'pistola de dinero': ['money gun'],
  cisne: ['swan'],
  'auto deportivo': ['sports car'],
  yate: ['yacht'],
}

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

function pickIconUrl(gift: Record<string, unknown>): string | null {
  const imageObj = gift.image as { url_list?: string[] } | undefined
  const iconObj = gift.icon as { url_list?: string[] } | undefined
  const url =
    imageObj?.url_list?.find((u) => typeof u === 'string' && u.startsWith('http')) ??
    iconObj?.url_list?.find((u) => typeof u === 'string' && u.startsWith('http')) ??
    null
  return url
}

async function loadTikTokGifts(): Promise<GiftCache> {
  const cached = globalRef.__wowmediaTikTokGiftCache
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS && cached.gifts.length > 0) {
    return cached
  }

  const { TikTokLiveConnection } = await import('tiktok-live-connector')
  const conn = new TikTokLiveConnection('tiktok', {
    processInitialData: false,
    enableExtendedGiftInfo: false,
  })

  const rawGifts = (await Promise.race([
    conn.fetchAvailableGifts(),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Tiempo de espera agotado al consultar regalos de TikTok.')), 10000),
    ),
  ])) as Array<Record<string, unknown>>

  const parsed: TikTokRemoteGift[] = []
  const seenNames = new Set<string>()

  for (const item of rawGifts ?? []) {
    const id = Number(item.id ?? 0)
    const name = String(item.name ?? '').trim()
    const diamonds = Number(item.diamond_count ?? 0)
    const iconUrl = pickIconUrl(item)
    if (!id || !name || !iconUrl) continue

    parsed.push({
      id,
      name,
      diamonds: Number.isFinite(diamonds) ? diamonds : 0,
      iconUrl,
      isAnimated: Boolean((item.image as { is_animated?: boolean } | undefined)?.is_animated),
    })
    seenNames.add(normalizeText(name))
  }

  // Priorizar regalos populares: primero coincidencias exactas de todos los candidatos y luego por inclusión
  const matchedByName: Record<string, TikTokRemoteGift> = {}
  for (const [esName, candidates] of Object.entries(SPANISH_TO_TIKTOK)) {
    let found: TikTokRemoteGift | undefined
    for (const cand of candidates) {
      found = parsed.find((g) => normalizeText(g.name) === cand)
      if (found) break
    }
    if (!found) {
      for (const cand of candidates) {
        const partialMatches = parsed
          .filter((g) => normalizeText(g.name).includes(cand))
          .sort((a, b) => a.name.length - b.name.length || a.diamonds - b.diamonds)
        if (partialMatches.length > 0) {
          found = partialMatches[0]
          break
        }
      }
    }
    if (found) {
      matchedByName[esName] = found
    }
  }

  // Ordenar: primero los más usados (<= 50000 diamantes)
  parsed.sort((a, b) => a.diamonds - b.diamonds || a.name.localeCompare(b.name))

  const nextCache: GiftCache = {
    fetchedAt: Date.now(),
    gifts: parsed,
    matchedByName,
  }
  globalRef.__wowmediaTikTokGiftCache = nextCache
  return nextCache
}

/**
 * GET /api/wowmedia/tiktok-gifts
 * Extrae el catálogo oficial de regalos de TikTok con sus iconos reales (.webp/.png).
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const q = normalizeText(searchParams.get('q') ?? '')
  const limit = Math.min(200, Math.max(20, Number(searchParams.get('limit') ?? 120) || 120))

  try {
    const cache = await loadTikTokGifts()
    const filtered = q
      ? cache.gifts.filter((g) => normalizeText(g.name).includes(q))
      : cache.gifts

    // Poner primero los regalos principales emparejados al catálogo español
    const featuredIds = new Set(Object.values(cache.matchedByName).map((g) => g.id))
    const prioritized = q
      ? filtered
      : [
          ...filtered.filter((g) => featuredIds.has(g.id)),
          ...filtered.filter((g) => !featuredIds.has(g.id)),
        ]

    return NextResponse.json({
      total: cache.gifts.length,
      gifts: prioritized.slice(0, limit),
      matchedByName: cache.matchedByName,
    })
  } catch (err) {
    return NextResponse.json(
      {
        total: 0,
        gifts: [],
        matchedByName: {},
        error: err instanceof Error ? err.message : 'No se pudieron extraer los iconos de TikTok.',
      },
      { status: 200 },
    )
  }
}

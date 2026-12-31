import type { CustomRoulette, Participant, RouletteStyleId } from '@/types/wowmedia'

export type RouletteThemeDefinition = {
  id: RouletteStyleId
  label: string
  description: string
  /** Colores base de los gajos (se ciclan según cantidad de opciones) */
  colors: string[]
  /** Color de borde/aro principal */
  ringColor: string
  /** Color secundario del aro/focos */
  ringAccent: string
  /** Resplandor alrededor del aro (opcional) */
  ringGlow?: string
  /** Color del separador entre gajos */
  sliceStroke: string
  /** Fondo del círculo central */
  hubBg: string
  /** Borde del círculo central */
  hubStroke: string
  /** Detalle interior del centro */
  hubCore: string
  /** Color del puntero superior */
  pointerColor: string
  /** Color del texto en el banner de ganador y tarjeta overlay */
  accent: string
  /** Fondo del banner de ganador en OBS/panel */
  winnerBg: string
  winnerText: string
  /** Estilo de borde decorativo */
  rimDecor: 'bulbs' | 'neon' | 'diamonds' | 'dots' | 'embers' | 'wave' | 'rgb' | 'clean'
  /** Fondo de overlay OBS para la tarjeta de ruleta */
  overlayBg: string
  overlayBorder: string
}

export const ROULETTE_THEMES: Record<RouletteStyleId, RouletteThemeDefinition> = {
  classic: {
    id: 'classic',
    label: 'Clásica Feria',
    description: 'Focos dorados y colores vibrantes',
    colors: ['#6366f1', '#fe2c55', '#06b6d4', '#f59e0b', '#8b5cf6', '#10b981', '#ec4899', '#3b82f6'],
    ringColor: '#fbbf24',
    ringAccent: '#fef08a',
    ringGlow: 'rgba(251, 191, 36, 0.35)',
    sliceStroke: 'rgba(255, 255, 255, 0.88)',
    hubBg: '#0f172a',
    hubStroke: '#fde047',
    hubCore: '#f59e0b',
    pointerColor: '#ef4444',
    accent: '#fbbf24',
    winnerBg: 'linear-gradient(135deg, #f59e0b, #fbbf24)',
    winnerText: '#0f172a',
    rimDecor: 'bulbs',
    overlayBg: 'linear-gradient(155deg, rgba(15, 23, 42, 0.92), rgba(30, 27, 75, 0.9))',
    overlayBorder: 'rgba(251, 191, 36, 0.65)',
  },
  neon: {
    id: 'neon',
    label: 'Neón Cyber',
    description: 'Brillo eléctrico magenta y cian',
    colors: ['#ec4899', '#06b6d4', '#a855f7', '#22d3ee', '#f43f5e', '#84cc16', '#8b5cf6', '#0ea5e9'],
    ringColor: '#22d3ee',
    ringAccent: '#f472b6',
    ringGlow: 'rgba(34, 211, 238, 0.6)',
    sliceStroke: 'rgba(15, 23, 42, 0.9)',
    hubBg: '#09090b',
    hubStroke: '#22d3ee',
    hubCore: '#ec4899',
    pointerColor: '#f472b6',
    accent: '#22d3ee',
    winnerBg: 'linear-gradient(135deg, #ec4899, #06b6d4)',
    winnerText: '#ffffff',
    rimDecor: 'neon',
    overlayBg: 'linear-gradient(155deg, rgba(9, 9, 11, 0.94), rgba(46, 16, 101, 0.9))',
    overlayBorder: 'rgba(34, 211, 238, 0.8)',
  },
  gold: {
    id: 'gold',
    label: 'Gala Dorada',
    description: 'Lujo negro, champán y oro',
    colors: ['#1e293b', '#b45309', '#0f172a', '#d97706', '#292524', '#f59e0b', '#171717', '#ca8a04'],
    ringColor: '#fcd34d',
    ringAccent: '#92400e',
    ringGlow: 'rgba(252, 211, 77, 0.45)',
    sliceStroke: 'rgba(253, 224, 71, 0.65)',
    hubBg: '#1c1917',
    hubStroke: '#fde047',
    hubCore: '#fef08a',
    pointerColor: '#fde047',
    accent: '#fde047',
    winnerBg: 'linear-gradient(135deg, #b45309, #fde047, #f59e0b)',
    winnerText: '#1c1917',
    rimDecor: 'diamonds',
    overlayBg: 'linear-gradient(155deg, rgba(17, 17, 17, 0.95), rgba(69, 26, 3, 0.9))',
    overlayBorder: 'rgba(252, 211, 77, 0.8)',
  },
  candy: {
    id: 'candy',
    label: 'Pastel Candy',
    description: 'Tonos dulces y borde cremoso',
    colors: ['#f9a8d4', '#c4b5fd', '#99f6e4', '#fde68a', '#fdba74', '#bae6fd', '#fbcfe8', '#bbf7d0'],
    ringColor: '#ffffff',
    ringAccent: '#f472b6',
    ringGlow: 'rgba(244, 114, 182, 0.4)',
    sliceStroke: 'rgba(255, 255, 255, 0.95)',
    hubBg: '#ffffff',
    hubStroke: '#f472b6',
    hubCore: '#a78bfa',
    pointerColor: '#ec4899',
    accent: '#f472b6',
    winnerBg: 'linear-gradient(135deg, #f472b6, #a78bfa)',
    winnerText: '#ffffff',
    rimDecor: 'dots',
    overlayBg: 'linear-gradient(155deg, rgba(88, 28, 135, 0.88), rgba(190, 24, 93, 0.85))',
    overlayBorder: 'rgba(255, 255, 255, 0.78)',
  },
  fire: {
    id: 'fire',
    label: 'Fuego Intenso',
    description: 'Rojos, coral y brasas ardientes',
    colors: ['#dc2626', '#f97316', '#991b1b', '#fbbf24', '#ea580c', '#b91c1c', '#f59e0b', '#e11d48'],
    ringColor: '#fb923c',
    ringAccent: '#fef08a',
    ringGlow: 'rgba(249, 115, 22, 0.55)',
    sliceStroke: 'rgba(254, 243, 199, 0.6)',
    hubBg: '#450a0a',
    hubStroke: '#fbbf24',
    hubCore: '#f97316',
    pointerColor: '#fef08a',
    accent: '#fb923c',
    winnerBg: 'linear-gradient(135deg, #dc2626, #f97316, #fbbf24)',
    winnerText: '#ffffff',
    rimDecor: 'embers',
    overlayBg: 'linear-gradient(155deg, rgba(69, 10, 10, 0.94), rgba(154, 52, 18, 0.9))',
    overlayBorder: 'rgba(251, 146, 60, 0.8)',
  },
  ocean: {
    id: 'ocean',
    label: 'Océano Turquesa',
    description: 'Azules profundos y aguamarina',
    colors: ['#0284c7', '#0d9488', '#1d4ed8', '#06b6d4', '#0369a1', '#14b8a6', '#2563eb', '#22d3ee'],
    ringColor: '#67e8f9',
    ringAccent: '#0ea5e9',
    ringGlow: 'rgba(103, 232, 249, 0.45)',
    sliceStroke: 'rgba(224, 242, 254, 0.72)',
    hubBg: '#082f49',
    hubStroke: '#67e8f9',
    hubCore: '#38bdf8',
    pointerColor: '#67e8f9',
    accent: '#38bdf8',
    winnerBg: 'linear-gradient(135deg, #0284c7, #06b6d4)',
    winnerText: '#ffffff',
    rimDecor: 'wave',
    overlayBg: 'linear-gradient(155deg, rgba(8, 47, 73, 0.94), rgba(17, 94, 89, 0.9))',
    overlayBorder: 'rgba(103, 232, 249, 0.72)',
  },
  tiktok: {
    id: 'tiktok',
    label: 'TikTok Live',
    description: 'Negro, rosa #FE2C55 y cian #25F4EE',
    colors: ['#111827', '#fe2c55', '#25f4ee', '#1f2937', '#ff3b67', '#00d9d5', '#374151', '#f43f5e'],
    ringColor: '#25f4ee',
    ringAccent: '#fe2c55',
    ringGlow: 'rgba(254, 44, 85, 0.5)',
    sliceStroke: 'rgba(255, 255, 255, 0.8)',
    hubBg: '#000000',
    hubStroke: '#ffffff',
    hubCore: '#fe2c55',
    pointerColor: '#25f4ee',
    accent: '#fe2c55',
    winnerBg: 'linear-gradient(135deg, #fe2c55, #111827, #25f4ee)',
    winnerText: '#ffffff',
    rimDecor: 'rgb',
    overlayBg: 'linear-gradient(155deg, rgba(0, 0, 0, 0.95), rgba(24, 24, 27, 0.92))',
    overlayBorder: 'rgba(254, 44, 85, 0.78)',
  },
  minimal: {
    id: 'minimal',
    label: 'Minimal Pro',
    description: 'Editorial elegante de alto contraste',
    colors: ['#334155', '#4f46e5', '#64748b', '#0f172a', '#6366f1', '#475569', '#1e293b', '#818cf8'],
    ringColor: '#e2e8f0',
    ringAccent: '#6366f1',
    ringGlow: 'rgba(99, 102, 241, 0.25)',
    sliceStroke: 'rgba(255, 255, 255, 0.75)',
    hubBg: '#ffffff',
    hubStroke: '#334155',
    hubCore: '#4f46e5',
    pointerColor: '#4f46e5',
    accent: '#818cf8',
    winnerBg: 'linear-gradient(135deg, #1e293b, #4f46e5)',
    winnerText: '#ffffff',
    rimDecor: 'clean',
    overlayBg: 'linear-gradient(155deg, rgba(15, 23, 42, 0.9), rgba(30, 41, 59, 0.88))',
    overlayBorder: 'rgba(226, 232, 240, 0.45)',
  },
}

export const ROULETTE_STYLE_LIST: RouletteThemeDefinition[] = [
  ROULETTE_THEMES.classic,
  ROULETTE_THEMES.neon,
  ROULETTE_THEMES.gold,
  ROULETTE_THEMES.tiktok,
  ROULETTE_THEMES.candy,
  ROULETTE_THEMES.fire,
  ROULETTE_THEMES.ocean,
  ROULETTE_THEMES.minimal,
]

export const ROULETTE_STYLE_IDS = new Set<string>(ROULETTE_STYLE_LIST.map((t) => t.id))

export function isValidRouletteStyle(value: unknown): value is RouletteStyleId {
  return typeof value === 'string' && ROULETTE_STYLE_IDS.has(value)
}

export function getRouletteTheme(styleId: unknown): RouletteThemeDefinition {
  if (isValidRouletteStyle(styleId)) return ROULETTE_THEMES[styleId]
  return ROULETTE_THEMES.classic
}

/**
 * Calcula si un color hexadecimal es lo bastante claro para requerir texto oscuro.
 */
function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return false
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return lum > 0.67
}

/**
 * Resuelve las opciones activas de una ruleta según su modo.
 */
export function resolveRouletteItems(
  roulette: Pick<CustomRoulette, 'mode' | 'items'>,
  participants: Participant[],
): string[] {
  if (roulette.mode === 'participantes') {
    return participants
      .filter((p) => p.active && !p.eliminatedFromGoals)
      .map((p) => p.name)
  }
  return roulette.items
}

/**
 * Calcula el índice ganador y su texto para un ángulo final con el puntero arriba (-Math.PI / 2).
 */
export function computeRouletteWinner(
  items: string[],
  targetAngle: number,
): { winIndex: number; winner: string } {
  const step = (Math.PI * 2) / items.length
  const normalized = ((-Math.PI / 2 - targetAngle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2)
  const winIndex = Math.floor(normalized / step) % items.length
  return { winIndex, winner: items[winIndex] }
}

/**
 * Dibuja una ruleta completa en un `<canvas>` 2D usando cualquiera de los 8 estilos visuales.
 * Compartida entre la vista principal, los cuadros de ruletas personalizadas y el overlay en vivo.
 */
export function drawRouletteWheel(
  ctx: CanvasRenderingContext2D,
  options: {
    size: number
    items: string[]
    rotation: number
    styleId?: RouletteStyleId
    emptyLabel?: string
    compact?: boolean
  },
) {
  const { size, items, rotation, styleId, emptyLabel = 'Agrega opciones', compact = false } = options
  const theme = getRouletteTheme(styleId)
  const cx = size / 2
  const cy = size / 2
  const rimWidth = compact ? Math.max(4, size * 0.036) : Math.max(7, size * 0.032)
  const r = size / 2 - rimWidth - (compact ? 3 : 8)

  ctx.clearRect(0, 0, size, size)

  // Halo exterior sutil según el tema
  if (theme.ringGlow && !compact) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, r + rimWidth * 0.5, 0, Math.PI * 2)
    ctx.shadowColor = theme.ringGlow
    ctx.shadowBlur = theme.rimDecor === 'neon' ? 18 : 12
    ctx.strokeStyle = theme.ringColor
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.restore()
  }

  if (items.length === 0) {
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.fillStyle = theme.hubBg
    ctx.fill()
    ctx.strokeStyle = theme.ringColor
    ctx.lineWidth = rimWidth * 0.65
    ctx.stroke()
    ctx.fillStyle = isLightHex(theme.hubBg) ? '#334155' : '#e2e8f0'
    ctx.font = `700 ${Math.max(10, Math.round(size * 0.05))}px Inter, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(emptyLabel, cx, cy)
    return
  }

  const step = (Math.PI * 2) / items.length

  for (let i = 0; i < items.length; i += 1) {
    const start = rotation + i * step
    const end = start + step
    const baseColor = theme.colors[i % theme.colors.length]

    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.arc(cx, cy, r, start, end)
    ctx.closePath()

    // Degradado radial suave para dar profundidad a cada gajo
    const grad = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r)
    grad.addColorStop(0, baseColor)
    grad.addColorStop(1, baseColor)
    ctx.fillStyle = grad
    ctx.fill()

    // Brillo sutil interior desde el borde
    ctx.save()
    ctx.clip()
    const shine = ctx.createRadialGradient(cx, cy, r * 0.55, cx, cy, r)
    shine.addColorStop(0, 'rgba(255,255,255,0)')
    shine.addColorStop(1, isLightHex(baseColor) ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.14)')
    ctx.fillStyle = shine
    ctx.fillRect(0, 0, size, size)
    ctx.restore()

    ctx.strokeStyle = theme.sliceStroke
    ctx.lineWidth = compact ? (items.length > 16 ? 0.7 : 1.1) : items.length > 22 ? 1 : 2
    ctx.stroke()

    // Texto en cada gajo (omitimos solo en miniaturas con muchísimas opciones)
    if (!compact || items.length <= 12) {
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(start + step / 2)
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'

      const light = isLightHex(baseColor)
      ctx.fillStyle = light ? '#0f172a' : '#ffffff'

      const fontSize = compact
        ? Math.max(7, Math.min(9.5, size * 0.062))
        : items.length > 26
          ? 8.5
          : items.length > 16
            ? 10.2
            : items.length > 10
              ? 11.8
              : 13
      ctx.font = `800 ${fontSize}px Inter, sans-serif`

      const maxChars = compact ? 9 : items.length > 20 ? 11 : items.length > 12 ? 15 : 18
      const rawLabel = items[i]
      const label = rawLabel.length > maxChars ? `${rawLabel.slice(0, maxChars - 1)}…` : rawLabel

      if (!compact) {
        ctx.shadowColor = light ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.55)'
        ctx.shadowBlur = light ? 2 : 3.5
      }
      ctx.fillText(label, r - (compact ? 6 : 14), 0)
      ctx.restore()
    }
  }

  // Aro principal según el tema
  if (theme.rimDecor === 'rgb') {
    // Aro bicolor TikTok (rosa izquierda / cian derecha)
    ctx.lineWidth = rimWidth
    ctx.beginPath()
    ctx.arc(cx, cy, r + rimWidth * 0.28, -Math.PI / 2, Math.PI / 2)
    ctx.strokeStyle = theme.ringColor
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx, cy, r + rimWidth * 0.28, Math.PI / 2, Math.PI * 1.5)
    ctx.strokeStyle = theme.ringAccent
    ctx.stroke()
  } else {
    ctx.beginPath()
    ctx.arc(cx, cy, r + rimWidth * 0.25, 0, Math.PI * 2)
    ctx.strokeStyle = theme.ringColor
    ctx.lineWidth = rimWidth
    ctx.stroke()
  }

  // Decoraciones del borde (focos, diamantes, lunares o pulsos neón)
  if (
    theme.rimDecor === 'bulbs' ||
    theme.rimDecor === 'dots' ||
    theme.rimDecor === 'diamonds' ||
    theme.rimDecor === 'neon' ||
    theme.rimDecor === 'embers'
  ) {
    const decorCount = compact ? 12 : Math.max(12, Math.min(24, items.length * 2))
    const decorRadius = r + rimWidth * 0.26
    const dotSize = compact ? Math.max(1.4, rimWidth * 0.26) : Math.max(2.3, rimWidth * 0.27)
    for (let i = 0; i < decorCount; i += 1) {
      const a = rotation * 0.25 + (i * Math.PI * 2) / decorCount
      const dx = cx + Math.cos(a) * decorRadius
      const dy = cy + Math.sin(a) * decorRadius
      ctx.save()
      ctx.translate(dx, dy)
      ctx.beginPath()
      if (theme.rimDecor === 'diamonds') {
        ctx.rotate(a + Math.PI / 4)
        ctx.rect(-dotSize * 0.85, -dotSize * 0.85, dotSize * 1.7, dotSize * 1.7)
        ctx.fillStyle = i % 2 === 0 ? '#fef08a' : theme.ringAccent
      } else {
        ctx.arc(0, 0, dotSize, 0, Math.PI * 2)
        if (theme.rimDecor === 'bulbs') {
          ctx.fillStyle = i % 2 === 0 ? '#ffffff' : theme.ringAccent
        } else if (theme.rimDecor === 'dots') {
          ctx.fillStyle = theme.colors[i % theme.colors.length]
        } else if (theme.rimDecor === 'neon') {
          ctx.fillStyle = i % 2 === 0 ? theme.ringColor : theme.ringAccent
        } else {
          ctx.fillStyle = i % 2 === 0 ? '#fef08a' : '#dc2626'
        }
      }
      ctx.fill()
      ctx.restore()
    }
  } else if (theme.rimDecor === 'wave') {
    ctx.beginPath()
    ctx.arc(cx, cy, r - 2, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'
    ctx.lineWidth = compact ? 1 : 2
    ctx.stroke()
  }

  // Centro decorativo con doble anillo
  const hubR = compact ? Math.max(9, size * 0.1) : Math.max(20, size * 0.082)
  ctx.beginPath()
  ctx.arc(cx, cy, hubR, 0, Math.PI * 2)
  ctx.fillStyle = theme.hubBg
  ctx.fill()
  ctx.strokeStyle = theme.hubStroke
  ctx.lineWidth = compact ? 2 : 3.5
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(cx, cy, hubR * 0.42, 0, Math.PI * 2)
  ctx.fillStyle = theme.hubCore
  ctx.fill()

  if (!compact && theme.rimDecor === 'diamonds') {
    ctx.beginPath()
    ctx.arc(cx, cy, hubR * 0.72, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)'
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
}

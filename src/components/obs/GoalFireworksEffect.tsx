'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Rocket = {
  x: number
  y: number
  vx: number
  vy: number
  targetY: number
  color: string
  trail: Array<{ x: number; y: number }>
}

type Spark = {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
  color: string
  twinkle: number
}

type BurstFlash = {
  x: number
  y: number
  radius: number
  life: number
  maxLife: number
  color: string
}

type ShockRing = {
  x: number
  y: number
  radius: number
  maxRadius: number
  life: number
  maxLife: number
  color: string
}

type ConfettiPiece = {
  x: number
  y: number
  vx: number
  vy: number
  w: number
  h: number
  rot: number
  vRot: number
  flip: number
  vFlip: number
  sway: number
  color: string
  life: number
  maxLife: number
  shape: 'rect' | 'ribbon' | 'diamond'
}

type FestiveBall = {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  color: string
  highlight: string
  life: number
  maxLife: number
  wobble: number
  bouncesLeft: number
  kind: 'ball' | 'orb'
}

type TwinkleStar = {
  x: number
  y: number
  size: number
  life: number
  maxLife: number
  phase: number
  color: string
}

// Paleta festiva dorada protagonista + acentos TikTok vibrantes
const FIREWORK_COLORS = [
  '#fde047',
  '#fbbf24',
  '#f59e0b',
  '#fffbeb',
  '#fef08a',
  '#fe2c55',
  '#25f4ee',
  '#fb923c',
  '#c084fc',
]

const BALL_PALETTES: Array<{ color: string; highlight: string }> = [
  { color: '#f59e0b', highlight: '#fef9c3' }, // oro
  { color: '#fe2c55', highlight: '#fecdd3' }, // rosa TikTok
  { color: '#06b6d4', highlight: '#cffafe' }, // cian TikTok
  { color: '#a855f7', highlight: '#f3e8ff' }, // violeta
  { color: '#10b981', highlight: '#d1fae5' }, // esmeralda
  { color: '#fb7185', highlight: '#ffe4e6' }, // coral
  { color: '#eab308', highlight: '#ffffff' }, // champán brillante
]

/**
 * Espectáculo transparente a pantalla completa en canvas HTML5 para TikTok LIVE Studio / OBS
 * y vista previa: combina fuegos artificiales, ondas doradas, cañones laterales, lluvia de
 * confeti y cintas giratorias, pelotas brillantes con rebote y chispitas/estrellas fugaces.
 * Se activa exclusivamente cuando la participante alcanza su meta.
 */
export function GoalFireworksEffect({
  active,
  isFullscreenObs = false,
  celebrationKey = 0,
}: {
  active: boolean
  isFullscreenObs?: boolean
  celebrationKey?: string | number
}) {
  const anchorRef = useRef<HTMLSpanElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null)

  useEffect(() => {
    if (!active || typeof document === 'undefined') {
      setPortalTarget(null)
      return
    }
    if (isFullscreenObs) {
      setPortalTarget(document.body)
      return
    }
    const frame = anchorRef.current?.closest(
      '.tt-live-phone-frame, .tt-live-landscape-frame',
    ) as HTMLElement | null
    setPortalTarget(frame ?? null)
  }, [active, isFullscreenObs])

  useEffect(() => {
    if (!active) return
    const canvas = canvasRef.current
    if (!canvas) return

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (prefersReduced) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = 1
    let height = 1
    let rafId = 0
    const timeoutIds: number[] = []

    const rockets: Rocket[] = []
    const sparks: Spark[] = []
    const flashes: BurstFlash[] = []
    const rings: ShockRing[] = []
    const confetti: ConfettiPiece[] = []
    const balls: FestiveBall[] = []
    const stars: TwinkleStar[] = []

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const rect = portalTarget
        ? isFullscreenObs
          ? { width: window.innerWidth, height: window.innerHeight }
          : portalTarget.getBoundingClientRect()
        : canvas.parentElement?.getBoundingClientRect() ?? { width: 320, height: 240 }
      width = Math.max(120, rect.width)
      height = Math.max(120, rect.height)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const pickColor = () => FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)]

    // --- Fuegos artificiales ---
    const launchRocket = (xFactor?: number) => {
      if (rockets.length >= 6 || sparks.length >= 260) return
      const margin = width * 0.12
      const x =
        typeof xFactor === 'number'
          ? width * xFactor
          : margin + Math.random() * Math.max(40, width - margin * 2)
      const targetY = height * (0.14 + Math.random() * 0.36)
      const startY = height + 8
      const travel = Math.max(80, startY - targetY)
      const speedY = Math.min(13, Math.max(5.5, travel / (isFullscreenObs ? 42 : 32)))
      rockets.push({
        x,
        y: startY,
        vx: (Math.random() - 0.5) * (isFullscreenObs ? 2.4 : 1.1),
        vy: -speedY,
        targetY,
        color: Math.random() < 0.6 ? '#fde047' : pickColor(),
        trail: [],
      })
    }

    const explode = (rocket: Rocket) => {
      const count = isFullscreenObs ? 40 : 22
      const baseSpeed = isFullscreenObs ? 4 : 2.1
      const secondaryColor = Math.random() < 0.5 ? '#fffbeb' : pickColor()
      flashes.push({
        x: rocket.x,
        y: rocket.y,
        radius: isFullscreenObs ? 84 : 42,
        life: 0,
        maxLife: 18,
        color: rocket.color,
      })
      if (rings.length < 10) {
        rings.push({
          x: rocket.x,
          y: rocket.y,
          radius: 6,
          maxRadius: isFullscreenObs ? 115 : 54,
          life: 0,
          maxLife: 28,
          color: rocket.color,
        })
      }
      for (let i = 0; i < count; i += 1) {
        if (sparks.length >= 280) break
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.22
        const speed = baseSpeed * (0.45 + Math.random() * 1.02)
        sparks.push({
          x: rocket.x,
          y: rocket.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          maxLife: (isFullscreenObs ? 48 : 36) + Math.random() * 24,
          size: (isFullscreenObs ? 2.3 : 1.5) + Math.random() * (isFullscreenObs ? 2.2 : 1.2),
          color: i % 3 === 0 ? secondaryColor : rocket.color,
          twinkle: Math.random() * Math.PI * 2,
        })
      }
    }

    // --- Cañones laterales de confeti y chispas ---
    const fireSideCannon = (side: 'left' | 'right') => {
      const originX = side === 'left' ? -4 : width + 4
      const originY = height * (0.72 + Math.random() * 0.2)
      const baseAngle = side === 'left' ? -Math.PI * 0.28 : -Math.PI * 0.72
      const pieceCount = isFullscreenObs ? 16 : 8
      for (let i = 0; i < pieceCount; i += 1) {
        if (confetti.length >= 115) break
        const angle = baseAngle + (Math.random() - 0.5) * 0.55
        const speed = (isFullscreenObs ? 7.5 : 4.2) + Math.random() * (isFullscreenObs ? 6 : 3)
        confetti.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          w: (isFullscreenObs ? 9 : 5.5) + Math.random() * (isFullscreenObs ? 6 : 3),
          h: (isFullscreenObs ? 5 : 3.2) + Math.random() * (isFullscreenObs ? 5 : 2.2),
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.24,
          flip: Math.random() * Math.PI * 2,
          vFlip: 0.08 + Math.random() * 0.14,
          sway: Math.random() * Math.PI * 2,
          color: pickColor(),
          life: 0,
          maxLife: (isFullscreenObs ? 150 : 110) + Math.random() * 55,
          shape: i % 4 === 0 ? 'ribbon' : i % 5 === 0 ? 'diamond' : 'rect',
        })
      }
      // Ráfaga extra de chispitas doradas saliendo del cañón
      const sparkCount = isFullscreenObs ? 10 : 5
      for (let i = 0; i < sparkCount; i += 1) {
        if (sparks.length >= 280) break
        const angle = baseAngle + (Math.random() - 0.5) * 0.45
        const speed = (isFullscreenObs ? 6.5 : 3.6) + Math.random() * (isFullscreenObs ? 5 : 2.5)
        sparks.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          maxLife: 34 + Math.random() * 20,
          size: (isFullscreenObs ? 2.6 : 1.7) + Math.random() * 1.4,
          color: Math.random() < 0.7 ? '#fde047' : '#ffffff',
          twinkle: Math.random() * Math.PI * 2,
        })
      }
    }

    // --- Lluvia constante de confeti / cintas desde arriba ---
    const spawnConfettiRain = (count: number) => {
      for (let i = 0; i < count; i += 1) {
        if (confetti.length >= 115) break
        confetti.push({
          x: Math.random() * width,
          y: -12 - Math.random() * (height * 0.18),
          vx: (Math.random() - 0.5) * (isFullscreenObs ? 1.8 : 1),
          vy: (isFullscreenObs ? 2.1 : 1.3) + Math.random() * (isFullscreenObs ? 2.2 : 1.2),
          w: (isFullscreenObs ? 8 : 5) + Math.random() * (isFullscreenObs ? 6 : 3),
          h: (isFullscreenObs ? 4.5 : 2.8) + Math.random() * (isFullscreenObs ? 4 : 2),
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.16,
          flip: Math.random() * Math.PI * 2,
          vFlip: 0.06 + Math.random() * 0.12,
          sway: Math.random() * Math.PI * 2,
          color: pickColor(),
          life: 0,
          maxLife: (isFullscreenObs ? 230 : 170) + Math.random() * 80,
          shape: Math.random() < 0.35 ? 'ribbon' : Math.random() < 0.65 ? 'rect' : 'diamond',
        })
      }
    }

    // --- Pelotas festivas brillantes (rebotando y esferas flotantes) ---
    const spawnBall = (kind?: 'ball' | 'orb') => {
      if (balls.length >= (isFullscreenObs ? 22 : 12)) return
      const palette = BALL_PALETTES[Math.floor(Math.random() * BALL_PALETTES.length)]
      const chosenKind = kind ?? (Math.random() < 0.58 ? 'ball' : 'orb')
      const r =
        chosenKind === 'ball'
          ? (isFullscreenObs ? 14 : 8) + Math.random() * (isFullscreenObs ? 14 : 6)
          : (isFullscreenObs ? 11 : 6) + Math.random() * (isFullscreenObs ? 11 : 5)
      if (chosenKind === 'ball') {
        const fromLeft = Math.random() < 0.5
        balls.push({
          x: fromLeft ? -r : width + r,
          y: height * (0.18 + Math.random() * 0.45),
          vx: (fromLeft ? 1 : -1) * ((isFullscreenObs ? 3.2 : 1.8) + Math.random() * (isFullscreenObs ? 2.8 : 1.2)),
          vy: -(isFullscreenObs ? 2.2 : 1.2) - Math.random() * 2,
          r,
          color: palette.color,
          highlight: palette.highlight,
          life: 0,
          maxLife: (isFullscreenObs ? 320 : 220) + Math.random() * 120,
          wobble: Math.random() * Math.PI * 2,
          bouncesLeft: 3,
          kind: 'ball',
        })
      } else {
        balls.push({
          x: r + Math.random() * Math.max(20, width - r * 2),
          y: height + r + Math.random() * 30,
          vx: (Math.random() - 0.5) * 0.8,
          vy: -(isFullscreenObs ? 1.8 : 1.1) - Math.random() * (isFullscreenObs ? 1.4 : 0.8),
          r,
          color: palette.color,
          highlight: palette.highlight,
          life: 0,
          maxLife: (isFullscreenObs ? 310 : 220) + Math.random() * 100,
          wobble: Math.random() * Math.PI * 2,
          bouncesLeft: 0,
          kind: 'orb',
        })
      }
    }

    // --- Chispitas / estrellas de 4 puntas por toda la pantalla ---
    const spawnStars = (count: number) => {
      for (let i = 0; i < count; i += 1) {
        if (stars.length >= (isFullscreenObs ? 36 : 20)) break
        stars.push({
          x: Math.random() * width,
          y: Math.random() * height * 0.88,
          size: (isFullscreenObs ? 7 : 4.5) + Math.random() * (isFullscreenObs ? 10 : 5),
          life: 0,
          maxLife: 38 + Math.random() * 36,
          phase: Math.random() * Math.PI * 2,
          color: Math.random() < 0.65 ? '#fef08a' : Math.random() < 0.5 ? '#ffffff' : '#25f4ee',
        })
      }
    }

    const drawFourPointStar = (x: number, y: number, outer: number, inner: number) => {
      ctx.beginPath()
      for (let i = 0; i < 8; i += 1) {
        const radius = i % 2 === 0 ? outer : inner
        const angle = (Math.PI / 4) * i
        const px = x + Math.cos(angle) * radius
        const py = y + Math.sin(angle) * radius
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.fill()
    }

    // Coreografía escalonada para que la pantalla se llene de celebración desde el primer segundo
    const scheduleSalvo = (isOpening = false) => {
      if (isOpening) {
        ;[0.18, 0.38, 0.62, 0.82].forEach((pos, idx) => {
          timeoutIds.push(window.setTimeout(() => launchRocket(pos), idx * 170))
        })
        fireSideCannon('left')
        timeoutIds.push(window.setTimeout(() => fireSideCannon('right'), 220))
        spawnConfettiRain(isFullscreenObs ? 26 : 14)
        for (let i = 0; i < (isFullscreenObs ? 8 : 5); i += 1) {
          timeoutIds.push(window.setTimeout(() => spawnBall(), i * 160))
        }
        spawnStars(isFullscreenObs ? 16 : 9)
      } else {
        const waveCount = Math.random() < 0.55 ? 2 : 1
        for (let i = 0; i < waveCount; i += 1) {
          timeoutIds.push(window.setTimeout(() => launchRocket(), i * 240))
        }
        if (Math.random() < 0.72) {
          fireSideCannon(Math.random() < 0.5 ? 'left' : 'right')
        }
        spawnConfettiRain(isFullscreenObs ? 12 : 6)
        spawnBall()
        if (Math.random() < 0.7) spawnBall('orb')
        spawnStars(isFullscreenObs ? 8 : 5)
      }
      const nextDelay = isOpening ? 1500 : 1050 + Math.random() * 550
      timeoutIds.push(window.setTimeout(() => scheduleSalvo(false), nextDelay))
    }

    resize()
    window.addEventListener('resize', resize)
    scheduleSalvo(true)

    const tick = () => {
      ctx.clearRect(0, 0, width, height)

      // 1. Ondas expansivas doradas
      for (let i = rings.length - 1; i >= 0; i -= 1) {
        const ring = rings[i]
        ring.life += 1
        const p = ring.life / ring.maxLife
        if (p >= 1) {
          rings.splice(i, 1)
          continue
        }
        ring.radius = ring.maxRadius * (1 - Math.pow(1 - p, 2.4))
        ctx.globalAlpha = (1 - p) * 0.55
        ctx.strokeStyle = ring.color
        ctx.lineWidth = (isFullscreenObs ? 3.2 : 2) * (1 - p * 0.7)
        ctx.beginPath()
        ctx.arc(ring.x, ring.y, ring.radius, 0, Math.PI * 2)
        ctx.stroke()
      }

      // 2. Destellos radiales de explosión
      for (let i = flashes.length - 1; i >= 0; i -= 1) {
        const f = flashes[i]
        f.life += 1
        const progress = f.life / f.maxLife
        if (progress >= 1) {
          flashes.splice(i, 1)
          continue
        }
        const alpha = (1 - progress) * 0.42
        const rNow = f.radius * (0.4 + progress * 0.85)
        const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, rNow)
        grad.addColorStop(0, `rgba(255, 251, 235, ${alpha})`)
        grad.addColorStop(0.45, `${f.color}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`)
        grad.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.globalAlpha = 1
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(f.x, f.y, rNow, 0, Math.PI * 2)
        ctx.fill()
      }

      // 3. Pelotas festivas con brillo 3D y rebote + esferas flotantes
      for (let i = balls.length - 1; i >= 0; i -= 1) {
        const b = balls[i]
        b.life += 1
        if (b.life >= b.maxLife) {
          balls.splice(i, 1)
          continue
        }
        if (b.kind === 'ball') {
          b.x += b.vx
          b.y += b.vy
          b.vy += isFullscreenObs ? 0.14 : 0.08
          if (b.y + b.r >= height - 4 && b.vy > 0 && b.bouncesLeft > 0) {
            b.y = height - 4 - b.r
            b.vy = -b.vy * 0.72
            b.bouncesLeft -= 1
          }
          if (b.x - b.r < 0 && b.vx < 0 && b.bouncesLeft > 0) {
            b.x = b.r
            b.vx = -b.vx * 0.85
          } else if (b.x + b.r > width && b.vx > 0 && b.bouncesLeft > 0) {
            b.x = width - b.r
            b.vx = -b.vx * 0.85
          }
        } else {
          b.x += b.vx + Math.sin(b.life * 0.045 + b.wobble) * (isFullscreenObs ? 0.75 : 0.35)
          b.y += b.vy
        }

        const fadeIn = Math.min(1, b.life / 14)
        const fadeOut = Math.min(1, (b.maxLife - b.life) / 36)
        ctx.globalAlpha = Math.max(0, Math.min(fadeIn, fadeOut) * (b.kind === 'orb' ? 0.82 : 0.92))

        const grad = ctx.createRadialGradient(
          b.x - b.r * 0.35,
          b.y - b.r * 0.35,
          b.r * 0.1,
          b.x,
          b.y,
          b.r,
        )
        grad.addColorStop(0, b.highlight)
        grad.addColorStop(0.55, b.color)
        grad.addColorStop(1, 'rgba(15, 23, 42, 0.45)')
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2)
        ctx.fill()

        // Reflejo brillante tipo globo/pelota
        ctx.fillStyle = 'rgba(255, 255, 255, 0.65)'
        ctx.beginPath()
        ctx.ellipse(
          b.x - b.r * 0.32,
          b.y - b.r * 0.34,
          b.r * 0.24,
          b.r * 0.13,
          -Math.PI / 4,
          0,
          Math.PI * 2,
        )
        ctx.fill()
      }

      // 4. Confeti, cintas y rombos giratorios
      for (let i = confetti.length - 1; i >= 0; i -= 1) {
        const c = confetti[i]
        c.life += 1
        if (c.life >= c.maxLife || c.y > height + 30) {
          confetti.splice(i, 1)
          continue
        }
        c.vx *= 0.992
        c.vy = Math.min(isFullscreenObs ? 5.2 : 3.2, c.vy + (isFullscreenObs ? 0.065 : 0.045))
        c.x += c.vx + Math.sin(c.life * 0.07 + c.sway) * (isFullscreenObs ? 0.95 : 0.45)
        c.y += c.vy
        c.rot += c.vRot
        c.flip += c.vFlip

        const alpha = Math.max(0, Math.min(1, (c.maxLife - c.life) / 30))
        ctx.save()
        ctx.translate(c.x, c.y)
        ctx.rotate(c.rot)
        ctx.scale(1, Math.max(0.18, Math.abs(Math.cos(c.flip))))
        ctx.globalAlpha = alpha * 0.94
        ctx.fillStyle = c.color

        if (c.shape === 'diamond') {
          ctx.beginPath()
          ctx.moveTo(0, -c.h)
          ctx.lineTo(c.w * 0.55, 0)
          ctx.lineTo(0, c.h)
          ctx.lineTo(-c.w * 0.55, 0)
          ctx.closePath()
          ctx.fill()
        } else if (c.shape === 'ribbon') {
          ctx.fillRect(-c.w * 0.75, -c.h * 0.35, c.w * 1.5, c.h * 0.7)
        } else {
          ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h)
        }
        ctx.restore()
      }

      // 5. Cohetes ascendentes con estela dorada
      for (let i = rockets.length - 1; i >= 0; i -= 1) {
        const r = rockets[i]
        r.trail.push({ x: r.x, y: r.y })
        if (r.trail.length > 8) r.trail.shift()
        r.x += r.vx
        r.y += r.vy
        r.vy += 0.055

        for (let t = 0; t < r.trail.length; t += 1) {
          const p = r.trail[t]
          ctx.fillStyle = r.color
          ctx.globalAlpha = ((t + 1) / r.trail.length) * 0.68
          ctx.beginPath()
          ctx.arc(p.x, p.y, ((t + 1) / r.trail.length) * (isFullscreenObs ? 2.8 : 1.8), 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.globalAlpha = 1
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.arc(r.x, r.y, isFullscreenObs ? 3 : 2, 0, Math.PI * 2)
        ctx.fill()

        if (r.y <= r.targetY || r.vy >= -0.8) {
          explode(r)
          rockets.splice(i, 1)
        }
      }

      // 6. Chispas radiales de explosión
      const gravity = isFullscreenObs ? 0.075 : 0.052
      for (let i = sparks.length - 1; i >= 0; i -= 1) {
        const s = sparks[i]
        s.life += 1
        if (s.life >= s.maxLife) {
          sparks.splice(i, 1)
          continue
        }
        s.vx *= 0.968
        s.vy = s.vy * 0.968 + gravity
        s.x += s.vx
        s.y += s.vy

        const progress = s.life / s.maxLife
        const twinkle = 0.65 + 0.35 * Math.sin(s.life * 0.48 + s.twinkle)
        ctx.globalAlpha = Math.max(0, (1 - progress) * twinkle)
        ctx.fillStyle = s.color
        ctx.beginPath()
        ctx.arc(s.x, s.y, s.size * (1 - progress * 0.42), 0, Math.PI * 2)
        ctx.fill()
      }

      // 7. Chispitas / estrellas fugaces de 4 puntas por toda la pantalla
      for (let i = stars.length - 1; i >= 0; i -= 1) {
        const st = stars[i]
        st.life += 1
        if (st.life >= st.maxLife) {
          stars.splice(i, 1)
          continue
        }
        const p = st.life / st.maxLife
        const pulse = Math.sin(p * Math.PI)
        const scale = 0.35 + pulse * 0.85 + 0.12 * Math.sin(st.life * 0.55 + st.phase)
        ctx.globalAlpha = Math.max(0, pulse * 0.95)
        ctx.fillStyle = st.color
        drawFourPointStar(st.x, st.y, st.size * scale, st.size * scale * 0.28)
      }

      ctx.globalAlpha = 1
      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)

    return () => {
      window.removeEventListener('resize', resize)
      window.cancelAnimationFrame(rafId)
      for (const id of timeoutIds) {
        window.clearTimeout(id)
      }
      ctx.clearRect(0, 0, width, height)
    }
  }, [active, isFullscreenObs, portalTarget, celebrationKey])

  if (!active) return null

  const canvasClass = isFullscreenObs
    ? 'tt-goal-fireworks-canvas is-fullscreen'
    : 'tt-goal-fireworks-canvas is-preview'

  const canvasEl = <canvas ref={canvasRef} className={canvasClass} aria-hidden="true" />

  return (
    <>
      <span ref={anchorRef} className="tt-goal-fireworks-anchor" aria-hidden="true" />
      {portalTarget ? createPortal(canvasEl, portalTarget) : canvasEl}
    </>
  )
}

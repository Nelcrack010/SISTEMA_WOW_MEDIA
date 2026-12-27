'use client'

import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/dashboard/ui'
import { getObsVisibleScore, getParticipantEventScore } from '@/lib/wowmedia-defaults'
import type {
  EventMechanicsState,
  EventName,
  EventTimerState,
  ObsWidgetConfig,
  Participant,
  WowmediaLiveState,
} from '@/types/wowmedia'

/**
 * Calcula el puntaje visible en un overlay respetando la dinámica, modo operador y bloqueo/congelado.
 */
export function getOverlayDisplayScore(
  state: Pick<WowmediaLiveState, 'eventScores'>,
  event: EventName,
  participant: Participant,
  obsCfg: ObsWidgetConfig,
  mech: EventMechanicsState,
  operatorMode: boolean,
): number {
  const baseScore = getParticipantEventScore(state, event, participant)
  if (operatorMode) return baseScore
  return getObsVisibleScore(
    participant,
    obsCfg.enableFogFreeze ? mech : { ...mech, frozen: false },
    baseScore,
  )
}

/**
 * Construye las clases CSS estándar del escenario transparente para cualquier dinámica TikTok/OBS.
 */
export function buildOverlayStageClasses({
  variantClass,
  obsCfg,
  effectsEnabled,
  fogActive,
  frozenActive,
  multiplierActive,
  isCriticalCountdown,
  isFinished,
  timerStatus,
  operatorMode,
  extraClasses = [],
}: {
  variantClass?: string
  obsCfg: ObsWidgetConfig
  effectsEnabled: boolean
  fogActive: boolean
  frozenActive: boolean
  multiplierActive: boolean
  isCriticalCountdown: boolean
  isFinished: boolean
  timerStatus: EventTimerState['status']
  operatorMode: boolean
  extraClasses?: string[]
}): string {
  return [
    'tt-activations-stage',
    variantClass ?? '',
    `obs-style-${obsCfg.style.toLowerCase()}`,
    effectsEnabled ? 'fx-enabled' : 'fx-minimal',
    fogActive ? 'fx-fog' : '',
    frozenActive ? 'fx-frozen' : '',
    multiplierActive ? 'fx-multiplier' : '',
    isCriticalCountdown ? 'fx-critical' : '',
    isFinished ? 'fx-finished' : '',
    timerStatus === 'paused' ? 'fx-paused' : '',
    operatorMode ? 'is-operator-preview' : 'is-obs-transparent',
    ...extraClasses,
  ]
    .filter(Boolean)
    .join(' ')
}

/**
 * Devuelve el estilo de escala uniforme para OBS fullscreen o vista previa del panel.
 */
export function getOverlayScaleStyle(
  scale: ObsWidgetConfig['scale'],
  isFullscreenObs: boolean,
  operatorMode: boolean,
): React.CSSProperties | undefined {
  const scaleFactor = operatorMode
    ? 1
    : isFullscreenObs
      ? scale / 100
      : Math.min(1, scale / 100)
  if (scaleFactor === 1) return undefined
  return {
    transform: `scale(${scaleFactor})`,
    transformOrigin: isFullscreenObs ? 'top center' : 'center center',
  }
}

/**
 * Formatea un @usuario respetando el ajuste de privacidad de nombres en OBS.
 */
export function formatOverlayHandle(user: string, hideNames: boolean): string {
  if (hideNames) return '@oculto'
  return user.startsWith('@') ? user : `@${user}`
}

// Partículas determinísticas para evitar discrepancias de hidratación SSR/CSR
const SNOW_FLAKES = [
  { left: '6%', delay: '0s', duration: '4.8s', size: 13 },
  { left: '16%', delay: '-1.6s', duration: '5.6s', size: 10 },
  { left: '27%', delay: '-2.9s', duration: '4.4s', size: 14 },
  { left: '38%', delay: '-0.8s', duration: '6.1s', size: 11 },
  { left: '51%', delay: '-3.4s', duration: '5.1s', size: 15 },
  { left: '64%', delay: '-1.2s', duration: '4.6s', size: 10 },
  { left: '75%', delay: '-2.5s', duration: '5.8s', size: 13 },
  { left: '87%', delay: '-0.4s', duration: '4.9s', size: 12 },
  { left: '94%', delay: '-3.1s', duration: '5.4s', size: 11 },
]

const SPARK_PARTICLES = [
  { left: '8%', delay: '0s', duration: '1.7s', scale: 0.9 },
  { left: '20%', delay: '-0.7s', duration: '1.4s', scale: 1.15 },
  { left: '34%', delay: '-1.1s', duration: '1.9s', scale: 0.85 },
  { left: '49%', delay: '-0.3s', duration: '1.5s', scale: 1.2 },
  { left: '63%', delay: '-0.9s', duration: '1.8s', scale: 1 },
  { left: '77%', delay: '-0.5s', duration: '1.35s', scale: 1.1 },
  { left: '90%', delay: '-1.3s', duration: '1.65s', scale: 0.95 },
]

const CELEBRATION_SPARKS = [
  { left: '12%', delay: '0s', duration: '2.4s' },
  { left: '28%', delay: '-0.8s', duration: '2.1s' },
  { left: '48%', delay: '-1.4s', duration: '2.6s' },
  { left: '68%', delay: '-0.4s', duration: '2.2s' },
  { left: '86%', delay: '-1.1s', duration: '2.5s' },
]

/**
 * Detecta incrementos de puntaje en tiempo real para disparar animaciones "+pts" en los overlays.
 */
export function useScoreGainFlash(
  participants: Participant[],
  getScore: (p: Participant) => number,
  depsKey: string,
): Record<number, number> {
  const prevScoresRef = useRef<Record<number, number> | null>(null)
  const timersRef = useRef<Map<number, number>>(new Map())
  const [recentGains, setRecentGains] = useState<Record<number, number>>({})

  useEffect(() => {
    const nextSnapshot: Record<number, number> = {}
    const gains: Record<number, number> = {}

    for (const p of participants) {
      const scoreNow = getScore(p)
      nextSnapshot[p.id] = scoreNow
      if (prevScoresRef.current && p.id in prevScoresRef.current) {
        const delta = scoreNow - prevScoresRef.current[p.id]
        if (delta > 0) {
          gains[p.id] = delta
        }
      }
    }

    prevScoresRef.current = nextSnapshot

    const gainEntries = Object.entries(gains)
    if (gainEntries.length === 0) return

    setRecentGains((prev) => ({ ...prev, ...gains }))

    // Usar un temporizador independiente por participante para que nuevas actualizaciones no dejen "+pts" pegado
    for (const [idKey] of gainEntries) {
      const participantId = Number(idKey)
      const prevTimer = timersRef.current.get(participantId)
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer)
      }
      const nextTimer = window.setTimeout(() => {
        timersRef.current.delete(participantId)
        setRecentGains((curr) => {
          if (!(participantId in curr)) return curr
          const updated = { ...curr }
          delete updated[participantId]
          return updated
        })
      }, 1350)
      timersRef.current.set(participantId, nextTimer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [participants, depsKey])

  useEffect(() => {
    const timersMap = timersRef.current
    return () => {
      for (const timerId of timersMap.values()) {
        window.clearTimeout(timerId)
      }
      timersMap.clear()
    }
  }, [])

  return recentGains
}

/**
 * Capas de partículas y efectos especiales animados para los overlays transparentes de TikTok.
 */
export function LiveOverlayEffectLayers({
  effectsEnabled,
  fogActive,
  frozenActive,
  multiplierActive,
  isFinished,
}: {
  effectsEnabled: boolean
  fogActive: boolean
  frozenActive: boolean
  multiplierActive: boolean
  isFinished: boolean
}) {
  if (!effectsEnabled) return null

  return (
    <>
      {fogActive && (
        <div className="tt-fx-layer tt-fx-fog-layer" aria-hidden="true">
          <span className="tt-fog-cloud cloud-a" />
          <span className="tt-fog-cloud cloud-b" />
          <span className="tt-fog-cloud cloud-c" />
        </div>
      )}

      {frozenActive && (
        <div className="tt-fx-layer tt-fx-ice-layer" aria-hidden="true">
          <span className="tt-ice-sheen" />
          {SNOW_FLAKES.map((flake, idx) => (
            <span
              key={idx}
              className="tt-snowflake"
              style={{
                left: flake.left,
                animationDelay: flake.delay,
                animationDuration: flake.duration,
                fontSize: `${flake.size}px`,
              }}
            >
              ❄
            </span>
          ))}
        </div>
      )}

      {multiplierActive && (
        <div className="tt-fx-layer tt-fx-mult-layer" aria-hidden="true">
          <span className="tt-mult-aura" />
          {SPARK_PARTICLES.map((spark, idx) => (
            <span
              key={idx}
              className="tt-spark"
              style={{
                left: spark.left,
                animationDelay: spark.delay,
                animationDuration: spark.duration,
                transform: `scale(${spark.scale})`,
              }}
            />
          ))}
        </div>
      )}

      {isFinished && (
        <div className="tt-fx-layer tt-fx-win-layer" aria-hidden="true">
          {CELEBRATION_SPARKS.map((sp, idx) => (
            <span
              key={idx}
              className="tt-win-star"
              style={{
                left: sp.left,
                animationDelay: sp.delay,
                animationDuration: sp.duration,
              }}
            >
              ✦
            </span>
          ))}
        </div>
      )}
    </>
  )
}

/**
 * Banners compactos animados por cada opción/estado activo en el overlay.
 */
export function LiveOverlayEffectBanners({
  mech,
  timerStatus,
  fogActive,
  frozenActive,
  revanchasCount = 0,
  extraBadges,
}: {
  mech: EventMechanicsState
  timerStatus: EventTimerState['status']
  fogActive: boolean
  frozenActive: boolean
  revanchasCount?: number
  extraBadges?: React.ReactNode
}) {
  const isFinished = timerStatus === 'finished'
  const showAny =
    fogActive ||
    frozenActive ||
    mech.multiplierActive ||
    isFinished ||
    timerStatus === 'paused' ||
    revanchasCount > 0 ||
    Boolean(extraBadges)

  if (!showAny) return null

  return (
    <div className="tt-effect-banners">
      {mech.multiplierActive && (
        <div className="tt-effect-pill mult">
          <Icon name="zap" size={13} />
          <span>
            x{mech.multiplierFactor} ACTIVO · {mech.multiplierSecondsLeft}s
          </span>
        </div>
      )}
      {fogActive && (
        <div className="tt-effect-pill fog">
          <Icon name="fog" size={13} />
          <span>NIEBLA · PUNTOS OCULTOS</span>
        </div>
      )}
      {frozenActive && (
        <div className="tt-effect-pill freeze">
          <Icon name="snow" size={13} />
          <span>CONGELADOS · MARCADOR FIJO</span>
        </div>
      )}
      {revanchasCount > 0 && (
        <div className="tt-effect-pill rematch">
          <Icon name="rotate" size={12} />
          <span>REVANCHA #{revanchasCount}</span>
        </div>
      )}
      {timerStatus === 'paused' && (
        <div className="tt-effect-pill paused">
          <Icon name="pause" size={12} />
          <span>PAUSADO</span>
        </div>
      )}
      {isFinished && (
        <div className="tt-effect-pill finished">
          <Icon name="trophy" size={13} />
          <span>RONDA FINALIZADA</span>
        </div>
      )}
      {extraBadges}
    </div>
  )
}

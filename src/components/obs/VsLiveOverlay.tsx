'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Avatar, GiftBadgeIcon, Icon, TikTokLogo, resolveGiftIconUrl } from '@/components/dashboard/ui'
import {
  LiveOverlayEffectBanners,
  LiveOverlayEffectLayers,
  useScoreGainFlash,
} from '@/components/obs/LiveOverlayEffects'
import {
  computeParticipantTopMvp,
  computeTopMvp,
  computeVsMetrics,
  countDonorIconActivationsByParticipant,
  filterRoomGiftEvents,
  formatClock,
  getObsVisibleScore,
  getParticipantEventScore,
} from '@/lib/wowmedia-defaults'
import type { Participant, WowmediaLiveState } from '@/types/wowmedia'

/**
 * Barra compacta y transparente de Versus (1v1) para TikTok Live Studio / OBS.
 * Incluye alertas de "¡REMONTADA!" al cambiar de líder, contador Sniper de últimos 10s,
 * Top donador por cada competidor (MVP A vs MVP B) y todos los efectos de estado.
 */
export function VsLiveOverlay({
  state,
  isFullscreenObs = false,
  operatorMode = false,
  onSelectParticipant,
}: {
  state: WowmediaLiveState
  isFullscreenObs?: boolean
  operatorMode?: boolean
  onSelectParticipant?: (participant: Participant) => void
}) {
  const obsCfg = state.obsWidgets.VS
  const mech = state.mechanics.VS
  const timer = state.timers.VS
  const cfg = state.configs.VS

  const effectsEnabled = cfg.obsEffectsEnabled && cfg.visualEffectMode !== 'solo_contador'
  const fogActive = obsCfg.enableFogFreeze && mech.fog
  const frozenActive = obsCfg.enableFogFreeze && mech.frozen
  const multiplierActive = mech.multiplierActive
  const hideNames = !operatorMode && !obsCfg.showNames
  const hideRankTelemetry = fogActive && !operatorMode
  const isCriticalCountdown =
    timer.status === 'running' && timer.remainingSeconds > 0 && timer.remainingSeconds <= 10
  const isFinished = timer.status === 'finished'

  const activeParticipants = useMemo(
    () => state.participants.filter((p) => p.active),
    [state.participants],
  )

  const leftPerson =
    activeParticipants.find((p) => p.id === state.vs.leftParticipantId) ?? activeParticipants[0]
  const rightPerson =
    activeParticipants.find(
      (p) => p.id === state.vs.rightParticipantId && p.id !== leftPerson?.id,
    ) ?? activeParticipants.find((p) => p.id !== leftPerson?.id)

  const competitors = useMemo(
    () => [leftPerson, rightPerson].filter((p): p is Participant => Boolean(p)),
    [leftPerson, rightPerson],
  )

  const getDisplayScore = (p: Participant) => {
    const baseScore = getParticipantEventScore(state, 'VS', p)
    if (operatorMode) return baseScore
    return getObsVisibleScore(
      p,
      obsCfg.enableFogFreeze ? mech : { ...mech, frozen: false },
      baseScore,
    )
  }

  const vsScoresKey = `${leftPerson ? getDisplayScore(leftPerson) : 0}-${rightPerson ? getDisplayScore(rightPerson) : 0}`
  const recentGains = useScoreGainFlash(
    competitors,
    getDisplayScore,
    `${vsScoresKey}-${mech.frozen}-${operatorMode}-${Object.keys(mech.frozenScores).length}`,
  )

  const roomEvents = useMemo(
    () => filterRoomGiftEvents(state.giftEvents, state.room),
    [state.giftEvents, state.room],
  )
  const topMvp = useMemo(() => computeTopMvp(roomEvents), [roomEvents])
  const topMvpLeft = useMemo(
    () => (leftPerson ? computeParticipantTopMvp(roomEvents, leftPerson.id) : null),
    [roomEvents, leftPerson],
  )
  const topMvpRight = useMemo(
    () => (rightPerson ? computeParticipantTopMvp(roomEvents, rightPerson.id) : null),
    [roomEvents, rightPerson],
  )
  const iconActivationCounts = useMemo(
    () => countDonorIconActivationsByParticipant(state.donorIconActivations, activeParticipants),
    [state.donorIconActivations, activeParticipants],
  )

  const leftScore = leftPerson ? getDisplayScore(leftPerson) : 0
  const rightScore = rightPerson ? getDisplayScore(rightPerson) : 0
  const vsMetrics = computeVsMetrics(leftScore, rightScore)

  // Detectar cambio de líder para disparar alerta visual de "¡REMONTADA!"
  const pairKey = `${leftPerson?.id ?? 0}-${rightPerson?.id ?? 0}`
  const prevPairRef = useRef<string>(pairKey)
  const lastNonTieLeaderRef = useRef<'left' | 'right' | null>(null)
  const comebackTimerRef = useRef<number | null>(null)
  const [comebackAlert, setComebackAlert] = useState<{
    side: 'left' | 'right'
    name: string
  } | null>(null)

  useEffect(() => {
    if (prevPairRef.current !== pairKey) {
      prevPairRef.current = pairKey
      lastNonTieLeaderRef.current = vsMetrics.leader === 'tie' ? null : vsMetrics.leader
      setComebackAlert(null)
      return
    }

    if (!leftPerson || !rightPerson) {
      return
    }

    if (hideRankTelemetry) {
      lastNonTieLeaderRef.current = null
      setComebackAlert(null)
      return
    }

    if (vsMetrics.leader === 'left' || vsMetrics.leader === 'right') {
      const prevLeader = lastNonTieLeaderRef.current
      if (prevLeader && prevLeader !== vsMetrics.leader && effectsEnabled) {
        const winnerName =
          vsMetrics.leader === 'left'
            ? hideNames
              ? 'Competidor 1'
              : leftPerson.name
            : hideNames
              ? 'Competidor 2'
              : rightPerson.name

        setComebackAlert({ side: vsMetrics.leader, name: winnerName })
        if (comebackTimerRef.current !== null) {
          window.clearTimeout(comebackTimerRef.current)
        }
        comebackTimerRef.current = window.setTimeout(() => {
          setComebackAlert(null)
        }, 3800)
      }
      lastNonTieLeaderRef.current = vsMetrics.leader
    }
  }, [
    pairKey,
    vsMetrics.leader,
    hideRankTelemetry,
    effectsEnabled,
    hideNames,
    leftPerson,
    rightPerson,
  ])

  useEffect(() => {
    return () => {
      if (comebackTimerRef.current !== null) {
        window.clearTimeout(comebackTimerRef.current)
      }
    }
  }, [])

  const styleClass = `obs-style-${obsCfg.style.toLowerCase()}`
  const scaleFactor = operatorMode
    ? 1
    : isFullscreenObs
      ? obsCfg.scale / 100
      : Math.min(1, obsCfg.scale / 100)

  const stateClasses = [
    'tt-activations-stage',
    'tt-vs-bar-stage',
    styleClass,
    effectsEnabled ? 'fx-enabled' : 'fx-minimal',
    fogActive ? 'fx-fog' : '',
    frozenActive ? 'fx-frozen' : '',
    multiplierActive ? 'fx-multiplier' : '',
    state.vs.revanchasCount > 0 ? 'fx-rematch' : '',
    comebackAlert ? `fx-comeback comeback-${comebackAlert.side}` : '',
    isCriticalCountdown ? 'fx-critical' : '',
    isFinished ? 'fx-finished' : '',
    timer.status === 'paused' ? 'fx-paused' : '',
    operatorMode ? 'is-operator-preview' : 'is-obs-transparent',
  ]
    .filter(Boolean)
    .join(' ')

  if (!leftPerson || !rightPerson) {
    return (
      <div className={stateClasses}>
        <div className="tt-empty-card">
          <strong>Agrega al menos 2 participantes activos para VS</strong>
          <span>Habilita 2 cuentas en Participantes para iniciar el duelo.</span>
        </div>
      </div>
    )
  }

  const renderSide = (person: Participant, side: 'left' | 'right') => {
    const isLeader = !hideRankTelemetry && vsMetrics.leader === side
    const isComebackSide = comebackAlert?.side === side
    const gainDelta = recentGains[person.id]
    const extraLives = Math.floor(person.wins / Math.max(1, cfg.extraLifeWinsThreshold))
    const giftIconUrl = resolveGiftIconUrl(person.gift, state.giftCatalog, person.giftIconUrl)
    const activatedCount = iconActivationCounts[person.id] ?? 0
    const handleLabel = hideNames
      ? '@oculto'
      : person.user.startsWith('@')
        ? person.user
        : `@${person.user}`
    const nameLabel = hideNames ? `Competidor ${side === 'left' ? '1' : '2'}` : person.name

    const content = (
      <>
        <div className="tt-avatar-wrap tt-vs-bar-avatar">
          <Avatar person={person} size={34} />
          {isLeader && (
            <span className="tt-vs-mini-crown" title="Líder actual">
              <Icon name="crown" size={10} />
            </span>
          )}
        </div>

        <div className="tt-vs-bar-identity">
          <strong className="tt-person-name">
            <span className="tt-vs-static-label">{nameLabel}</span>
            {person.verified && !hideNames && (
              <em className="tt-verified" title="Cuenta verificada">
                ✓
              </em>
            )}
          </strong>
          <span className="tt-person-user">
            <TikTokLogo size={10} />
            <span className="tt-vs-static-label">{handleLabel}</span>
          </span>
          <span
            className={`tt-vs-trigger-chip side-${side} ${activatedCount > 0 ? 'is-activated' : ''}`}
            title={`1° envía ${person.gift} para activar · luego regalos grandes`}
          >
            <GiftBadgeIcon name={person.gift} iconUrl={giftIconUrl} size={18} />
            {activatedCount > 0 && <em>⚡{activatedCount}</em>}
          </span>
          {obsCfg.showWinsMvp && (
            <span className="tt-vs-bar-meta">
              <em>{person.wins}w</em>
              {extraLives > 0 && (
                <b className="tt-vs-bar-life">
                  <Icon name="heart" size={9} /> {extraLives}
                </b>
              )}
            </span>
          )}
        </div>

        {gainDelta && !hideRankTelemetry ? (
          <span className={`tt-gain-pop side-${side}`} key={`${person.id}-${gainDelta}`}>
            +{gainDelta.toLocaleString('es-CO')}
          </span>
        ) : null}
      </>
    )

    const cls = [
      'tt-vs-bar-player',
      `side-${side}`,
      isLeader ? 'is-leader' : '',
      isComebackSide ? 'is-comeback' : '',
      gainDelta && !hideRankTelemetry ? 'is-scoring' : '',
      onSelectParticipant ? 'is-interactive' : '',
    ]
      .filter(Boolean)
      .join(' ')

    return onSelectParticipant ? (
      <button
        type="button"
        className={cls}
        onClick={() => onSelectParticipant(person)}
        title={`Ajustar puntos de ${person.name} (${handleLabel})`}
      >
        {content}
      </button>
    ) : (
      <div className={cls}>{content}</div>
    )
  }

  const winnerName =
    vsMetrics.leader === 'left'
      ? hideNames
        ? 'Competidor 1'
        : leftPerson.name
      : vsMetrics.leader === 'right'
        ? hideNames
          ? 'Competidor 2'
          : rightPerson.name
        : null

  return (
    <div
      className={stateClasses}
      style={
        scaleFactor !== 1
          ? {
              transform: `scale(${scaleFactor})`,
              transformOrigin: isFullscreenObs ? 'top center' : 'center center',
            }
          : undefined
      }
    >
      {/* Barra superior ultra compacta con reloj, Sniper 10s, Remontada y efectos activos */}
      <div className="tt-vs-bar-top-strip">
        <div className={`tt-vs-clock-pill ${isCriticalCountdown ? 'is-sniper' : ''}`}>
          <span className={`tt-live-dot status-${timer.status}`} />
          <Icon name={isCriticalCountdown ? 'zap' : 'swords'} size={11} />
          <small>{isCriticalCountdown ? 'SNIPER' : `VS · R${timer.round}`}</small>
          <strong className={isCriticalCountdown ? 'is-critical' : ''}>
            {formatClock(timer.remainingSeconds)}
          </strong>
        </div>

        {comebackAlert && (
          <div className={`tt-vs-comeback-pill side-${comebackAlert.side}`}>
            <Icon name="flame" size={11} />
            <span>¡REMONTADA DE {comebackAlert.name.toUpperCase()}!</span>
          </div>
        )}

        <LiveOverlayEffectBanners
          mech={mech}
          timerStatus={timer.status}
          fogActive={fogActive}
          frozenActive={frozenActive}
          revanchasCount={state.vs.revanchasCount}
        />
      </div>

      {/* Barra principal delgada (sin tapar rostros) */}
      <div className="tt-vs-bar-shell">
        <LiveOverlayEffectLayers
          effectsEnabled={effectsEnabled}
          fogActive={fogActive}
          frozenActive={frozenActive}
          multiplierActive={multiplierActive}
          isFinished={isFinished}
        />

        {renderSide(leftPerson, 'left')}

        <div className="tt-vs-bar-center">
          <div className="tt-vs-bar-scores-row">
            <div className={`tt-vs-bar-score side-left ${hideRankTelemetry ? 'is-fogged' : ''}`}>
              <b>{hideRankTelemetry ? '???' : leftScore.toLocaleString('es-CO')}</b>
              <small>pts</small>
            </div>

            {isCriticalCountdown ? (
              <span
                key={timer.remainingSeconds}
                className="tt-vs-sniper-badge"
                title="Últimos 10 segundos"
              >
                {timer.remainingSeconds}s
              </span>
            ) : (
              <span className="tt-vs-bar-emblem">
                {multiplierActive ? `x${mech.multiplierFactor}` : 'VS'}
              </span>
            )}

            <div className={`tt-vs-bar-score side-right ${hideRankTelemetry ? 'is-fogged' : ''}`}>
              <small>pts</small>
              <b>{hideRankTelemetry ? '???' : rightScore.toLocaleString('es-CO')}</b>
            </div>
          </div>

          <div className="tt-vs-split-track tt-vs-bar-track">
            <span
              className="tt-vs-split-fill-left"
              style={{ width: `${hideRankTelemetry ? 50 : vsMetrics.leftPercent}%` }}
            />
            <i
              className="tt-vs-split-spark"
              style={{ left: `${hideRankTelemetry ? 50 : vsMetrics.leftPercent}%` }}
            />
          </div>

          <div className="tt-vs-bar-diff-line">
            {hideRankTelemetry ? (
              <span>Puntos ocultos por Niebla</span>
            ) : isFinished ? (
              <span className="is-winner-note">
                {winnerName ? `🏆 Ganador/a: ${winnerName}` : 'Empate en el duelo'}
              </span>
            ) : isCriticalCountdown ? (
              <span className="is-sniper-note">⚡ Últimos {timer.remainingSeconds}s — ¡Momento Sniper!</span>
            ) : vsMetrics.diff === 0 ? (
              <span>Empate en vivo</span>
            ) : (
              <span>Diferencia · {vsMetrics.diff.toLocaleString('es-CO')} pts</span>
            )}
            {operatorMode && frozenActive && (
              <span className="tt-vs-frozen-note">
                · OBS fijo (
                {getObsVisibleScore(
                  leftPerson,
                  mech,
                  getParticipantEventScore(state, 'VS', leftPerson),
                ).toLocaleString('es-CO')}{' '}
                /{' '}
                {getObsVisibleScore(
                  rightPerson,
                  mech,
                  getParticipantEventScore(state, 'VS', rightPerson),
                ).toLocaleString('es-CO')}
                )
              </span>
            )}
          </div>
        </div>

        {renderSide(rightPerson, 'right')}
      </div>

      {/* Tira inferior compacta: Top donador por cada competidor (MVP A vs MVP B) + MVP global */}
      {obsCfg.showWinsMvp && (
        <div className="tt-vs-bar-mvp-strip">
          <div className="tt-vs-bar-mvp-pill side-left">
            <span>Top A</span>
            <strong>{hideRankTelemetry ? 'Oculto' : topMvpLeft ? topMvpLeft.donor : 'Sin donador'}</strong>
            {!hideRankTelemetry && topMvpLeft && (
              <small>{topMvpLeft.points.toLocaleString('es-CO')}</small>
            )}
          </div>

          <div className="tt-vs-bar-footer">
            <Icon name="crown" size={10} />
            <span>
              MVP: <strong>{hideRankTelemetry ? 'Oculto' : topMvp.donor}</strong>
              {!hideRankTelemetry && ` · ${topMvp.points.toLocaleString('es-CO')}`}
            </span>
          </div>

          <div className="tt-vs-bar-mvp-pill side-right">
            <span>Top B</span>
            <strong>{hideRankTelemetry ? 'Oculto' : topMvpRight ? topMvpRight.donor : 'Sin donador'}</strong>
            {!hideRankTelemetry && topMvpRight && (
              <small>{topMvpRight.points.toLocaleString('es-CO')}</small>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

'use client'

import { useMemo } from 'react'
import { Avatar, GiftBadgeIcon, Icon, TikTokLogo, resolveGiftIconUrl } from '@/components/dashboard/ui'
import { GoalFireworksEffect } from '@/components/obs/GoalFireworksEffect'
import {
  LiveOverlayEffectBanners,
  LiveOverlayEffectLayers,
  buildOverlayStageClasses,
  formatOverlayHandle,
  getOverlayDisplayScore,
  getOverlayScaleStyle,
  useScoreGainFlash,
} from '@/components/obs/LiveOverlayEffects'
import {
  computeGoalProgress,
  computeTopMvp,
  filterRoomGiftEvents,
  formatClock,
} from '@/lib/wowmedia-defaults'
import type { Participant, WowmediaLiveState } from '@/types/wowmedia'

/**
 * Overlay transparente de Metas (Libre o Escenario progresivo con Fevertime)
 * con diseño uniforme al resto de dinámicas TikTok LIVE Studio.
 */
export function MetasLiveOverlay({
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
  const obsCfg = state.obsWidgets.Metas
  const mech = state.mechanics.Metas
  const timer = state.timers.Metas
  const cfg = state.configs.Metas

  const effectsEnabled = cfg.obsEffectsEnabled && cfg.visualEffectMode !== 'solo_contador'
  const fogActive = obsCfg.enableFogFreeze && mech.fog
  const frozenActive = obsCfg.enableFogFreeze && mech.frozen
  const multiplierActive = mech.multiplierActive
  const hideNames = !operatorMode && !obsCfg.showNames
  const hideTelemetry = fogActive && !operatorMode
  const isCriticalCountdown =
    timer.status === 'running' && timer.remainingSeconds > 0 && timer.remainingSeconds <= 10
  const isFinished = timer.status === 'finished'

  const activeParticipants = useMemo(
    () => state.participants.filter((p) => p.active),
    [state.participants],
  )
  const rep =
    activeParticipants.find((p) => p.id === state.goals.representativeId) ?? activeParticipants[0]

  const getScore = (p: Participant) =>
    getOverlayDisplayScore(state, 'Metas', p, obsCfg, mech, operatorMode)

  const repList = useMemo(() => (rep ? [rep] : []), [rep])
  const repScore = rep ? getScore(rep) : 0
  const recentGains = useScoreGainFlash(
    repList,
    getScore,
    `${repScore}-${mech.frozen}-${obsCfg.enableFogFreeze}-${operatorMode}-${Object.keys(mech.frozenScores).length}`,
  )
  const goalInfo = computeGoalProgress(
    repScore,
    state.goals.mode,
    state.goals.libreTarget,
    cfg.scenarioLevels,
    state.goals.scenarioLevel,
  )

  const roomEvents = useMemo(
    () => filterRoomGiftEvents(state.giftEvents, state.room),
    [state.giftEvents, state.room],
  )
  const topMvp = useMemo(() => computeTopMvp(roomEvents), [roomEvents])

  const showCompletedBanner = isFinished || (goalInfo.completed && !goalInfo.isFevertime)
  const goalWonVisual = !hideTelemetry && (goalInfo.completed || goalInfo.isFevertime)
  const goalMissedVisual = !hideTelemetry && isFinished && !goalInfo.completed && !goalInfo.isFevertime

  const baseClasses = buildOverlayStageClasses({
    variantClass: 'tt-goals-stage',
    obsCfg,
    effectsEnabled,
    fogActive,
    frozenActive,
    multiplierActive,
    isCriticalCountdown,
    isFinished: showCompletedBanner && !goalMissedVisual,
    timerStatus: timer.status,
    operatorMode,
  })
  const stateClasses = [
    baseClasses,
    goalWonVisual ? (goalInfo.isFevertime ? 'goal-fever' : 'goal-won') : '',
    goalMissedVisual ? 'goal-missed' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const gainDelta = rep ? recentGains[rep.id] : undefined
  const giftIconUrl = rep ? resolveGiftIconUrl(rep.gift, state.giftCatalog, rep.giftIconUrl) : undefined
  const handleLabel = rep ? formatOverlayHandle(rep.user, hideNames) : '@sala'
  const nameLabel = rep ? (hideNames ? 'Representante' : rep.name) : state.room

  return (
    <>
      <GoalFireworksEffect
        active={effectsEnabled && goalWonVisual}
        isFullscreenObs={isFullscreenObs}
        celebrationKey={rep?.id ?? 0}
      />
      <div
        className={stateClasses}
        style={getOverlayScaleStyle(obsCfg.scale, isFullscreenObs, operatorMode)}
      >
      <LiveOverlayEffectLayers
        effectsEnabled={effectsEnabled}
        fogActive={fogActive}
        frozenActive={frozenActive}
        multiplierActive={multiplierActive}
        isFinished={goalWonVisual}
      />

      <header className="tt-act-header">
        <div className="tt-act-title-group">
          <span className={`tt-live-dot status-${timer.status}`} />
          <Icon name="target" size={13} />
          <div className="tt-act-title-text">
            <strong>{goalInfo.label}</strong>
            <small>
              {state.room}
              {state.goals.extraTimeAddedSeconds > 0
                ? ` · +${state.goals.extraTimeAddedSeconds}s ganados`
                : ''}
            </small>
          </div>
        </div>
        <div className={`tt-act-clock status-${timer.status}`}>
          {formatClock(timer.remainingSeconds)}
        </div>
      </header>

      <LiveOverlayEffectBanners
        mech={mech}
        timerStatus={timer.status}
        fogActive={fogActive}
        frozenActive={frozenActive}
      />

      <section className="tt-goals-card">
        <div
          className={`tt-goals-rep-row ${onSelectParticipant && rep ? 'is-interactive' : ''} ${gainDelta ? 'is-scoring' : ''}`}
          onClick={onSelectParticipant && rep ? () => onSelectParticipant(rep) : undefined}
          role={onSelectParticipant && rep ? 'button' : undefined}
          tabIndex={onSelectParticipant && rep ? 0 : undefined}
          onKeyDown={
            onSelectParticipant && rep
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelectParticipant(rep)
                  }
                }
              : undefined
          }
        >
          {rep && (
            <div className="tt-avatar-wrap">
              <Avatar person={rep} size={34} />
              <span className="tt-gift-mini" title={rep.gift}>
                <GiftBadgeIcon name={rep.gift} iconUrl={giftIconUrl} size={14} />
              </span>
            </div>
          )}

          <div className="tt-goals-rep-meta">
            <strong className="tt-person-name">
              <span>{nameLabel}</span>
              {rep?.verified && !hideNames && (
                <em className="tt-verified" title="Cuenta verificada">
                  ✓
                </em>
              )}
            </strong>
            <span className="tt-person-user">
              <TikTokLogo size={11} />
              <span>{handleLabel}</span>
            </span>
          </div>

          <span
            className={`tt-goals-pct-pill ${goalWonVisual ? 'is-win' : ''} ${goalInfo.isFevertime && !hideTelemetry ? 'is-fever' : ''} ${goalMissedVisual ? 'is-missed' : ''}`}
          >
            {hideTelemetry
              ? '??%'
              : goalInfo.isFevertime
                ? 'FEVER ∞'
                : goalInfo.completed
                  ? '🏆 WIN'
                  : goalMissedVisual
                    ? '✕ 00:00'
                    : `${goalInfo.percent}%`}
          </span>

          {gainDelta ? (
            <span className="tt-gain-pop" key={`${rep?.id}-${gainDelta}`}>
              +{gainDelta.toLocaleString('es-CO')}
            </span>
          ) : null}
        </div>

        <div className="tt-goals-counter">
          <b className={hideTelemetry ? 'is-fogged' : ''}>
            {hideTelemetry ? '???' : repScore.toLocaleString('es-CO')}
          </b>
          <span>/ {goalInfo.target.toLocaleString('es-CO')} pts</span>
        </div>

        {state.goals.mode === 'escenario' && (
          <div className="tt-goals-steps">
            {([1, 2, 3, 4] as const).map((lv) => {
              const isDone = state.goals.scenarioLevel > lv
              const isCurr = state.goals.scenarioLevel === lv
              return (
                <span
                  key={lv}
                  className={`tt-goals-step ${isDone ? 'is-done' : ''} ${isCurr ? 'is-current' : ''}`}
                >
                  {lv === 4 ? (
                    <>
                      <Icon name="zap" size={9} /> FEVER
                    </>
                  ) : (
                    `LV${lv}`
                  )}
                </span>
              )
            })}
          </div>
        )}

        <div className="tt-goals-track">
          <div
            className="tt-goals-fill"
            style={{ width: `${hideTelemetry ? 50 : goalInfo.percent}%` }}
          >
            <i className="tt-goals-spark" />
          </div>
        </div>

        <div className="tt-goals-subrow">
          <span>
            {goalInfo.isFevertime && !hideTelemetry
              ? '¡FEVERTIME ∞ · ORO ACTIVO!'
              : goalWonVisual
                ? '🏆 ¡META ALCANZADA!'
                : goalMissedVisual
                  ? '✕ NO ALCANZADA · SIGUE SUMANDO'
                  : goalInfo.nextLabel}
          </span>
          {state.goals.mode === 'escenario' && cfg.extraTimeSeconds > 0 && (
            <em className="tt-goals-extra-pill">+{cfg.extraTimeSeconds}s por nivel</em>
          )}
        </div>
      </section>

      {obsCfg.showWinsMvp && (
        <footer className="tt-act-footer">
          <Icon name="crown" size={11} />
          <span>
            TOP MVP: <strong>{hideTelemetry ? 'Oculto' : topMvp.donor}</strong>
            {!hideTelemetry && ` · ${topMvp.points.toLocaleString('es-CO')} pts`}
          </span>
        </footer>
      )}
      </div>
    </>
  )
}

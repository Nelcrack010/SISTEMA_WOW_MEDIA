'use client'

import { useMemo } from 'react'
import { Avatar, GiftBadgeIcon, Icon, TikTokLogo, resolveGiftIconUrl } from '@/components/dashboard/ui'
import {
  LiveOverlayEffectBanners,
  LiveOverlayEffectLayers,
  buildOverlayStageClasses,
  formatOverlayHandle,
  getOverlayDisplayScore,
  getOverlayScaleStyle,
  useScoreGainFlash,
} from '@/components/obs/LiveOverlayEffects'
import { computeTopMvp, filterRoomGiftEvents, formatClock } from '@/lib/wowmedia-defaults'
import type { Participant, WowmediaLiveState } from '@/types/wowmedia'

/**
 * Overlay transparente de Papa Quemada para TikTok LIVE Studio / OBS.
 * Destaca el turno actual con barra de salvación, temporizador crítico y cola de jugadores.
 */
export function PapaQuemadaLiveOverlay({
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
  const obsCfg = state.obsWidgets['Papa Quemada']
  const mech = state.mechanics['Papa Quemada']
  const timer = state.timers['Papa Quemada']
  const cfg = state.configs['Papa Quemada']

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
  const playable = activeParticipants.filter((p) => p.potatoStatus !== 'eliminado')
  const currentPlayer =
    playable.find((p) => p.id === state.potato.currentTurnParticipantId) ?? playable[0]
  const champion = state.potato.championParticipantId
    ? state.participants.find((p) => p.id === state.potato.championParticipantId)
    : null

  const getScore = (p: Participant) =>
    getOverlayDisplayScore(state, 'Papa Quemada', p, obsCfg, mech, operatorMode)

  const recentGains = useScoreGainFlash(
    activeParticipants,
    getScore,
    `${mech.frozen}-${operatorMode}-${state.potato.turnScore}`,
  )

  const roomEvents = useMemo(
    () => filterRoomGiftEvents(state.giftEvents, state.room),
    [state.giftEvents, state.room],
  )
  const topMvp = useMemo(() => computeTopMvp(roomEvents), [roomEvents])

  const stateClasses = buildOverlayStageClasses({
    variantClass: 'tt-potato-stage',
    obsCfg,
    effectsEnabled,
    fogActive,
    frozenActive,
    multiplierActive,
    isCriticalCountdown,
    isFinished: isFinished || Boolean(champion),
    timerStatus: timer.status,
    operatorMode,
  })

  const turnPct = Math.min(
    100,
    Math.round((state.potato.turnScore / Math.max(1, state.potato.roundGoal)) * 100),
  )
  const spotlightPerson = champion ?? currentPlayer
  const spotlightGain = spotlightPerson ? recentGains[spotlightPerson.id] : undefined
  const giftIconUrl = spotlightPerson
    ? resolveGiftIconUrl(spotlightPerson.gift, state.giftCatalog, spotlightPerson.giftIconUrl)
    : undefined

  return (
    <div
      className={stateClasses}
      style={getOverlayScaleStyle(obsCfg.scale, isFullscreenObs, operatorMode)}
    >
      <LiveOverlayEffectLayers
        effectsEnabled={effectsEnabled}
        fogActive={fogActive}
        frozenActive={frozenActive}
        multiplierActive={multiplierActive}
        isFinished={isFinished || Boolean(champion)}
      />

      <header className="tt-act-header">
        <div className="tt-act-title-group">
          <span className={`tt-live-dot status-${timer.status}`} />
          <Icon name="flame" size={13} />
          <div className="tt-act-title-text">
            <strong>PAPA QUEMADA · RONDA {state.potato.currentRound}</strong>
            <small>
              {state.room} · {playable.length}{' '}
              {playable.length === 1 ? 'en juego' : 'jugadores en pie'}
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

      {!spotlightPerson ? (
        <div className="tt-empty-card">
          <strong>Sin participantes activos</strong>
          <span>Habilita cuentas en Participantes para iniciar Papa Quemada.</span>
        </div>
      ) : (
        <section
          className={`tt-potato-spotlight ${champion ? 'is-champion' : isCriticalCountdown ? 'is-hot' : ''} ${
            onSelectParticipant ? 'is-interactive' : ''
          }`}
          onClick={onSelectParticipant ? () => onSelectParticipant(spotlightPerson) : undefined}
          role={onSelectParticipant ? 'button' : undefined}
          tabIndex={onSelectParticipant ? 0 : undefined}
          onKeyDown={
            onSelectParticipant
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelectParticipant(spotlightPerson)
                  }
                }
              : undefined
          }
        >
          <div className="tt-potato-badge">
            {champion ? (
              <>
                <Icon name="crown" size={11} />
                <span>¡CAMPEÓN/A DE LA PARTIDA!</span>
              </>
            ) : (
              <>
                <Icon name="flame" size={11} />
                <span>{isCriticalCountdown ? '¡PAPA CALIENTE!' : 'TURNO ACTUAL'}</span>
              </>
            )}
          </div>

          <div className="tt-potato-player-row">
            <div className="tt-avatar-wrap">
              <Avatar person={spotlightPerson} size={36} />
              <span className="tt-gift-mini" title={spotlightPerson.gift}>
                <GiftBadgeIcon name={spotlightPerson.gift} iconUrl={giftIconUrl} size={14} />
              </span>
            </div>
            <div className="tt-potato-player-meta">
              <strong className="tt-person-name">
                <span>
                  {hideNames ? (champion ? 'Ganador/a' : 'En turno') : spotlightPerson.name}
                </span>
                {spotlightPerson.verified && !hideNames && (
                  <em className="tt-verified" title="Cuenta verificada">
                    ✓
                  </em>
                )}
              </strong>
              <span className="tt-person-user">
                <TikTokLogo size={11} />
                <span>{formatOverlayHandle(spotlightPerson.user, hideNames)}</span>
              </span>
            </div>
            {obsCfg.showWinsMvp && (
              <span className="tt-multipk-wins">{spotlightPerson.wins}w</span>
            )}
          </div>

          {!champion && (
            <div className="tt-potato-meter">
              <div className="tt-potato-meter-head">
                <span>Meta para salvarse</span>
                <strong>
                  {hideTelemetry ? '??' : state.potato.turnScore.toLocaleString('es-CO')} /{' '}
                  {state.potato.roundGoal.toLocaleString('es-CO')} pts
                </strong>
              </div>
              <div className="tt-potato-track">
                <span
                  className="tt-potato-fill"
                  style={{ width: `${hideTelemetry ? 50 : turnPct}%` }}
                />
              </div>
            </div>
          )}

          {spotlightGain ? (
            <span className="tt-gain-pop" key={`${spotlightPerson.id}-${spotlightGain}`}>
              +{spotlightGain.toLocaleString('es-CO')}
            </span>
          ) : null}
        </section>
      )}

      {activeParticipants.length > 0 && (
        <div className="tt-potato-roster">
          {activeParticipants.slice(0, 8).map((p, idx) => {
            const isCurrent = !champion && currentPlayer?.id === p.id
            const isEliminated = p.potatoStatus === 'eliminado'
            const isSaved = p.potatoStatus === 'salvado'
            const chipClass = [
              'tt-potato-chip',
              isCurrent ? 'is-turn' : '',
              isEliminated ? 'is-eliminated' : '',
              isSaved ? 'is-saved' : '',
            ]
              .filter(Boolean)
              .join(' ')
            return (
              <div key={p.id} className={chipClass}>
                <Avatar person={p} size={22} />
                <span>{hideNames ? `#${idx + 1}` : p.name.split(' ')[0]}</span>
                <em className="tt-potato-chip-status">
                  {isCurrent ? (
                    <Icon name="flame" size={10} />
                  ) : isEliminated ? (
                    <Icon name="x" size={10} />
                  ) : isSaved ? (
                    <Icon name="check" size={10} />
                  ) : (
                    '·'
                  )}
                </em>
              </div>
            )
          })}
        </div>
      )}

      {obsCfg.showWinsMvp && (
        <footer className="tt-act-footer">
          <Icon name="crown" size={11} />
          <span>
            TOP MVP: <strong>{topMvp.donor}</strong> · {topMvp.points.toLocaleString('es-CO')} pts
          </span>
        </footer>
      )}
    </div>
  )
}

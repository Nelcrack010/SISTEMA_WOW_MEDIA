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
import {
  computeTopMvp,
  countDonorIconActivationsByParticipant,
  filterRoomGiftEvents,
  formatClock,
  resolveMultiPkParticipants,
} from '@/lib/wowmedia-defaults'
import type { Participant, WowmediaLiveState } from '@/types/wowmedia'

const SEGMENT_COLORS = ['#fe2c55', '#25f4ee', '#fbbf24', '#a855f7', '#10b981', '#3b82f6']

/**
 * Overlay transparente de Multi PK para TikTok LIVE Studio / OBS.
 * Muestra barra de dominio en tiempo real, cuadrícula de competidores con coronas,
 * iconos de regalo, efectos especiales y TOP MVP de la sala.
 */
export function MultiPkLiveOverlay({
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
  const obsCfg = state.obsWidgets['Multi PK']
  const mech = state.mechanics['Multi PK']
  const timer = state.timers['Multi PK']
  const cfg = state.configs['Multi PK']

  const effectsEnabled = cfg.obsEffectsEnabled && cfg.visualEffectMode !== 'solo_contador'
  const fogActive = obsCfg.enableFogFreeze && mech.fog
  const frozenActive = obsCfg.enableFogFreeze && mech.frozen
  const multiplierActive = mech.multiplierActive
  const hideNames = !operatorMode && !obsCfg.showNames
  const hideTelemetry = fogActive && !operatorMode
  const isCriticalCountdown =
    timer.status === 'running' && timer.remainingSeconds > 0 && timer.remainingSeconds <= 10
  const isFinished = timer.status === 'finished'

  const multiPkResolved = useMemo(
    () => resolveMultiPkParticipants(state),
    [state.participants, state.multiPk],
  )
  const activeParticipants = multiPkResolved.assigned

  const getScore = (p: Participant) =>
    getOverlayDisplayScore(state, 'Multi PK', p, obsCfg, mech, operatorMode)

  // Durante Niebla en OBS se mantiene orden estable por ID para no revelar el ranking real
  const sortedParticipants = useMemo(
    () =>
      [...activeParticipants].sort((a, b) => {
        if (!hideTelemetry) {
          const diff = getScore(b) - getScore(a)
          if (diff !== 0) return diff
        }
        return a.id - b.id
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      activeParticipants,
      hideTelemetry,
      state.eventScores,
      mech.frozen,
      mech.frozenScores,
      obsCfg.enableFogFreeze,
      operatorMode,
    ],
  )

  const visibleList = sortedParticipants.slice(0, 8)
  const hiddenCount = Math.max(0, sortedParticipants.length - visibleList.length)
  const top6 = visibleList.slice(0, 6)
  const totalShare = top6.reduce((sum, p) => sum + getScore(p), 0)

  const multiPkScoresKey = visibleList.map((p) => `${p.id}:${getScore(p)}`).join(',')
  const recentGains = useScoreGainFlash(
    visibleList,
    getScore,
    `${multiPkScoresKey}-${mech.frozen}-${operatorMode}-${Object.keys(mech.frozenScores).length}`,
  )

  const roomEvents = useMemo(
    () => filterRoomGiftEvents(state.giftEvents, state.room),
    [state.giftEvents, state.room],
  )
  const topMvp = useMemo(() => computeTopMvp(roomEvents), [roomEvents])
  const iconActivationCounts = useMemo(
    () => countDonorIconActivationsByParticipant(state.donorIconActivations, state.participants),
    [state.donorIconActivations, state.participants],
  )

  const stateClasses = buildOverlayStageClasses({
    variantClass: 'tt-multipk-stage tt-multipk-bar-stage',
    obsCfg,
    effectsEnabled,
    fogActive,
    frozenActive,
    multiplierActive,
    isCriticalCountdown,
    isFinished,
    timerStatus: timer.status,
    operatorMode,
  })

  const rowCount = Math.max(1, visibleList.length)
  const preferredWidth = Math.max(520, rowCount * 120)
  const baseScaleStyle = getOverlayScaleStyle(obsCfg.scale, isFullscreenObs, operatorMode)

  return (
    <div
      className={stateClasses}
      style={{
        ...baseScaleStyle,
        width: `${preferredWidth}px`,
        maxWidth: isFullscreenObs ? 'calc(100vw - 16px)' : '100%',
      }}
    >
      <LiveOverlayEffectLayers
        effectsEnabled={effectsEnabled}
        fogActive={fogActive}
        frozenActive={frozenActive}
        multiplierActive={multiplierActive}
        isFinished={isFinished}
      />

      <header className="tt-act-header">
        <div className="tt-act-title-group">
          <span className={`tt-live-dot status-${timer.status}`} />
          <Icon name="swords" size={13} />
          <div className="tt-act-title-text">
            <strong>MULTI PK · RONDA {timer.round}</strong>
            <small>
              {state.room} · {activeParticipants.length}{' '}
              {activeParticipants.length === 1 ? 'competidor' : 'competidores'}
              {hiddenCount > 0 ? ` · +${hiddenCount} en reserva` : ''}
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

      {visibleList.length === 0 ? (
        <div className="tt-empty-card">
          <strong>Sin participantes asignados en Multi PK</strong>
          <span>Arrastra competidoras a los puestos de Multi PK para mostrar el marcador.</span>
        </div>
      ) : (
        <>
          <div className="tt-multipk-bar" aria-label="Puntos acumulados en vivo">
            {top6.map((p, idx) => {
              const val = getScore(p)
              const realPct =
                totalShare > 0 ? (val / totalShare) * 100 : 100 / top6.length
              const widthPct = hideTelemetry
                ? 100 / top6.length
                : Math.max(8, realPct)
              return (
                <span
                  key={p.id}
                  className="tt-multipk-seg"
                  style={{
                    width: `${widthPct}%`,
                    background: SEGMENT_COLORS[idx % SEGMENT_COLORS.length],
                  }}
                  title={hideTelemetry ? 'Oculto por Niebla' : `${p.name}: ${val.toLocaleString('es-CO')} pts`}
                >
                  {hideTelemetry ? '?' : `${val.toLocaleString('es-CO')} pts`}
                </span>
              )
            })}
          </div>

          <div
            className="tt-multipk-grid"
            style={{ '--multipk-cols': rowCount } as React.CSSProperties}
          >
            {visibleList.map((p, idx) => {
              const rank = idx + 1
              const score = getScore(p)
              const gainDelta = recentGains[p.id]
              const giftIconUrl = resolveGiftIconUrl(p.gift, state.giftCatalog, p.giftIconUrl)
              const activatedCount = iconActivationCounts[p.id] ?? 0
              const handleLabel = formatOverlayHandle(p.user, hideNames)
              const nameLabel = hideNames ? `Competidor #${rank}` : p.name

              const cardBody = (
                <>
                  <div className="tt-multipk-card-top">
                    <span className={`tt-rank-badge rank-${rank <= 3 ? rank : 'other'}`}>
                      {rank === 1 ? (
                        <Icon name="crown" size={10} />
                      ) : rank <= 3 ? (
                        <Icon name="medal" size={10} />
                      ) : (
                        rank
                      )}
                    </span>

                    <div className="tt-avatar-wrap">
                      <Avatar person={p} size={28} />
                      <span
                        className={`tt-gift-mini ${activatedCount > 0 ? 'is-icon-activated' : ''}`}
                        title={
                          activatedCount > 0
                            ? `${p.gift} · ${activatedCount} ${activatedCount === 1 ? 'donador activado' : 'donadores activados'}`
                            : `Icono activador: ${p.gift}`
                        }
                      >
                        <GiftBadgeIcon name={p.gift} iconUrl={giftIconUrl} size={13} />
                      </span>
                      {activatedCount > 0 && (
                        <span className="tt-trigger-count" title="Donadores activados por este icono">
                          ⚡{activatedCount}
                        </span>
                      )}
                    </div>

                    <div className="tt-identity">
                      <strong className="tt-person-name">
                        <span>{nameLabel}</span>
                        {p.verified && !hideNames && (
                          <em className="tt-verified" title="Cuenta verificada">
                            ✓
                          </em>
                        )}
                      </strong>
                      <span className="tt-person-user">
                        <TikTokLogo size={10} />
                        <span>{handleLabel}</span>
                      </span>
                    </div>
                  </div>

                  <div className="tt-multipk-card-foot">
                    {obsCfg.showWinsMvp ? (
                      <span className="tt-multipk-wins" title="Partidas ganadas">
                        <Icon name="trophy" size={9} /> {p.wins}
                      </span>
                    ) : (
                      <span />
                    )}

                    <div className={`tt-score-value ${hideTelemetry ? 'is-fogged' : ''}`}>
                      {hideTelemetry ? (
                        <span className="tt-fog-score">
                          <Icon name="fog" size={11} />
                          <b>??? pts</b>
                        </span>
                      ) : (
                        <>
                          <b>{score.toLocaleString('es-CO')}</b>
                          <small>pts</small>
                        </>
                      )}
                      {multiplierActive && <span className="tt-flag-mult">x{mech.multiplierFactor}</span>}
                      {frozenActive && <span className="tt-flag-ice">❄</span>}
                    </div>
                  </div>

                  {gainDelta && !hideTelemetry ? (
                    <span className="tt-gain-pop" key={`${p.id}-${gainDelta}`}>
                      +{gainDelta.toLocaleString('es-CO')}
                    </span>
                  ) : null}
                </>
              )

              const cardClass = [
                'tt-multipk-card',
                !hideTelemetry && rank <= 3 ? `podium-${rank}` : '',
                gainDelta && !hideTelemetry ? 'is-scoring' : '',
                onSelectParticipant ? 'is-interactive' : '',
              ]
                .filter(Boolean)
                .join(' ')

              return onSelectParticipant ? (
                <button
                  type="button"
                  key={p.id}
                  className={cardClass}
                  onClick={() => onSelectParticipant(p)}
                  title={`Ajustar puntos de ${p.name} (${handleLabel})`}
                >
                  {cardBody}
                </button>
              ) : (
                <div key={p.id} className={cardClass}>
                  {cardBody}
                </div>
              )
            })}
          </div>
        </>
      )}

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
  )
}

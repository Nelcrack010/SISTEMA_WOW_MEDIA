'use client'

import { useMemo } from 'react'
import { Avatar, GiftBadgeIcon, Icon, TikTokLogo, resolveGiftIconUrl } from '@/components/dashboard/ui'
import {
  LiveOverlayEffectBanners,
  LiveOverlayEffectLayers,
  useScoreGainFlash,
} from '@/components/obs/LiveOverlayEffects'
import {
  computeTopMvp,
  countDonorIconActivationsByParticipant,
  getObsVisibleScore,
} from '@/lib/wowmedia-defaults'
import type { Participant, WowmediaLiveState } from '@/types/wowmedia'

/**
 * Widget vertical transparente de Activaciones para TikTok Live / OBS y vista previa operativa.
 * Muestra usuario (@handle), nombre y puntaje de cada participante en columna vertical,
 * junto a efectos especiales animados por cada estado (Niebla, x2/x3, Congelados y Cierre).
 */
export function ActivationsLiveOverlay({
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
  const obsCfg = state.obsWidgets.Activaciones
  const mech = state.mechanics.Activaciones
  const timer = state.timers.Activaciones
  const cfg = state.configs.Activaciones

  const effectsEnabled = cfg.obsEffectsEnabled && cfg.visualEffectMode !== 'solo_contador'
  const fogActive = obsCfg.enableFogFreeze && mech.fog
  const frozenActive = obsCfg.enableFogFreeze && mech.frozen
  const multiplierActive = mech.multiplierActive
  const hideNames = !operatorMode && !obsCfg.showNames
  const hideTelemetry = fogActive && !operatorMode
  const isCriticalCountdown = false
  const isFinished = timer.status === 'finished'

  // Ocultar en el overlay de Activaciones a quienes fueron eliminadas en Metas (sin darlas de baja)
  const activeParticipants = useMemo(
    () => state.participants.filter((p) => p.active && !p.eliminatedFromGoals),
    [state.participants],
  )

  const getDisplayScore = (p: Participant) => {
    if (operatorMode) return p.score
    return getObsVisibleScore(
      p,
      obsCfg.enableFogFreeze ? mech : { ...mech, frozen: false },
    )
  }

  // Durante Niebla en OBS se mantiene orden estable por ID para no filtrar el ranking real
  const sortedParticipants = useMemo(
    () =>
      [...activeParticipants].sort((a, b) => {
        if (!hideTelemetry) {
          const diff = getDisplayScore(b) - getDisplayScore(a)
          if (diff !== 0) return diff
        }
        return a.id - b.id
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeParticipants, hideTelemetry, mech.frozen, mech.frozenScores, obsCfg.enableFogFreeze, operatorMode],
  )

  const leaderScore = sortedParticipants[0] ? getDisplayScore(sortedParticipants[0]) : 0

  const roomEvents = useMemo(
    () =>
      state.giftEvents.filter(
        (e) => !e.room || e.room.toLowerCase() === state.room.toLowerCase(),
      ),
    [state.giftEvents, state.room],
  )
  const topMvp = useMemo(() => computeTopMvp(roomEvents), [roomEvents])
  const iconActivationCounts = useMemo(
    () => countDonorIconActivationsByParticipant(state.donorIconActivations, state.participants),
    [state.donorIconActivations, state.participants],
  )

  const recentGains = useScoreGainFlash(
    activeParticipants,
    getDisplayScore,
    `${mech.frozen}-${operatorMode}-${Object.keys(mech.frozenScores).length}`,
  )

  const totalCount = sortedParticipants.length
  // Matriz adaptativa: garantiza que TODOS los participantes activos quepan en pantalla
  const matrixCols =
    totalCount <= 8
      ? 1
      : totalCount <= 16
        ? 2
        : totalCount <= 28
          ? 3
          : totalCount <= 42
            ? 4
            : 5
  const isMatrix = matrixCols > 1
  const matrixDensity =
    totalCount <= 8
      ? 'normal'
      : totalCount <= 16
        ? 'compact'
        : totalCount <= 30
          ? 'dense'
          : 'ultra'
  const matrixPreferredWidth =
    matrixCols === 1
      ? 264
      : matrixCols === 2
        ? 460
        : matrixCols === 3
          ? 648
          : matrixCols === 4
            ? 816
            : 960

  const styleClass = `obs-style-${obsCfg.style.toLowerCase()}`
  const scaleFactor = operatorMode
    ? 1
    : isFullscreenObs
      ? obsCfg.scale / 100
      : Math.min(1, obsCfg.scale / 100)

  const stateClasses = [
    'tt-activations-stage',
    isMatrix ? 'is-matrix' : '',
    `density-${matrixDensity}`,
    styleClass,
    effectsEnabled ? 'fx-enabled' : 'fx-minimal',
    fogActive ? 'fx-fog' : '',
    frozenActive ? 'fx-frozen' : '',
    multiplierActive ? 'fx-multiplier' : '',
    isCriticalCountdown ? 'fx-critical' : '',
    isFinished ? 'fx-finished' : '',
    timer.status === 'paused' ? 'fx-paused' : '',
    operatorMode ? 'is-operator-preview' : 'is-obs-transparent',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className={stateClasses}
      style={{
        width: isMatrix ? `${matrixPreferredWidth}px` : undefined,
        maxWidth: isFullscreenObs ? 'calc(100vw - 16px)' : '100%',
        ...(scaleFactor !== 1
          ? {
              transform: `scale(${scaleFactor})`,
              transformOrigin: isFullscreenObs ? 'top center' : 'center center',
            }
          : {}),
      }}
    >
      <LiveOverlayEffectLayers
        effectsEnabled={effectsEnabled}
        fogActive={fogActive}
        frozenActive={frozenActive}
        multiplierActive={multiplierActive}
        isFinished={isFinished}
      />

      {/* Cabecera compacta transparente del overlay vertical (sin reloj en Activaciones) */}
      <header className="tt-act-header">
        <div className="tt-act-title-group">
          <span className={`tt-live-dot status-${timer.status}`} />
          <Icon name="sparkles" size={13} />
          <div className="tt-act-title-text">
            <strong>ACTIVACIONES</strong>
            <small>
              {state.room} · {sortedParticipants.length}{' '}
              {sortedParticipants.length === 1 ? 'participante' : 'participantes'}
            </small>
          </div>
        </div>
      </header>

      <LiveOverlayEffectBanners
        mech={mech}
        timerStatus={timer.status}
        fogActive={fogActive}
        frozenActive={frozenActive}
      />

      {/* Matriz adaptativa de participantes: caben TODOS sin ocultar a nadie */}
      <div
        className={`tt-vertical-list ${isMatrix ? 'tt-matrix-grid' : ''}`}
        style={isMatrix ? ({ '--matrix-cols': matrixCols } as React.CSSProperties) : undefined}
      >
        {sortedParticipants.length === 0 ? (
          <div className="tt-empty-card">
            <strong>Sin participantes activos</strong>
            <span>Habilita cuentas en Participantes para mostrarlas en TikTok Live.</span>
          </div>
        ) : (
          sortedParticipants.map((p, idx) => {
            const rank = idx + 1
            const displayScore = getDisplayScore(p)
            const obsFrozenVal =
              mech.frozen && p.id in mech.frozenScores ? mech.frozenScores[p.id] : p.score
            const isFrozenRow = frozenActive && p.id in mech.frozenScores
            const gainDelta = recentGains[p.id]
            const diffToLeader = Math.max(0, leaderScore - displayScore)
            const giftIconUrl = resolveGiftIconUrl(p.gift, state.giftCatalog, p.giftIconUrl)
            const activatedCount = iconActivationCounts[p.id] ?? 0
            const handleLabel = hideNames
              ? '@oculto'
              : p.user.startsWith('@')
                ? p.user
                : `@${p.user}`
            const nameLabel = hideNames ? `Participante #${rank}` : p.name
            const nameScrollThreshold =
              matrixDensity === 'ultra'
                ? 7
                : matrixDensity === 'dense'
                  ? 9
                  : matrixDensity === 'compact'
                    ? 11
                    : 15
            const userScrollThreshold =
              matrixDensity === 'ultra'
                ? 8
                : matrixDensity === 'dense'
                  ? 10
                  : matrixDensity === 'compact'
                    ? 13
                    : 17
            const shouldScrollName = isMatrix && nameLabel.length > nameScrollThreshold
            const shouldScrollUser = isMatrix && handleLabel.length > userScrollThreshold

            const rowContent = (
              <>
                <span className={`tt-rank-badge rank-${rank <= 3 ? rank : 'other'}`}>
                  {rank === 1 ? (
                    <Icon name="crown" size={11} />
                  ) : rank <= 3 ? (
                    <Icon name="medal" size={10} />
                  ) : (
                    rank
                  )}
                </span>

                <div className="tt-avatar-wrap">
                  <Avatar person={p} size={matrixDensity === 'ultra' ? 24 : matrixDensity === 'dense' ? 26 : 30} />
                </div>

                <div className="tt-identity">
                  <strong className="tt-person-name">
                    <span
                      className={`tt-marquee-clip ${shouldScrollName && nameLabel.length > 6 ? 'is-scrolling' : ''}`}
                    >
                      <span
                        className="tt-marquee-text"
                        style={
                          shouldScrollName && nameLabel.length > 6
                            ? ({
                                '--marquee-dur': `${Math.max(4.5, Math.min(11, nameLabel.length * 0.38))}s`,
                                '--marquee-shift': `-${Math.min(72, Math.max(22, (nameLabel.length - 5) * 6))}px`,
                              } as React.CSSProperties)
                            : undefined
                        }
                      >
                        {nameLabel}
                      </span>
                    </span>
                    {p.verified && !hideNames && (
                      <em className="tt-verified" title="Cuenta verificada">
                        ✓
                      </em>
                    )}
                    {isFinished && rank === 1 && <em className="tt-winner-tag">GANADORA</em>}
                  </strong>
                  <span className="tt-person-user">
                    <TikTokLogo size={11} />
                    <span
                      className={`tt-marquee-clip ${shouldScrollUser ? 'is-scrolling' : ''}`}
                    >
                      <span
                        className="tt-marquee-text"
                        style={
                          shouldScrollUser
                            ? ({
                                '--marquee-dur': `${Math.max(5.2, Math.min(12, handleLabel.length * 0.36))}s`,
                                '--marquee-shift': `-${Math.min(78, Math.max(20, (handleLabel.length - 7) * 5.2))}px`,
                              } as React.CSSProperties)
                            : undefined
                        }
                      >
                        {handleLabel}
                      </span>
                    </span>
                  </span>
                  {operatorMode && (
                    <small className="tt-operator-hint">
                      {rank === 1
                        ? 'Líder actual'
                        : `a ${diffToLeader.toLocaleString('es-CO')} pts de #1`}
                      {fogActive ? ' · OBS oculto (???)' : ''}
                      {isFrozenRow ? ` · OBS fijo: ${obsFrozenVal.toLocaleString('es-CO')}` : ''}
                    </small>
                  )}
                </div>

                <div
                  className={`tt-act-trigger-badge ${activatedCount > 0 ? 'is-activated' : ''}`}
                  title={
                    activatedCount > 0
                      ? `${p.gift} · ${activatedCount} ${activatedCount === 1 ? 'donador activado' : 'donadores activados'}`
                      : `Icono activador: ${p.gift}`
                  }
                >
                  <GiftBadgeIcon
                    name={p.gift}
                    iconUrl={giftIconUrl}
                    size={matrixDensity === 'ultra' ? 16 : matrixDensity === 'dense' ? 19 : 22}
                  />
                  {activatedCount > 0 && (
                    <em className="tt-trigger-badge-count">⚡{activatedCount}</em>
                  )}
                </div>

                <div className="tt-score-col">
                  <div className={`tt-score-value ${fogActive && !operatorMode ? 'is-fogged' : ''}`}>
                    {fogActive && !operatorMode ? (
                      <span className="tt-fog-score">
                        <Icon name="fog" size={12} />
                        <b>??? pts</b>
                      </span>
                    ) : (
                      <b>{displayScore.toLocaleString('es-CO')}</b>
                    )}
                    {!(fogActive && !operatorMode) && <small>pts</small>}
                  </div>
                  <div className="tt-score-flags">
                    {multiplierActive && (
                      <span className="tt-flag-mult">x{mech.multiplierFactor}</span>
                    )}
                    {frozenActive && <span className="tt-flag-ice">❄</span>}
                    {fogActive && operatorMode && <span className="tt-flag-fog">NIEBLA</span>}
                  </div>
                </div>

                {gainDelta && !hideTelemetry ? (
                  <span className="tt-gain-pop" key={`${p.id}-${gainDelta}`}>
                    +{gainDelta.toLocaleString('es-CO')}
                  </span>
                ) : null}
              </>
            )

            const rowClass = [
              'tt-vertical-row',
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
                className={rowClass}
                onClick={() => onSelectParticipant(p)}
                title={`Ajustar puntaje de ${p.name} (${handleLabel})`}
              >
                {rowContent}
              </button>
            ) : (
              <div key={p.id} className={rowClass}>
                {rowContent}
              </div>
            )
          })
        )}
      </div>

      {/* Pie opcional con MVP de la sala */}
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

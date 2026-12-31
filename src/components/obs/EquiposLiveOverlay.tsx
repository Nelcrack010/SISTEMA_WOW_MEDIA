'use client'

import { useMemo } from 'react'
import { Avatar, GiftBadgeIcon, Icon, resolveGiftIconUrl } from '@/components/dashboard/ui'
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
  getTeamNames,
} from '@/lib/wowmedia-defaults'
import type { Participant, TeamId, WowmediaLiveState } from '@/types/wowmedia'

const TEAM_COLORS: Record<TeamId, string> = {
  rosa: '#fe2c55',
  azul: '#25f4ee',
  morado: '#a855f7',
}

/**
 * Overlay transparente de Equipos para TikTok LIVE Studio / OBS.
 * Muestra barra comparativa de equipos, columnas por equipo con sus miembros,
 * puntajes individuales y totales en tiempo real.
 */
export function EquiposLiveOverlay({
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
  const obsCfg = state.obsWidgets.Equipos
  const mech = state.mechanics.Equipos
  const timer = state.timers.Equipos
  const cfg = state.configs.Equipos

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

  const getScore = (p: Participant) =>
    getOverlayDisplayScore(state, 'Equipos', p, obsCfg, mech, operatorMode)

  const recentGains = useScoreGainFlash(
    activeParticipants,
    getScore,
    `${mech.frozen}-${operatorMode}-${Object.keys(mech.frozenScores).length}`,
  )

  const teamNames = getTeamNames(cfg)
  const teamIds: TeamId[] = (['rosa', 'azul', 'morado'] as TeamId[]).slice(0, cfg.teamCount)
  const teams = useMemo(() => {
    const built = teamIds.map((id) => {
      const members = activeParticipants
        .filter((p) => p.teamId === id)
        .sort((a, b) => getScore(b) - getScore(a))
      const score = members.reduce((sum, p) => sum + getScore(p), 0)
      const wins = members.reduce((sum, p) => sum + p.wins, 0)
      return { id, label: teamNames[id], color: TEAM_COLORS[id], members, score, wins }
    })
    return built
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeParticipants, cfg.teamCount, cfg.teamNames, state.eventScores, mech.frozen, mech.frozenScores, obsCfg.enableFogFreeze, operatorMode])

  const grandTotal = teams.reduce((sum, t) => sum + t.score, 0)
  const maxTeamScore = Math.max(0, ...teams.map((t) => t.score))
  const leadingTeams = teams.filter((t) => t.score === maxTeamScore && maxTeamScore > 0)
  const leaderTeamId = leadingTeams.length === 1 ? leadingTeams[0].id : null

  const roomEvents = useMemo(
    () => filterRoomGiftEvents(state.giftEvents, state.room),
    [state.giftEvents, state.room],
  )
  const topMvp = useMemo(() => computeTopMvp(roomEvents), [roomEvents])
  const iconActivationCounts = useMemo(
    () => countDonorIconActivationsByParticipant(state.donorIconActivations, activeParticipants),
    [state.donorIconActivations, activeParticipants],
  )

  const stateClasses = buildOverlayStageClasses({
    variantClass: `tt-teams-stage cols-${cfg.teamCount}`,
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
        isFinished={isFinished}
      />

      <header className="tt-act-header">
        <div className="tt-act-title-group">
          <span className={`tt-live-dot status-${timer.status}`} />
          <Icon name="shield" size={13} />
          <div className="tt-act-title-text">
            <strong>EQUIPOS · RONDA {timer.round}</strong>
            <small>
              {state.room} · {cfg.teamCount} equipos en batalla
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

      <div className="tt-teams-bar">
        {teams.map((team) => {
          const pct = hideTelemetry
            ? Math.round(100 / teams.length)
            : grandTotal > 0
              ? Math.max(12, Math.round((team.score / grandTotal) * 100))
              : Math.round(100 / teams.length)
          return (
            <span
              key={team.id}
              className={`tt-teams-seg team-${team.id}`}
              style={{ width: `${pct}%` }}
            >
              {team.label.replace(/^Equipo\s+/i, '') || team.label} · {hideTelemetry ? '?%' : `${pct}%`}
            </span>
          )
        })}
      </div>

      <div className="tt-teams-grid" style={{ gridTemplateColumns: `repeat(${teams.length}, minmax(0, 1fr))` }}>
        {teams.map((team) => {
          const isLeader = !hideTelemetry && leaderTeamId === team.id
          return (
            <section
              key={team.id}
              className={`tt-team-col team-${team.id} ${isLeader ? 'is-leader' : ''}`}
            >
              <header className="tt-team-col-head">
                <div>
                  <strong>
                    <Icon name={isLeader ? 'crown' : 'shield'} size={10} />
                    {team.label.replace(/^Equipo\s+/i, '') || team.label}
                  </strong>
                  {obsCfg.showWinsMvp && <small>{team.wins}w</small>}
                </div>
                <b className={hideTelemetry ? 'is-fogged' : ''}>
                  {hideTelemetry ? '???' : team.score.toLocaleString('es-CO')}
                </b>
              </header>

              <div className="tt-team-members">
                {team.members.length === 0 ? (
                  <span className="tt-team-empty">Sin miembros</span>
                ) : (
                  team.members.slice(0, 6).map((p, idx) => {
                    const score = getScore(p)
                    const gainDelta = recentGains[p.id]
                    const giftIconUrl = resolveGiftIconUrl(p.gift, state.giftCatalog, p.giftIconUrl)
                    const activatedCount = iconActivationCounts[p.id] ?? 0
                    const handleLabel = formatOverlayHandle(p.user, hideNames)
                    const nameLabel = hideNames ? `Miembro ${idx + 1}` : p.name

                    const inner = (
                      <>
                        <div className="tt-team-member-avatar">
                          <Avatar person={p} size={28} />
                        </div>
                        <div className="tt-team-member-info">
                          <strong>{nameLabel}</strong>
                          <small>{handleLabel}</small>
                        </div>
                        <div
                          className={`tt-trigger-badge team-${team.id} ${activatedCount > 0 ? 'is-activated' : ''}`}
                          title={
                            activatedCount > 0
                              ? `Icono activador: ${p.gift} · ${activatedCount} activado(s)`
                              : `Envía ${p.gift} para activar a ${p.name}`
                          }
                        >
                          <GiftBadgeIcon name={p.gift} iconUrl={giftIconUrl} size={22} />
                          {activatedCount > 0 && (
                            <em className="tt-trigger-badge-count">⚡{activatedCount}</em>
                          )}
                        </div>
                        <span className="tt-team-member-score">
                          {hideTelemetry ? '???' : score.toLocaleString('es-CO')}
                        </span>
                        {gainDelta ? (
                          <span className="tt-gain-pop is-compact" key={`${p.id}-${gainDelta}`}>
                            +{gainDelta.toLocaleString('es-CO')}
                          </span>
                        ) : null}
                      </>
                    )

                    return onSelectParticipant ? (
                      <button
                        type="button"
                        key={p.id}
                        className={`tt-team-member-row has-trigger-badge is-interactive ${gainDelta ? 'is-scoring' : ''}`}
                        onClick={() => onSelectParticipant(p)}
                        title={`Ajustar puntos de ${p.name}`}
                      >
                        {inner}
                      </button>
                    ) : (
                      <div
                        key={p.id}
                        className={`tt-team-member-row has-trigger-badge ${gainDelta ? 'is-scoring' : ''}`}
                      >
                        {inner}
                      </div>
                    )
                  })
                )}
              </div>
            </section>
          )
        })}
      </div>

      {obsCfg.showWinsMvp && (
        <footer className="tt-act-footer">
          <Icon name="crown" size={11} />
          <span>
            {isFinished && leaderTeamId ? (
              <>
                GANADOR: <strong>{teamNames[leaderTeamId]}</strong> · MVP:{' '}
                <strong>{topMvp.donor}</strong>
              </>
            ) : (
              <>
                TOP MVP: <strong>{topMvp.donor}</strong> · {topMvp.points.toLocaleString('es-CO')} pts
              </>
            )}
          </span>
        </footer>
      )}
    </div>
  )
}

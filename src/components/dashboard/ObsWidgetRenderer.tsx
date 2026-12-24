'use client'

import {
  computeGoalProgress,
  computeTopMvp,
  computeVsMetrics,
  formatClock,
  getObsVisibleScore,
} from '@/lib/wowmedia-defaults'
import type { EventName, Participant, TeamId, WowmediaLiveState } from '@/types/wowmedia'
import { Avatar, Icon, WidgetPerson } from './ui'

/**
 * Renderiza el widget OBS de cualquiera de las 6 dinámicas con datos reales,
 * respetando escala, estilo visual, niebla y marcador congelado.
 */
export function ObsWidgetRenderer({
  event,
  state,
  isFullscreenObs = false,
}: {
  event: EventName
  state: WowmediaLiveState
  isFullscreenObs?: boolean
}) {
  const obsCfg = state.obsWidgets[event]
  const mech = state.mechanics[event]
  const timer = state.timers[event]
  const cfg = state.configs[event]
  const active = state.participants.filter((p) => p.active)

  const fogActive = obsCfg.enableFogFreeze && mech.fog
  const frozenActive = obsCfg.enableFogFreeze && mech.frozen
  const hideNames = !obsCfg.showNames

  const getScore = (p: Participant) => getObsVisibleScore(p, obsCfg.enableFogFreeze ? mech : { ...mech, frozen: false })

  const styleClass = `obs-style-${obsCfg.style.toLowerCase()}`
  const scaleTransform = isFullscreenObs
    ? { transform: `scale(${obsCfg.scale / 100})`, transformOrigin: 'center center' }
    : { transform: `scale(${Math.min(1, obsCfg.scale / 100)})`, transformOrigin: 'center center' }

  const topMvp = computeTopMvp(state.giftEvents)

  const statusTags = (
    <span className="obs-status-badges">
      {fogActive && <em className="obs-badge fog">NIEBLA ACTIVA</em>}
      {frozenActive && <em className="obs-badge freeze">CONGELADOS</em>}
      {mech.multiplierActive && <em className="obs-badge mult">x{mech.multiplierFactor} · {mech.multiplierSecondsLeft}s</em>}
    </span>
  )

  if (event === 'VS') {
    const leftPerson = active.find((p) => p.id === state.vs.leftParticipantId) ?? active[0]
    const rightPerson =
      active.find((p) => p.id === state.vs.rightParticipantId && p.id !== leftPerson?.id) ??
      active.find((p) => p.id !== leftPerson?.id) ??
      active[1] ??
      leftPerson

    if (!leftPerson || !rightPerson) {
      return <div className={`obs-mini empty ${styleClass}`}>Agrega al menos 2 participantes activos para VS.</div>
    }

    const leftScore = getScore(leftPerson)
    const rightScore = getScore(rightPerson)
    const vsMetrics = computeVsMetrics(leftScore, rightScore)

    return (
      <div className={`obs-mini versus ${styleClass}`} style={scaleTransform}>
        <div className="obs-vs-col">
          <WidgetPerson
            person={leftPerson}
            rank={vsMetrics.leader === 'left' ? 1 : 2}
            hideScore={fogActive}
            hideName={hideNames}
            displayScore={leftScore}
            giftCatalog={state.giftCatalog}
          />
          {obsCfg.showWinsMvp && (
            <small className="obs-wins-pill">
              {leftPerson.wins} {leftPerson.wins === 1 ? 'win' : 'wins'} ·{' '}
              {Math.floor(leftPerson.wins / Math.max(1, cfg.extraLifeWinsThreshold))} vida extra
            </small>
          )}
        </div>

        <div className="obs-vs-center">
          <span className="obs-timer-pill">{formatClock(timer.remainingSeconds)}</span>
          <strong>VS</strong>
          <span>
            {fogActive ? '??% · ??%' : `${vsMetrics.leftPercent}% · ${vsMetrics.rightPercent}%`}
          </span>
          <small>
            {fogActive
              ? 'Puntos ocultos por Niebla'
              : vsMetrics.diff === 0
                ? 'Empate en vivo'
                : `Diferencia · ${vsMetrics.diff.toLocaleString('es-CO')} pts`}
          </small>
          <div className="obs-mini-split">
            <span style={{ width: `${fogActive ? 50 : vsMetrics.leftPercent}%` }} />
          </div>
          {statusTags}
        </div>

        <div className="obs-vs-col">
          <WidgetPerson
            person={rightPerson}
            rank={vsMetrics.leader === 'right' ? 1 : 2}
            hideScore={fogActive}
            hideName={hideNames}
            displayScore={rightScore}
            giftCatalog={state.giftCatalog}
          />
          {obsCfg.showWinsMvp && (
            <small className="obs-wins-pill">
              {rightPerson.wins} {rightPerson.wins === 1 ? 'win' : 'wins'} ·{' '}
              {Math.floor(rightPerson.wins / Math.max(1, cfg.extraLifeWinsThreshold))} vida extra
            </small>
          )}
        </div>
      </div>
    )
  }

  if (event === 'Metas') {
    const rep = active.find((p) => p.id === state.goals.representativeId) ?? active[0]
    const repScore = rep ? getScore(rep) : 0
    const goalInfo = computeGoalProgress(
      repScore,
      state.goals.mode,
      state.goals.libreTarget,
      cfg.scenarioLevels,
      state.goals.scenarioLevel,
    )

    return (
      <div className={`obs-mini goal ${styleClass}`} style={scaleTransform}>
        <div className="obs-goal-head">
          <span>
            {goalInfo.label} · {formatClock(timer.remainingSeconds)}
          </span>
          {statusTags}
        </div>
        <strong>
          {fogActive
            ? `??? / ${goalInfo.target.toLocaleString('es-CO')} pts`
            : `${repScore.toLocaleString('es-CO')} / ${goalInfo.target.toLocaleString('es-CO')} pts`}
        </strong>
        <div>
          <i style={{ width: `${fogActive ? 50 : goalInfo.percent}%` }} />
        </div>
        <div className="obs-goal-foot">
          {obsCfg.showWinsMvp && (
            <small>
              TOP MVP · {topMvp.donor} ({topMvp.points.toLocaleString('es-CO')} pts)
            </small>
          )}
          <b>{goalInfo.completed ? 'META COMPLETADA · WIN' : goalInfo.nextLabel}</b>
        </div>
      </div>
    )
  }

  if (event === 'Papa Quemada') {
    const playable = active.filter((p) => p.potatoStatus !== 'eliminado')
    const currentPlayer =
      playable.find((p) => p.id === state.potato.currentTurnParticipantId) ?? playable[0]
    const champion = state.potato.championParticipantId
      ? state.participants.find((p) => p.id === state.potato.championParticipantId)
      : null

    return (
      <div className={`obs-mini potato ${styleClass}`} style={scaleTransform}>
        <div className="obs-goal-head">
          <span>
            RONDA {state.potato.currentRound} · {formatClock(timer.remainingSeconds)}
          </span>
          {statusTags}
        </div>
        {champion ? (
          <>
            <strong>Campeón/a: {hideNames ? 'Ganador/a' : champion.name}</strong>
            <div className="obs-potato-avatars">
              <Avatar person={champion} size={58} />
            </div>
            {obsCfg.showWinsMvp && (
              <small>
                MVP: {topMvp.donor} ({topMvp.points.toLocaleString('es-CO')} pts)
              </small>
            )}
          </>
        ) : (
          <>
            <strong>
              Turno de {currentPlayer ? (hideNames ? 'Participante' : currentPlayer.name) : '—'}
            </strong>
            <div className="obs-potato-avatars">
              {active.slice(0, 6).map((x) => {
                const isCurrent = currentPlayer?.id === x.id
                return (
                  <div key={x.id} className={isCurrent ? 'obs-potato-current' : ''}>
                    <Avatar person={x} size={isCurrent ? 48 : 36} />
                  </div>
                )
              })}
            </div>
            <small>
              Meta {fogActive ? '??' : state.potato.turnScore} / {state.potato.roundGoal} pts · MVP al finalizar
            </small>
          </>
        )}
      </div>
    )
  }

  if (event === 'Equipos') {
    const teamDefs: Array<{ id: TeamId; label: string; color: string }> = [
      { id: 'rosa', label: 'Rosa', color: '#db2777' },
      { id: 'azul', label: 'Azul', color: '#2563eb' },
      { id: 'morado', label: 'Morado', color: '#7c3aed' },
    ].slice(0, cfg.teamCount) as Array<{ id: TeamId; label: string; color: string }>

    const teamTotals = teamDefs.map((t) => {
      const members = active.filter((p) => p.teamId === t.id)
      const score = members.reduce((sum, p) => sum + getScore(p), 0)
      const wins = members.reduce((sum, p) => sum + p.wins, 0)
      return { ...t, members, score, wins }
    })
    const grandTotal = teamTotals.reduce((s, t) => s + t.score, 0)

    return (
      <div className={`obs-mini people ${styleClass}`} style={scaleTransform}>
        <div className="obs-goal-head">
          <span>EQUIPOS · {formatClock(timer.remainingSeconds)}</span>
          {statusTags}
        </div>
        <div className="obs-team-bars">
          {teamTotals.map((team) => {
            const pct = grandTotal > 0 ? Math.round((team.score / grandTotal) * 100) : Math.round(100 / teamTotals.length)
            return (
              <div key={team.id} className="obs-team-pill" style={{ borderColor: team.color }}>
                <strong style={{ color: team.color }}>{team.label}</strong>
                <span>{fogActive ? '??? pts' : `${team.score.toLocaleString('es-CO')} pts`}</span>
                {obsCfg.showWinsMvp && (
                  <small>
                    {pct}% · {team.wins} wins
                  </small>
                )}
              </div>
            )
          })}
        </div>
        <div>
          {active.slice(0, 6).map((x, i) => (
            <WidgetPerson
              key={x.id}
              person={x}
              rank={i + 1}
              hideScore={fogActive}
              hideName={hideNames}
              displayScore={getScore(x)}
              giftCatalog={state.giftCatalog}
            />
          ))}
        </div>
      </div>
    )
  }

  // Activaciones y Multi PK
  const sorted = [...active].sort((a, b) => getScore(b) - getScore(a))
  const visibleList = sorted.slice(0, event === 'Activaciones' ? 4 : 6)
  const totalMulti = visibleList.reduce((acc, p) => acc + getScore(p), 0)

  return (
    <div className={`obs-mini people ${styleClass}`} style={scaleTransform}>
      <div className="obs-goal-head">
        <span>
          {event.toUpperCase()} · {event === 'Multi PK' ? `RONDA ${timer.round} · ` : ''}
          {formatClock(timer.remainingSeconds)}
        </span>
        {statusTags}
      </div>
      <div>
        {visibleList.map((x, i) => (
          <WidgetPerson
            key={x.id}
            person={x}
            rank={i + 1}
            hideScore={fogActive}
            hideName={hideNames}
            displayScore={getScore(x)}
            giftCatalog={state.giftCatalog}
          />
        ))}
      </div>
      {event === 'Multi PK' && visibleList.length > 0 && (
        <div className="segmented-score obs-mini-segmented">
          {visibleList.map((p, i) => {
            const val = getScore(p)
            const widthPct =
              totalMulti > 0 ? Math.max(8, (val / totalMulti) * 100) : 100 / visibleList.length
            return (
              <span key={p.id} className={`segment-${i % 6}`} style={{ width: `${widthPct}%` }}>
                {fogActive ? '?' : `${Math.round(widthPct)}%`}
              </span>
            )
          })}
        </div>
      )}
      <small>
        {event === 'Multi PK'
          ? `Estilo ${obsCfg.style} · Multiplicador x${mech.multiplierFactor}`
          : 'Regalos y puntaje sincronizados en tiempo real'}
      </small>
    </div>
  )
}

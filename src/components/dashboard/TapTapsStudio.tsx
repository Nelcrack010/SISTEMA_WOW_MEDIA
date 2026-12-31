'use client'

import { useCallback, useEffect, useState } from 'react'
import { EXTRA_OBS_SLUGS } from '@/lib/wowmedia-defaults'
import type { ExtrasState } from '@/types/wowmedia'
import type { ConnectorStatus, TikTokLikerEntry } from './TikTokConnector'
import { Button, Icon, ObsUrl } from './ui'

function LikerAvatar({ entry, size = 34 }: { entry: TikTokLikerEntry; size?: number }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [entry.avatarUrl])
  const showImg = Boolean(entry.avatarUrl && !failed)
  const initials = (entry.displayName || entry.username || '?')
    .replace(/^@+/, '')
    .slice(0, 2)
    .toUpperCase()
  return (
    <span
      className="taptap-liker-avatar"
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.36)) }}
    >
      {showImg ? (
        <img
          src={entry.avatarUrl}
          alt={entry.displayName || entry.username}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        initials
      )}
    </span>
  )
}

/**
 * Apartado de Tap-Taps conectado en vivo a TikTok:
 * - Permite elegir entre likes de esta sesión o total acumulado real de la sala TikTok.
 * - Muestra en tiempo real el #1 líder y el Top 25 de usuarios que más tap-taps dan.
 * - Reinicia el contador y el ranking limpiamente sin desconectar el LIVE ni dejar offsets negativos.
 */
export function TapTapsStudio({
  extras,
  onUpdateExtras,
}: {
  extras: ExtrasState
  onUpdateExtras: (patch: Partial<ExtrasState>) => void
}) {
  const [liveLikes, setLiveLikes] = useState(0)
  const [roomTotalLikes, setRoomTotalLikes] = useState(0)
  const [topLikers, setTopLikers] = useState<TikTokLikerEntry[]>([])
  const [uniqueLikersCount, setUniqueLikersCount] = useState(0)
  const [liveConnected, setLiveConnected] = useState(false)
  const [connectedUser, setConnectedUser] = useState('')
  const [connectedRoomId, setConnectedRoomId] = useState('')
  const [listenerVersion, setListenerVersion] = useState(0)
  const [resetting, setResetting] = useState(false)
  const [reconnecting, setReconnecting] = useState(false)
  const [tapTargetInput, setTapTargetInput] = useState(String(extras.tapTapTarget))

  useEffect(() => {
    setTapTargetInput(String(extras.tapTapTarget))
  }, [extras.tapTapTarget])

  const fetchLikes = useCallback(async () => {
    try {
      const res = await fetch('/api/wowmedia/tiktok', { cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as { tiktok?: ConnectorStatus }
      const tk = data.tiktok
      if (!tk) return
      setLiveConnected(tk.status === 'connected')
      setConnectedUser(tk.username || '')
      setConnectedRoomId(tk.roomId || '')
      setLiveLikes(Number(tk.likesReceived ?? 0) || 0)
      setRoomTotalLikes(Number(tk.roomTotalLikes ?? 0) || 0)
      setTopLikers(Array.isArray(tk.topLikers) ? tk.topLikers : [])
      setUniqueLikersCount(Number(tk.uniqueLikersCount ?? 0) || 0)
      setListenerVersion(Number(tk.listenerVersion ?? 0) || 0)
    } catch {
      // Ignorar errores momentáneos
    }
  }, [])

  useEffect(() => {
    void fetchLikes()
    const id = window.setInterval(fetchLikes, 1500)
    return () => window.clearInterval(id)
  }, [fetchLikes])

  const source = extras.tapTapSource ?? 'session'
  const baseLikes = source === 'room_total' && roomTotalLikes > 0 ? roomTotalLikes : liveLikes
  const totalTapTaps = Math.max(0, baseLikes + extras.tapTapManualOffset)
  const target = Math.max(100, extras.tapTapTarget)
  const tapPct = Math.min(100, Math.round((totalTapTaps / target) * 100))
  const tapGoalReached = totalTapTaps >= target
  const leader = topLikers[0] ?? null
  const leaderLikes = Math.max(1, leader?.likes ?? 1)
  const sessionLikesSum = Math.max(1, liveLikes)
  const hasNegativeOffset = extras.tapTapManualOffset < 0
  const needsReconnectUpgrade = liveConnected && Boolean(connectedUser) && listenerVersion < 3

  async function handleReconnectLive() {
    if (!connectedUser || reconnecting) return
    setReconnecting(true)
    try {
      await fetch('/api/wowmedia/tiktok', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'connect',
          username: connectedUser,
          ...(connectedRoomId ? { roomId: connectedRoomId } : {}),
        }),
      })
      window.setTimeout(() => void fetchLikes(), 1800)
    } finally {
      window.setTimeout(() => setReconnecting(false), 2500)
    }
  }

  async function handleResetAll() {
    setResetting(true)
    try {
      await fetch('/api/wowmedia/tiktok', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resetLikes' }),
      })
      onUpdateExtras({ tapTapManualOffset: 0 })
      setLiveLikes(0)
      setTopLikers([])
      setUniqueLikersCount(0)
      await fetchLikes()
    } catch {
      // Si falla la red local, al menos limpiar el ajuste manual
      onUpdateExtras({ tapTapManualOffset: 0 })
    } finally {
      setResetting(false)
    }
  }

  return (
    <div className="extras-section-stack">
      <ObsUrl slug={EXTRA_OBS_SLUGS['tap-taps']} label="Tap-Taps en vivo" />

      {needsReconnectUpgrade && (
        <div className="taptap-warning-bar is-upgrade" role="alert">
          <Icon name="warning" size={16} />
          <span>
            La conexión actual con <strong>@{connectedUser}</strong> se abrió antes de la
            actualización de Tap-Taps. Actualízala una sola vez para leer los likes reales y
            registrar a los usuarios del ranking.
          </span>
          <Button
            tone="primary"
            icon="rotate"
            disabled={reconnecting}
            onClick={() => void handleReconnectLive()}
          >
            {reconnecting ? 'Actualizando…' : 'Actualizar conexión ahora'}
          </Button>
        </div>
      )}

      <div className="taptap-studio-grid">
        {/* Panel 1: Meta y control de Tap-Taps */}
        <section className={`panel extras-card taptap-card ${tapGoalReached ? 'is-won' : ''}`}>
          <div className="panel-head">
            <div>
              <h2>Cuadro de Tap-Taps</h2>
              <p>
                {liveConnected
                  ? `Conectado a @${connectedUser} · ${liveLikes.toLocaleString('es-CO')} en sesión`
                  : 'Conecta el LIVE para contar automáticamente los likes reales'}
                {roomTotalLikes > 0
                  ? ` · Sala TikTok: ${roomTotalLikes.toLocaleString('es-CO')}`
                  : ''}
              </p>
            </div>
            <span
              className={`goal-status-chip ${
                tapGoalReached ? 'is-won' : liveConnected ? 'is-collecting' : 'is-waiting'
              }`}
            >
              {tapGoalReached ? '¡Meta cumplida!' : liveConnected ? 'En vivo' : 'Manual'}
            </span>
          </div>

          <div className="taptap-source-bar">
            <span className="roulette-block-label">Conteo de la barra</span>
            <div className="extras-mode-pills">
              <button
                type="button"
                className={source === 'session' ? 'active' : ''}
                onClick={() => onUpdateExtras({ tapTapSource: 'session' })}
              >
                Esta sesión ({liveLikes.toLocaleString('es-CO')})
              </button>
              <button
                type="button"
                className={source === 'room_total' ? 'active' : ''}
                onClick={() => onUpdateExtras({ tapTapSource: 'room_total' })}
              >
                Total de la sala ({roomTotalLikes.toLocaleString('es-CO')})
              </button>
            </div>
          </div>

          <div className="taptap-counter-box">
            <strong>{totalTapTaps.toLocaleString('es-CO')}</strong>
            <span>
              / {target.toLocaleString('es-CO')} tap-taps ({tapPct}%)
            </span>
          </div>

          <div className={`thick-progress ${tapGoalReached ? 'is-won' : ''}`}>
            <span style={{ width: `${tapPct}%` }} />
          </div>

          {hasNegativeOffset && (
            <div className="taptap-warning-bar">
              <Icon name="warning" size={14} />
              <span>
                Hay un ajuste manual de{' '}
                <strong>{extras.tapTapManualOffset.toLocaleString('es-CO')}</strong> que puede
                dejar el contador en 0.
              </span>
              <button
                type="button"
                onClick={() => onUpdateExtras({ tapTapManualOffset: 0 })}
              >
                Quitar ajuste
              </button>
            </div>
          )}

          <label className="extras-field">
            <span>Premio o reto al llegar</span>
            <input
              value={extras.tapTapReward}
              onChange={(e) => onUpdateExtras({ tapTapReward: e.target.value })}
              placeholder="Ej. Baile grupal o doble puntos"
            />
          </label>

          <div className="taptap-presets">
            {[1000, 5000, 10000, 25000, 50000, 100000].map((val) => (
              <button
                type="button"
                key={val}
                className={extras.tapTapTarget === val ? 'active' : ''}
                onClick={() => onUpdateExtras({ tapTapTarget: val })}
              >
                {val / 1000}k
              </button>
            ))}
          </div>

          <div className="taptap-custom-row">
            <input
              type="number"
              min={100}
              value={tapTargetInput}
              onChange={(e) => setTapTargetInput(e.target.value)}
              aria-label="Meta manual de tap-taps"
            />
            <Button
              onClick={() =>
                onUpdateExtras({
                  tapTapTarget: Math.max(100, Number(tapTargetInput) || 10000),
                })
              }
            >
              Fijar meta
            </Button>
          </div>

          <label className="extras-checkbox">
            <input
              type="checkbox"
              checked={extras.tapTapShowTopUsers !== false}
              onChange={(e) => onUpdateExtras({ tapTapShowTopUsers: e.target.checked })}
            />
            <span>Mostrar Top 3 de usuarios en el enlace en vivo</span>
          </label>

          <div className="taptap-quick-btns">
            <button
              type="button"
              onClick={() =>
                onUpdateExtras({ tapTapManualOffset: extras.tapTapManualOffset - 100 })
              }
            >
              −100
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateExtras({ tapTapManualOffset: extras.tapTapManualOffset + 100 })
              }
            >
              +100
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateExtras({ tapTapManualOffset: extras.tapTapManualOffset + 500 })
              }
            >
              +500
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateExtras({ tapTapManualOffset: extras.tapTapManualOffset + 1000 })
              }
            >
              +1k
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateExtras({ tapTapManualOffset: extras.tapTapManualOffset + 5000 })
              }
            >
              +5k
            </button>
            <button
              type="button"
              className="is-reset"
              disabled={resetting}
              onClick={() => void handleResetAll()}
              title="Reinicia el contador y el ranking de usuarios sin desconectar el LIVE"
            >
              {resetting ? '…' : 'Reiniciar'}
            </button>
          </div>
          {extras.tapTapManualOffset !== 0 && (
            <small className="taptap-offset-note">
              Ajuste manual activo:{' '}
              {extras.tapTapManualOffset > 0
                ? `+${extras.tapTapManualOffset.toLocaleString('es-CO')}`
                : extras.tapTapManualOffset.toLocaleString('es-CO')}
            </small>
          )}
        </section>

        {/* Panel 2: Ranking de usuarios dando más Tap-Taps */}
        <section className="panel extras-card taptap-ranking-panel">
          <div className="panel-head">
            <div>
              <h2>Top Tap-Tappers en vivo</h2>
              <p>
                {uniqueLikersCount > 0
                  ? `${uniqueLikersCount.toLocaleString('es-CO')} ${
                      uniqueLikersCount === 1 ? 'persona dando' : 'personas dando'
                    } tap-taps en esta sesión`
                  : 'Registrando quién envía más corazones durante el LIVE'}
              </p>
            </div>
            <Button
              icon="rotate"
              disabled={resetting || (topLikers.length === 0 && liveLikes === 0)}
              onClick={() => void handleResetAll()}
            >
              Limpiar
            </Button>
          </div>

          {leader ? (
            <div className="taptap-leader-card">
              <span className="taptap-crown-badge">
                <Icon name="crown" size={14} /> #1
              </span>
              <LikerAvatar entry={leader} size={48} />
              <div className="taptap-leader-copy">
                <strong>{leader.displayName || leader.username}</strong>
                <small>@{leader.username}</small>
              </div>
              <div className="taptap-leader-score">
                <b>{leader.likes.toLocaleString('es-CO')}</b>
                <span>tap-taps</span>
              </div>
            </div>
          ) : (
            <div className="taptap-empty-rank">
              <Icon name="heart" size={24} />
              <strong>Esperando tap-taps…</strong>
              <p>
                {liveConnected
                  ? 'Apenas los espectadores toquen la pantalla aparecerá aquí el ranking. Si ya estabas conectado antes de actualizar, pulsa Desconectar y Conectar una vez.'
                  : 'Conecta una transmisión en vivo de TikTok para ver qué usuario lidera los tap-taps.'}
              </p>
            </div>
          )}

          {topLikers.length > 0 && (
            <ol className="taptap-rank-list">
              {topLikers.map((entry, idx) => {
                const pctOfLeader = Math.max(4, Math.round((entry.likes / leaderLikes) * 100))
                const pctOfSession = Math.min(
                  100,
                  Math.round((entry.likes / sessionLikesSum) * 100),
                )
                return (
                  <li
                    key={entry.username}
                    className={`taptap-rank-row ${idx < 3 ? `is-top-${idx + 1}` : ''}`}
                  >
                    <span className="taptap-rank-pos">
                      {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                    </span>
                    <LikerAvatar entry={entry} size={32} />
                    <div className="taptap-rank-info">
                      <div className="taptap-rank-names">
                        <strong>{entry.displayName || entry.username}</strong>
                        <small>@{entry.username}</small>
                      </div>
                      <div className="taptap-rank-bar">
                        <span style={{ width: `${pctOfLeader}%` }} />
                      </div>
                    </div>
                    <div className="taptap-rank-count">
                      <b>{entry.likes.toLocaleString('es-CO')}</b>
                      <small>{pctOfSession}%</small>
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </section>
      </div>
    </div>
  )
}

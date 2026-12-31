'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Avatar, Icon } from '@/components/dashboard/ui'
import {
  drawRouletteWheel,
  getRouletteTheme,
  resolveRouletteItems,
} from '@/lib/roulette-themes'
import { createInitialExtrasState, formatClock } from '@/lib/wowmedia-defaults'
import type { CustomRoulette, ExtraOverlayKind, LivePollState, WowmediaLiveState } from '@/types/wowmedia'

type OverlayLikerEntry = {
  username: string
  displayName: string
  avatarUrl?: string
  likes: number
}

function OverlayLikerAvatar({
  entry,
  size,
}: {
  entry: OverlayLikerEntry
  size: number
}) {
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
      className="tt-top-avatar"
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.36)) }}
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
 * Resuelve qué ruleta mostrar en el overlay:
 * - Si viene `?r=<id>` en la URL, fija esa ruleta específica.
 * - Si no, muestra la ruleta activa seleccionada en el panel (`activeRouletteId`).
 */
function resolveOverlayRoulette(
  state: WowmediaLiveState,
  rouletteId?: string,
): CustomRoulette {
  const extras = state.extras ?? createInitialExtrasState()
  if (Array.isArray(extras.roulettes) && extras.roulettes.length > 0) {
    if (rouletteId) {
      const found = extras.roulettes.find((r) => r.id === rouletteId)
      if (found) return found
    }
    const active = extras.roulettes.find((r) => r.id === extras.activeRouletteId)
    return active ?? extras.roulettes[0]
  }
  return {
    id: 'legacy',
    name: 'Ruleta en vivo',
    mode: extras.rouletteMode,
    styleId: 'classic',
    items: extras.rouletteItems,
    removeWinner: extras.rouletteRemoveWinner,
    history: extras.rouletteHistory,
    spinId: extras.rouletteSpinId ?? 0,
    spinStartAt: extras.rouletteSpinStartAt ?? 0,
    startAngle: extras.rouletteStartAngle ?? 0,
    targetAngle: extras.rouletteTargetAngle ?? 0,
    spinItems: extras.rouletteSpinItems ?? [],
    winner: extras.rouletteWinner ?? null,
    spinDurationMs: 3800,
    showTitleOnLive: true,
  }
}

/**
 * Overlay transparente en tiempo real para las herramientas de Extras en TikTok LIVE Studio / OBS:
 * Ruleta (multi-cuadro con 8 estilos), Cuadro de Tap-Taps, Cronómetro Express y Sorteo/Dado/Moneda.
 */
export function ExtrasLiveOverlay({
  kind,
  initialState,
  rouletteId,
}: {
  kind: ExtraOverlayKind
  initialState: WowmediaLiveState
  rouletteId?: string
}) {
  const [state, setState] = useState<WowmediaLiveState>(initialState)
  const [liveLikes, setLiveLikes] = useState(0)
  const [roomTotalLikes, setRoomTotalLikes] = useState(0)
  const [topLikers, setTopLikers] = useState<OverlayLikerEntry[]>([])
  const [livePoll, setLivePoll] = useState<LivePollState | null>(null)
  const [pollNowMs, setPollNowMs] = useState(() => Date.now())
  const [expressRemaining, setExpressRemaining] = useState(() => {
    const ex = initialState.extras ?? createInitialExtrasState()
    if (ex.expressStatus === 'running' && ex.expressEndsAt) {
      return Math.max(0, Math.ceil((ex.expressEndsAt - Date.now()) / 1000))
    }
    return ex.expressRemaining ?? ex.expressDuration ?? 60
  })

  const lastVersionRef = useRef(initialState.version ?? 0)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const spinRafRef = useRef<number | null>(null)
  const initialRoulette = resolveOverlayRoulette(initialState, rouletteId)
  const lastSpinByIdRef = useRef<Record<string, number>>({
    [initialRoulette.id]: initialRoulette.spinId ?? 0,
  })
  const activeSpinEndAtRef = useRef<number>(0)
  const [wheelWinner, setWheelWinner] = useState<string | null>(initialRoulette.winner ?? null)

  useEffect(() => {
    document.documentElement.classList.add('obs-transparent-mode')
    document.body.classList.add('obs-transparent-mode')
    document.body.classList.remove('bg-white')
    return () => {
      document.documentElement.classList.remove('obs-transparent-mode')
      document.body.classList.remove('obs-transparent-mode')
      document.body.classList.add('bg-white')
    }
  }, [])

  // Sincronizar con el panel en tiempo real mediante BroadcastChannel + polling HTTP
  useEffect(() => {
    let mounted = true
    let inFlight = false
    let channel: BroadcastChannel | null = null

    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('wowmedia-live')
      channel.onmessage = (ev) => {
        const next = ev.data?.state as WowmediaLiveState | undefined
        if (!next) return
        const incomingVer = typeof next.version === 'number' ? next.version : 0
        if (incomingVer < lastVersionRef.current) return
        lastVersionRef.current = incomingVer
        setState(next)
      }
    }

    const pollState = window.setInterval(async () => {
      if (inFlight) return
      inFlight = true
      try {
        const res = await fetch('/api/wowmedia/state', { cache: 'no-store' })
        if (!res.ok || !mounted) return
        const data = (await res.json()) as { state?: WowmediaLiveState }
        if (!data.state || !mounted) return
        const incomingVer = data.state.version ?? 0
        if (incomingVer > lastVersionRef.current || lastVersionRef.current === 0) {
          lastVersionRef.current = incomingVer
          setState(data.state)
        }
      } catch {
        // Ignorar errores momentáneos en OBS
      } finally {
        inFlight = false
      }
    }, 1000)

    return () => {
      mounted = false
      channel?.close()
      window.clearInterval(pollState)
    }
  }, [])

  // Likes reales y ranking de usuarios dando más tap-taps para el overlay de Tap-Taps
  useEffect(() => {
    if (kind !== 'tap-taps') return
    let active = true
    const fetchLikes = async () => {
      try {
        const res = await fetch('/api/wowmedia/tiktok', { cache: 'no-store' })
        if (!res.ok || !active) return
        const data = (await res.json()) as {
          tiktok?: {
            likesReceived?: number
            roomTotalLikes?: number
            topLikers?: OverlayLikerEntry[]
          }
        }
        if (!active || !data.tiktok) return
        setLiveLikes(Number(data.tiktok.likesReceived ?? 0) || 0)
        setRoomTotalLikes(Number(data.tiktok.roomTotalLikes ?? 0) || 0)
        setTopLikers(Array.isArray(data.tiktok.topLikers) ? data.tiktok.topLikers : [])
      } catch {
        // Ignorar
      }
    }
    void fetchLikes()
    const id = window.setInterval(fetchLikes, 1500)
    return () => {
      active = false
      window.clearInterval(id)
    }
  }, [kind])

  // Encuesta en vivo desde comentarios de TikTok (/api/wowmedia/poll)
  useEffect(() => {
    if (kind !== 'encuesta') return
    let active = true
    const fetchPoll = async () => {
      try {
        const res = await fetch('/api/wowmedia/poll', { cache: 'no-store' })
        if (!res.ok || !active) return
        const data = (await res.json()) as { poll?: LivePollState }
        if (!active || !data.poll) return
        setLivePoll(data.poll)
      } catch {
        // Ignorar
      }
    }
    void fetchPoll()
    const id = window.setInterval(fetchPoll, 1000)
    return () => {
      active = false
      window.clearInterval(id)
    }
  }, [kind])

  useEffect(() => {
    if (kind !== 'encuesta' || livePoll?.status !== 'running') return
    const id = window.setInterval(() => setPollNowMs(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [kind, livePoll?.status])

  const extras = state.extras ?? createInitialExtrasState()
  const activeRoulette = useMemo(
    () => resolveOverlayRoulette(state, rouletteId),
    [state, rouletteId],
  )
  const activeTheme = getRouletteTheme(activeRoulette.styleId)

  // Reloj express sincronizado en vivo
  useEffect(() => {
    if (kind !== 'cronometro') return
    const syncClock = () => {
      if (extras.expressStatus === 'running' && extras.expressEndsAt) {
        setExpressRemaining(Math.max(0, Math.ceil((extras.expressEndsAt - Date.now()) / 1000)))
      } else {
        setExpressRemaining(extras.expressRemaining ?? extras.expressDuration ?? 60)
      }
    }
    syncClock()
    if (extras.expressStatus !== 'running') return
    const id = window.setInterval(syncClock, 250)
    return () => window.clearInterval(id)
  }, [kind, extras.expressStatus, extras.expressEndsAt, extras.expressRemaining, extras.expressDuration])

  // Ruleta sincronizada en tiempo real (soporta cambio de cuadro y los 8 estilos)
  const liveWheelItems = useMemo(() => {
    if (activeRoulette.spinItems && activeRoulette.spinItems.length > 0 && (activeRoulette.spinId ?? 0) > 0) {
      return activeRoulette.spinItems
    }
    return resolveRouletteItems(activeRoulette, state.participants)
  }, [activeRoulette, state.participants])

  // Guardar la última lista/tema sin interrumpir un giro en curso
  const latestItemsRef = useRef<string[]>(liveWheelItems)
  latestItemsRef.current = liveWheelItems
  const latestRouletteRef = useRef<CustomRoulette>(activeRoulette)
  latestRouletteRef.current = activeRoulette
  const spinItemsKey = liveWheelItems.join('|')

  useEffect(() => {
    if (kind !== 'ruleta') return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const curr = latestRouletteRef.current
    const rId = curr.id
    const spinId = curr.spinId ?? 0
    const knownSpin = lastSpinByIdRef.current[rId]

    // Si acaba de cambiarse a otra ruleta en vivo, memorizar su spinId actual para no disparar un giro fantasma
    if (knownSpin === undefined) {
      lastSpinByIdRef.current[rId] = spinId
      activeSpinEndAtRef.current = 0
      if (spinRafRef.current !== null) {
        window.cancelAnimationFrame(spinRafRef.current)
        spinRafRef.current = null
      }
      drawRouletteWheel(ctx, {
        size: canvas.width,
        items: latestItemsRef.current,
        rotation: curr.targetAngle ?? 0,
        styleId: curr.styleId,
        emptyLabel: 'Sin opciones',
      })
      setWheelWinner(curr.winner ?? null)
      return
    }

    if (spinId > knownSpin && typeof curr.targetAngle === 'number') {
      lastSpinByIdRef.current[rId] = spinId
      if (spinRafRef.current !== null) window.cancelAnimationFrame(spinRafRef.current)
      setWheelWinner(null)
      const startAngle = curr.startAngle ?? 0
      const targetAngle = curr.targetAngle
      const duration = Math.max(1500, Math.min(10000, curr.spinDurationMs ?? 3800))
      const startTime = performance.now()
      activeSpinEndAtRef.current = Date.now() + duration
      const itemsSnapshot = [...latestItemsRef.current]
      const styleSnapshot = curr.styleId
      const winnerSnapshot = curr.winner ?? null

      const animate = (now: number) => {
        const t = Math.min(1, (now - startTime) / duration)
        const eased = 1 - Math.pow(1 - t, 4)
        drawRouletteWheel(ctx, {
          size: canvas.width,
          items: itemsSnapshot,
          rotation: startAngle + (targetAngle - startAngle) * eased,
          styleId: latestRouletteRef.current.id === rId ? latestRouletteRef.current.styleId : styleSnapshot,
          emptyLabel: 'Sin opciones',
        })
        if (t < 1) {
          spinRafRef.current = window.requestAnimationFrame(animate)
          return
        }
        spinRafRef.current = null
        activeSpinEndAtRef.current = 0
        setWheelWinner(winnerSnapshot)
      }
      spinRafRef.current = window.requestAnimationFrame(animate)
      return
    }

    // No interrumpir una animación activa por actualizaciones secundarias (p. ej. regalos o historial)
    if (Date.now() < activeSpinEndAtRef.current && spinRafRef.current !== null) {
      return
    }

    drawRouletteWheel(ctx, {
      size: canvas.width,
      items: latestItemsRef.current,
      rotation: curr.targetAngle ?? 0,
      styleId: curr.styleId,
      emptyLabel: 'Sin opciones',
    })
    setWheelWinner(curr.winner ?? null)
  }, [
    kind,
    activeRoulette.id,
    activeRoulette.styleId,
    activeRoulette.spinId,
    activeRoulette.targetAngle,
    activeRoulette.winner,
    spinItemsKey,
  ])

  useEffect(() => {
    return () => {
      if (spinRafRef.current !== null) window.cancelAnimationFrame(spinRafRef.current)
    }
  }, [])

  const tapSource = extras.tapTapSource ?? 'session'
  const baseTapLikes = tapSource === 'room_total' && roomTotalLikes > 0 ? roomTotalLikes : liveLikes
  const totalTapTaps = Math.max(0, baseTapLikes + extras.tapTapManualOffset)
  const tapPct = Math.min(100, Math.round((totalTapTaps / Math.max(100, extras.tapTapTarget)) * 100))
  const tapWon = totalTapTaps >= Math.max(100, extras.tapTapTarget)
  const overlayTop3 = topLikers.slice(0, 3)

  const raffleWinner = extras.raffleWinnerId
    ? state.participants.find((p) => p.id === extras.raffleWinnerId) ?? null
    : null
  const isExpressDone =
    extras.expressStatus === 'done' ||
    (extras.expressStatus === 'running' && expressRemaining <= 0)

  return (
    <main className="obs-fullscreen-stage obs-stage-vertical">
      {kind === 'ruleta' && (
        <div
          className={`tt-extra-card tt-extra-roulette style-${activeRoulette.styleId}`}
          style={{
            background: activeTheme.overlayBg,
            borderColor: activeTheme.overlayBorder,
          }}
        >
          {activeRoulette.showTitleOnLive !== false && (
            <div className="tt-extra-head">
              <Icon name="sparkles" size={14} />
              <strong>{activeRoulette.name}</strong>
            </div>
          )}
          <div className="tt-extra-wheel-wrap">
            <span
              className="tt-extra-pointer"
              aria-hidden="true"
              style={{ color: activeTheme.pointerColor }}
            >
              ▼
            </span>
            <canvas ref={canvasRef} width={340} height={340} className="tt-extra-wheel-canvas" />
          </div>
          {wheelWinner && (
            <div
              className="tt-extra-winner-pill"
              style={{
                background: activeTheme.winnerBg,
                color: activeTheme.winnerText,
                borderColor: activeTheme.ringColor,
              }}
            >
              <Icon name="trophy" size={14} />
              <strong>{wheelWinner}</strong>
            </div>
          )}
        </div>
      )}

      {kind === 'tap-taps' && (
        <div className={`tt-extra-card tt-extra-taptaps ${tapWon ? 'is-won' : ''}`}>
          <div className="tt-extra-head">
            <Icon name="heart" size={14} />
            <strong>{tapWon ? '¡META DE TAP-TAPS CUMPLIDA!' : 'META DE TAP-TAPS'}</strong>
          </div>
          <div className="tt-extra-tap-numbers">
            <b>{totalTapTaps.toLocaleString('es-CO')}</b>
            <span>/ {extras.tapTapTarget.toLocaleString('es-CO')} ({tapPct}%)</span>
          </div>
          <div className="tt-extra-tap-track">
            <span style={{ width: `${tapPct}%` }} />
          </div>
          {extras.tapTapReward && (
            <div className="tt-extra-tap-reward">
              <Icon name="sparkles" size={12} />
              <span>{extras.tapTapReward}</span>
            </div>
          )}
          {extras.tapTapShowTopUsers !== false && overlayTop3.length > 0 && (
            <div className="tt-extra-tap-top">
              <div className="tt-extra-tap-top-title">
                <Icon name="crown" size={12} />
                <span>TOP TAP-TAPPERS</span>
              </div>
              <ol>
                {overlayTop3.map((entry, idx) => (
                  <li
                    key={entry.username}
                    className={idx === 0 ? 'is-first' : idx === 1 ? 'is-second' : 'is-third'}
                  >
                    <span className="tt-top-medal">
                      {idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉'}
                    </span>
                    <OverlayLikerAvatar entry={entry} size={idx === 0 ? 34 : 26} />
                    <span className="tt-top-name">
                      <strong>{entry.displayName || `@${entry.username}`}</strong>
                      <small>@{entry.username}</small>
                    </span>
                    <b className="tt-top-val">{entry.likes.toLocaleString('es-CO')}</b>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      {kind === 'encuesta' && (() => {
        const rem =
          livePoll?.status === 'running' && livePoll.endsAt
            ? Math.max(0, Math.ceil((livePoll.endsAt - pollNowMs) / 1000))
            : (livePoll?.remainingSeconds ?? 0)
        const running = livePoll?.status === 'running' && rem > 0
        const finished =
          livePoll?.status === 'finished' || (livePoll?.status === 'running' && rem <= 0)
        const total = livePoll?.totalVotes ?? 0
        const maxV = Math.max(0, ...(livePoll?.options.map((o) => o.votes) ?? [0]))
        const keywordsHint = (livePoll?.options ?? []).map((o) => o.keyword).join(' / ')

        return (
          <div className={`tt-extra-card tt-extra-poll ${finished ? 'is-done' : ''}`}>
            <div className="tt-extra-head-row">
              <div className="tt-extra-head">
                <Icon name="users" size={14} />
                <strong>
                  {running
                    ? 'ENCUESTA EN VIVO'
                    : finished
                      ? 'ENCUESTA FINALIZADA'
                      : 'ENCUESTA'}
                </strong>
              </div>
              {livePoll && livePoll.status !== 'idle' && (
                <span className={`tt-extra-poll-clock ${running && rem <= 10 ? 'is-danger' : ''}`}>
                  {formatClock(rem)}
                </span>
              )}
            </div>

            {!livePoll || livePoll.status === 'idle' ? (
              <div className="tt-extra-placeholder">Esperando encuesta…</div>
            ) : (
              <>
                <div className="tt-extra-poll-question">{livePoll.question}</div>
                {running && keywordsHint && (
                  <div className="tt-extra-poll-hint">
                    Comenta: <strong>{keywordsHint}</strong>
                  </div>
                )}

                <div className="tt-extra-poll-list">
                  {livePoll.options.map((opt) => {
                    const pct = total > 0 ? Math.round((opt.votes / total) * 100) : 0
                    const isWinner = finished && maxV > 0 && opt.votes === maxV
                    return (
                      <div
                        key={opt.id}
                        className={`tt-extra-poll-item ${isWinner ? 'is-winner' : ''}`}
                      >
                        <div className="tt-extra-poll-meta">
                          <span>
                            {isWinner && <Icon name="crown" size={12} />}
                            <strong>{opt.label}</strong>
                            <small>"{opt.keyword}"</small>
                          </span>
                          <b>
                            {pct}% <em>({opt.votes.toLocaleString('es-CO')})</em>
                          </b>
                        </div>
                        <div className="tt-extra-poll-track">
                          <span style={{ width: `${pct}%`, background: opt.color }} />
                        </div>
                      </div>
                    )
                  })}
                </div>

                <div className="tt-extra-poll-foot">
                  {total.toLocaleString('es-CO')} {total === 1 ? 'voto' : 'votos'}
                </div>
              </>
            )}
          </div>
        )
      })()}

      {kind === 'cronometro' && (
        <div className={`tt-extra-card tt-extra-clock-card ${isExpressDone ? 'is-done' : ''}`}>
          <div className="tt-extra-head">
            <Icon name="clock" size={14} />
            <strong>{isExpressDone ? '¡TIEMPO AGOTADO!' : 'CRONÓMETRO EXPRESS'}</strong>
          </div>
          <div className="tt-extra-big-clock">{formatClock(expressRemaining)}</div>
        </div>
      )}

      {kind === 'sorteo' && (
        <div className="tt-extra-card tt-extra-sorteo-card">
          <div className="tt-extra-head">
            <Icon name="trophy" size={14} />
            <strong>
              {extras.lastQuickAction === 'dice'
                ? 'DADO EN VIVO'
                : extras.lastQuickAction === 'coin'
                  ? 'MONEDA EN VIVO'
                  : 'SORTEO EN VIVO'}
            </strong>
          </div>

          {extras.lastQuickAction === 'dice' ? (
            <div className="tt-extra-big-clock">{extras.diceValue ?? 6}</div>
          ) : extras.lastQuickAction === 'coin' ? (
            <div className="tt-extra-big-clock">{(extras.coinSide ?? 'Cara').toUpperCase()}</div>
          ) : raffleWinner ? (
            <div className="tt-extra-raffle-winner">
              <Avatar person={raffleWinner} size={46} />
              <div>
                <strong>{raffleWinner.name}</strong>
                <span>{raffleWinner.user}</span>
              </div>
            </div>
          ) : (
            <div className="tt-extra-placeholder">Esperando sorteo…</div>
          )}
        </div>
      )}
    </main>
  )
}

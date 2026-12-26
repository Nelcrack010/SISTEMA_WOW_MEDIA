'use client'

import { useEffect, useState } from 'react'
import { Avatar, Icon } from '@/components/dashboard/ui'
import { computeTopMvp, formatClock } from '@/lib/wowmedia-defaults'
import type { WowmediaLiveState } from '@/types/wowmedia'

/**
 * Vista pública de clasificación en vivo accesible mediante código compartido.
 */
export function PublicRankingView({
  code,
  initialState,
}: {
  code: string
  initialState: WowmediaLiveState
}) {
  const [state, setState] = useState<WowmediaLiveState>(initialState)

  useEffect(() => {
    const interval = window.setInterval(async () => {
      try {
        const res = await fetch('/api/wowmedia/state', { cache: 'no-store' })
        if (!res.ok) return
        const data = (await res.json()) as { state?: WowmediaLiveState }
        if (data.state) setState(data.state)
      } catch {
        // Reintentar en el próximo ciclo
      }
    }, 2000)
    return () => window.clearInterval(interval)
  }, [])

  const sorted = [...state.participants]
    .filter((p) => p.active)
    .sort((a, b) => b.score - a.score)
  const mvp = computeTopMvp(state.giftEvents)
  const timer = state.timers[state.activeEvent]

  return (
    <main className="public-ranking-page">
      <section className="panel public-ranking-card">
        <header className="public-ranking-head">
          <div className="login-brand">
            <span>W</span>
            <strong>WOWMEDIA</strong>
            <small>LIVE</small>
          </div>
          <span className="live-pill">
            {state.activeEvent === 'Activaciones'
              ? state.activeEvent
              : `${state.activeEvent} · ${formatClock(timer.remainingSeconds)}`}
          </span>
        </header>

        <div className="public-ranking-title">
          <div>
            <p className="eyebrow">Clasificación pública · Código {code}</p>
            <h1>Sala {state.room}</h1>
          </div>
          <div className="public-mvp-pill">
            <Icon name="trophy" size={16} />
            <div>
              <small>TOP MVP</small>
              <strong>
                {mvp.donor} · {mvp.points.toLocaleString('es-CO')} pts
              </strong>
            </div>
          </div>
        </div>

        <div className="public-ranking-list">
          {sorted.map((p, index) => (
            <div className="public-ranking-row" key={p.id}>
              <span className={`place place-${index + 1}`}>{index + 1}</span>
              <Avatar person={p} size={42} />
              <div>
                <strong>{p.name}</strong>
                <small>{p.user}</small>
              </div>
              <span className="gift-tag">
                <Icon name="gift" size={14} /> {p.gift}
              </span>
              <b className="points">{p.score.toLocaleString('es-CO')} pts</b>
            </div>
          ))}
        </div>
      </section>
    </main>
  )
}

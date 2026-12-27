'use client'

import { useEffect, useRef, useState } from 'react'
import { ObsWidgetRenderer } from '@/components/dashboard/ObsWidgetRenderer'
import type { EventName, WowmediaLiveState } from '@/types/wowmedia'

/**
 * Widget transparente para Browser Source de OBS sincronizado en tiempo real con SQLite y BroadcastChannel.
 */
export function ObsLiveWidget({
  event,
  initialState,
}: {
  event: EventName
  initialState: WowmediaLiveState
}) {
  const [state, setState] = useState<WowmediaLiveState>(initialState)
  const lastVersionRef = useRef(initialState.version ?? 0)
  const lastUpdatedAtRef = useRef(initialState.updatedAt ?? '')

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

  useEffect(() => {
    let mounted = true
    let inFlight = false
    let pollController: AbortController | null = null
    let channel: BroadcastChannel | null = null

    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('wowmedia-live')
      channel.onmessage = (ev) => {
        const next = ev.data?.state as WowmediaLiveState | undefined
        if (!next) return
        const incomingVer = typeof next.version === 'number' ? next.version : 0
        // Ignorar mensajes atrasados para evitar revertir marcadores o relojes en OBS
        if (incomingVer < lastVersionRef.current) return
        lastVersionRef.current = incomingVer
        if (next.updatedAt) {
          lastUpdatedAtRef.current = next.updatedAt
        }
        setState(next)
      }
    }

    const pollInterval = window.setInterval(async () => {
      if (inFlight) return
      inFlight = true
      const controller = new AbortController()
      pollController = controller
      try {
        const res = await fetch('/api/wowmedia/state', {
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!res.ok || !mounted) return
        const data = (await res.json()) as { state?: WowmediaLiveState }
        if (!data.state || !mounted) return
        const incomingVer = data.state.version ?? 0
        const incomingUpdatedAt = data.state.updatedAt ?? ''
        if (incomingVer < lastVersionRef.current) return
        if (
          incomingVer > lastVersionRef.current ||
          incomingUpdatedAt !== lastUpdatedAtRef.current ||
          lastVersionRef.current === 0
        ) {
          lastVersionRef.current = incomingVer
          lastUpdatedAtRef.current = incomingUpdatedAt
          setState(data.state)
        }
      } catch {
        // Ignorar errores momentáneos de red en OBS o abortos al desmontar
      } finally {
        if (pollController === controller) {
          pollController = null
        }
        inFlight = false
      }
    }, 800)

    // Avanza localmente el reloj y multiplicador cada segundo entre sincronizaciones con SQLite
    const tickInterval = window.setInterval(() => {
      setState((prev) => {
        const t = prev.timers[event]
        const m = prev.mechanics[event]
        const isPaused = event !== 'Activaciones' && t.status === 'paused'
        const tickT = event !== 'Activaciones' && t.status === 'running' && t.remainingSeconds > 0
        const tickM = !isPaused && m.multiplierActive && m.multiplierSecondsLeft > 0
        if (!tickT && !tickM) return prev

        return {
          ...prev,
          timers: tickT
            ? {
                ...prev.timers,
                [event]: {
                  ...t,
                  remainingSeconds: Math.max(0, t.remainingSeconds - 1),
                  status: t.remainingSeconds - 1 <= 0 ? 'finished' : 'running',
                },
              }
            : prev.timers,
          mechanics: tickM
            ? {
                ...prev.mechanics,
                [event]: {
                  ...m,
                  multiplierSecondsLeft: Math.max(0, m.multiplierSecondsLeft - 1),
                  multiplierActive: m.multiplierSecondsLeft - 1 > 0,
                },
              }
            : prev.mechanics,
        }
      })
    }, 1000)

    return () => {
      mounted = false
      pollController?.abort()
      channel?.close()
      window.clearInterval(pollInterval)
      window.clearInterval(tickInterval)
    }
  }, [event])

  return (
    <main className="obs-fullscreen-stage obs-stage-vertical">
      <ObsWidgetRenderer event={event} state={state} isFullscreenObs />
    </main>
  )
}

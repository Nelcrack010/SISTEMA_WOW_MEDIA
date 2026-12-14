'use client'

import { useEffect, useState } from 'react'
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

  useEffect(() => {
    document.documentElement.classList.add('obs-transparent-mode')
    document.body.classList.add('obs-transparent-mode')
    return () => {
      document.documentElement.classList.remove('obs-transparent-mode')
      document.body.classList.remove('obs-transparent-mode')
    }
  }, [])

  useEffect(() => {
    let channel: BroadcastChannel | null = null
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('wowmedia-live')
      channel.onmessage = (ev) => {
        if (ev.data?.state) {
          setState(ev.data.state as WowmediaLiveState)
        }
      }
    }

    const interval = window.setInterval(async () => {
      try {
        const res = await fetch('/api/wowmedia/state', { cache: 'no-store' })
        if (!res.ok) return
        const data = (await res.json()) as { state?: WowmediaLiveState }
        if (data.state) setState(data.state)
      } catch {
        // Ignorar errores momentáneos de red en OBS
      }
    }, 1200)

    return () => {
      channel?.close()
      window.clearInterval(interval)
    }
  }, [])

  return (
    <main className="obs-fullscreen-stage">
      <ObsWidgetRenderer event={event} state={state} isFullscreenObs />
    </main>
  )
}

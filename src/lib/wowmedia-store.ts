import 'server-only'

import { getPayloadClient } from '@/lib/payload'
import { createInitialLiveState } from '@/lib/wowmedia-defaults'
import type { WowmediaLiveState } from '@/types/wowmedia'

const LIVE_STATE_KEY = 'wowmedia:live-state'

/**
 * Fusiona un estado guardado con los valores predeterminados para garantizar compatibilidad ante nuevos campos.
 */
function normalizeLiveState(raw: Partial<WowmediaLiveState> | null): WowmediaLiveState {
  const defaults = createInitialLiveState()
  if (!raw || typeof raw !== 'object') return defaults

  return {
    ...defaults,
    ...raw,
    timers: { ...defaults.timers, ...(raw.timers ?? {}) },
    mechanics: { ...defaults.mechanics, ...(raw.mechanics ?? {}) },
    configs: { ...defaults.configs, ...(raw.configs ?? {}) },
    obsWidgets: { ...defaults.obsWidgets, ...(raw.obsWidgets ?? {}) },
    vs: { ...defaults.vs, ...(raw.vs ?? {}) },
    goals: { ...defaults.goals, ...(raw.goals ?? {}) },
    potato: { ...defaults.potato, ...(raw.potato ?? {}) },
    participants: Array.isArray(raw.participants) && raw.participants.length > 0 ? raw.participants : defaults.participants,
    giftCatalog: Array.isArray(raw.giftCatalog) && raw.giftCatalog.length > 0 ? raw.giftCatalog : defaults.giftCatalog,
    giftEvents: Array.isArray(raw.giftEvents) ? raw.giftEvents : defaults.giftEvents,
    sessions: Array.isArray(raw.sessions) ? raw.sessions : defaults.sessions,
  }
}

/**
 * Lee el estado operativo en vivo desde SQLite (tabla payload_kv).
 */
export async function getLiveState(): Promise<WowmediaLiveState> {
  const payload = await getPayloadClient()
  const stored = await payload.kv.get<Partial<WowmediaLiveState>>(LIVE_STATE_KEY)
  if (!stored) {
    const initial = createInitialLiveState()
    await payload.kv.set(LIVE_STATE_KEY, initial)
    return initial
  }
  return normalizeLiveState(stored)
}

/**
 * Persiste el estado operativo en vivo en SQLite (tabla payload_kv).
 */
export async function saveLiveState(nextState: WowmediaLiveState): Promise<WowmediaLiveState> {
  const payload = await getPayloadClient()
  const normalized = normalizeLiveState({
    ...nextState,
    version: (nextState.version ?? 0) + 1,
    updatedAt: new Date().toISOString(),
  })
  await payload.kv.set(LIVE_STATE_KEY, normalized)
  return normalized
}

'use client'

import { ActivationsLiveOverlay } from '@/components/obs/ActivationsLiveOverlay'
import { EquiposLiveOverlay } from '@/components/obs/EquiposLiveOverlay'
import { MetasLiveOverlay } from '@/components/obs/MetasLiveOverlay'
import { MultiPkLiveOverlay } from '@/components/obs/MultiPkLiveOverlay'
import { PapaQuemadaLiveOverlay } from '@/components/obs/PapaQuemadaLiveOverlay'
import { VsLiveOverlay } from '@/components/obs/VsLiveOverlay'
import type { EventName, Participant, WowmediaLiveState } from '@/types/wowmedia'

/**
 * Renderiza el overlay transparente TikTok / OBS de cualquiera de las 6 dinámicas
 * con diseño uniforme, efectos en vivo y sincronización en tiempo real.
 */
export function ObsWidgetRenderer({
  event,
  state,
  isFullscreenObs = false,
  operatorMode = false,
  onSelectParticipant,
}: {
  event: EventName
  state: WowmediaLiveState
  isFullscreenObs?: boolean
  operatorMode?: boolean
  onSelectParticipant?: (participant: Participant) => void
}) {
  if (event === 'Activaciones') {
    return (
      <ActivationsLiveOverlay
        state={state}
        isFullscreenObs={isFullscreenObs}
        operatorMode={operatorMode}
        onSelectParticipant={onSelectParticipant}
      />
    )
  }

  if (event === 'VS') {
    return (
      <VsLiveOverlay
        state={state}
        isFullscreenObs={isFullscreenObs}
        operatorMode={operatorMode}
        onSelectParticipant={onSelectParticipant}
      />
    )
  }

  if (event === 'Equipos') {
    return (
      <EquiposLiveOverlay
        state={state}
        isFullscreenObs={isFullscreenObs}
        operatorMode={operatorMode}
        onSelectParticipant={onSelectParticipant}
      />
    )
  }

  if (event === 'Metas') {
    return (
      <MetasLiveOverlay
        state={state}
        isFullscreenObs={isFullscreenObs}
        operatorMode={operatorMode}
        onSelectParticipant={onSelectParticipant}
      />
    )
  }

  if (event === 'Papa Quemada') {
    return (
      <PapaQuemadaLiveOverlay
        state={state}
        isFullscreenObs={isFullscreenObs}
        operatorMode={operatorMode}
        onSelectParticipant={onSelectParticipant}
      />
    )
  }

  return (
    <MultiPkLiveOverlay
      state={state}
      isFullscreenObs={isFullscreenObs}
      operatorMode={operatorMode}
      onSelectParticipant={onSelectParticipant}
    />
  )
}

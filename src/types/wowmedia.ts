/**
 * Tipos compartidos para la operación en vivo, configuración, widgets OBS,
 * reportes y administración de WOWMEDIA LIVE.
 */

export type Tab = 'En vivo' | 'Configuración' | 'Widgets OBS' | 'Reportes' | 'Usuario'

export type Role = 'administrador' | 'operador'

export type EventName = 'Activaciones' | 'VS' | 'Multi PK' | 'Equipos' | 'Metas' | 'Papa Quemada'

export type WidgetStyle = 'Coronas' | 'Minimalista' | 'Cristal'

export type TeamId = 'rosa' | 'azul' | 'morado'

export type PotatoStatus = 'espera' | 'turno' | 'salvado' | 'eliminado'

export type TimerStatus = 'idle' | 'running' | 'paused' | 'finished'

export type Participant = {
  id: number
  name: string
  user: string
  gift: string
  score: number
  active: boolean
  wins: number
  teamId: TeamId
  potatoStatus: PotatoStatus
}

export type GiftCatalogItem = {
  id: number
  name: string
  points: number
  category: 'Básico' | 'Medio' | 'Premium'
}

export type GiftEvent = {
  id: number
  donor: string
  gift: string
  points: number
  time: string
  participantId: number
  room: string
}

export type EventTimerState = {
  durationSeconds: number
  remainingSeconds: number
  status: TimerStatus
  round: number
}

export type EventMechanicsState = {
  fog: boolean
  frozen: boolean
  frozenScores: Record<number, number>
  multiplierActive: boolean
  multiplierSecondsLeft: number
  multiplierGiftProgress: number
  multiplierTargetGifts: number
  multiplierFactor: number
}

export type EventConfigItem = {
  durationSeconds: number
  extraTimeSeconds: number
  roundsCount: number
  extraLifeWinsThreshold: number
  revanchaEnabled: boolean
  teamCount: 2 | 3
  teamMembersLimit: number
  capacity: number
  tapTapEnabled: boolean
  tapTapLikesPerPoint: number
  tapTapPointsValue: number
  cooldownSeconds: number
  keywords: string
  visualEffectMode: 'niebla_destello' | 'solo_contador'
  manualLiveAdjustments: boolean
  obsEffectsEnabled: boolean
  multiplierFactor: 2 | 3
  multiplierGiftThreshold: number
  goalMode: 'libre' | 'escenario'
  libreTarget: number
  scenarioLevels: [number, number, number]
  potatoStepGoal: number
}

export type ObsWidgetConfig = {
  scale: 85 | 100 | 115
  style: WidgetStyle
  showNames: boolean
  showWinsMvp: boolean
  enableFogFreeze: boolean
}

export type VsState = {
  leftParticipantId: number
  rightParticipantId: number
  revanchasCount: number
}

export type GoalsState = {
  mode: 'libre' | 'escenario'
  representativeId: number
  libreTarget: number
  scenarioLevel: 1 | 2 | 3 | 4
  extraTimeAddedSeconds: number
}

export type PotatoState = {
  currentTurnParticipantId: number
  currentRound: number
  roundGoal: number
  turnScore: number
  championParticipantId: number | null
}

export type SessionReportRecord = {
  id: string
  dateLabel: string
  room: string
  mode: EventName
  durationLabel: string
  diamonds: number
  winner: string
  status: 'Completada' | 'En curso'
  unassignedCount: number
}

export type WowmediaLiveState = {
  version: number
  updatedAt: string
  room: string
  connected: boolean
  sessionSeconds: number
  totalEventsCount: number
  activeEvent: EventName
  selectedEvent: EventName
  participants: Participant[]
  giftCatalog: GiftCatalogItem[]
  giftEvents: GiftEvent[]
  timers: Record<EventName, EventTimerState>
  mechanics: Record<EventName, EventMechanicsState>
  configs: Record<EventName, EventConfigItem>
  obsWidgets: Record<EventName, ObsWidgetConfig>
  vs: VsState
  goals: GoalsState
  potato: PotatoState
  rankingCode: string
  sessions: SessionReportRecord[]
}

export type DashboardUser = {
  name: string
  username?: string | null
  email?: string | null
  role: Role
}

export type ManagedUser = {
  id: string
  name: string
  username?: string | null
  email?: string | null
  role?: Role | null
}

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
  avatarUrl?: string
  verified?: boolean
  tiktokLinked?: boolean
  tiktokUrl?: string
  isLive?: boolean
  followers?: number
  giftIconUrl?: string
}

export type GiftCatalogItem = {
  id: number
  name: string
  points: number
  category: 'Básico' | 'Medio' | 'Premium'
  iconUrl?: string
  tiktokGiftId?: number
  diamonds?: number
}

export type TikTokRemoteGift = {
  id: number
  name: string
  diamonds: number
  iconUrl: string
  isAnimated?: boolean
}

export type GiftEvent = {
  id: number
  donor: string
  donorName?: string
  gift: string
  giftIconUrl?: string
  points: number
  time: string
  participantId: number
  room: string
  source?: 'tiktok' | 'manual'
  externalId?: string
  tiktokGiftId?: number
  receiverUser?: string
  receiverName?: string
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
  teamNames?: Record<TeamId, string>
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

export type MultiPkState = {
  slotsCount: number
  participantIds: number[]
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

export type SessionParticipantBreakdown = {
  id: number
  name: string
  user: string
  score: number
  wins: number
}

export type SessionReportRecord = {
  id: string
  dateLabel: string
  room: string
  mode: EventName
  durationLabel: string
  diamonds: number
  winner: string
  status: 'Completada' | 'En curso' | 'Respaldo'
  unassignedCount: number
  eventsCount?: number
  reason?: string
  participantBreakdown?: SessionParticipantBreakdown[]
}

export type CollectionHistoryKind =
  | 'gift_tiktok'
  | 'gift_manual'
  | 'adjust_manual'
  | 'tap_tap'
  | 'assign_gift'
  | 'round_finish'
  | 'round_reset'
  | 'backup_snapshot'

export type CollectionHistoryEntry = {
  id: string
  timestamp: string
  timeLabel: string
  room: string
  mode: EventName
  round: number
  kind: CollectionHistoryKind
  participantId: number
  participantName: string
  participantUser: string
  donorOrActor: string
  detail: string
  pointsDelta: number
  resultingScore?: number
  multiplierApplied?: number
  externalId?: string
}

export type RoomInfo = {
  id: string
  handle: string
  name: string
  avatarUrl?: string
  verified?: boolean
  tiktokLinked?: boolean
  tiktokUrl?: string
  isLive?: boolean
  participants: Participant[]
}

export type CompetitionEventName = Exclude<EventName, 'Activaciones'>

export type EventScoresMap = Partial<Record<CompetitionEventName, Record<number, number>>>

export type WowmediaLiveState = {
  version: number
  updatedAt: string
  room: string
  rooms?: RoomInfo[]
  connected: boolean
  sessionSeconds: number
  totalEventsCount: number
  activeEvent: EventName
  selectedEvent: EventName
  participants: Participant[]
  autoAssignTargetId?: number | null
  donorAutoAssignRules?: Record<string, number>
  eventScores?: EventScoresMap
  giftCatalog: GiftCatalogItem[]
  giftEvents: GiftEvent[]
  timers: Record<EventName, EventTimerState>
  mechanics: Record<EventName, EventMechanicsState>
  configs: Record<EventName, EventConfigItem>
  obsWidgets: Record<EventName, ObsWidgetConfig>
  vs: VsState
  multiPk?: MultiPkState
  goals: GoalsState
  potato: PotatoState
  rankingCode: string
  sessions: SessionReportRecord[]
  collectionHistory: CollectionHistoryEntry[]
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

/**
 * Tipos compartidos para la operación en vivo, configuración, widgets OBS,
 * reportes y administración de WOWMEDIA LIVE.
 */

export type Tab = 'En vivo' | 'Configuración' | 'Widgets OBS' | 'Extras' | 'Reportes' | 'Usuario'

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
  /**
   * Eliminada en Metas del programa final: se oculta de la tabla y overlay de Activaciones,
   * pero NO se da de baja (`active` sigue true) y conserva todos sus puntos para el conteo final.
   */
  eliminatedFromGoals?: boolean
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

export type GiftActivationSource =
  | 'auto_focus'
  | 'donor_rule'
  | 'trigger_icon'
  | 'receiver'
  | 'icon_activation'
  | 'self_donor'
  | 'metas_all_gifts'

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
  /** Indica si este regalo fue el icono activador de la participante. */
  isTriggerIcon?: boolean
  /** Origen de la asignación automática cuando aplicó una regla. */
  activationSource?: GiftActivationSource
}

export type EventTimerState = {
  durationSeconds: number
  remainingSeconds: number
  status: TimerStatus
  round: number
  /** Timestamp absoluto (ms) de finalización cuando el reloj está en 'running' para evitar saltos. */
  endsAt?: number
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

export type ExtraNoteItem = {
  id: string
  text: string
  done: boolean
}

export type ExtraOverlayKind = 'ruleta' | 'tap-taps' | 'cronometro' | 'sorteo' | 'encuesta'

export type PollOptionState = {
  id: string
  label: string
  keyword: string
  votes: number
  color: string
}

export type PollVoteEntry = {
  username: string
  displayName: string
  optionId: string
  optionLabel: string
  at: string
}

export type LivePollState = {
  status: 'idle' | 'running' | 'finished'
  question: string
  durationSeconds: number
  remainingSeconds: number
  endsAt?: number
  startedAt?: number
  allowVoteChange: boolean
  options: PollOptionState[]
  totalVotes: number
  recentVotes: PollVoteEntry[]
}

export type RouletteStyleId =
  | 'classic'
  | 'neon'
  | 'gold'
  | 'candy'
  | 'fire'
  | 'ocean'
  | 'tiktok'
  | 'minimal'

export type RouletteMode = 'participantes' | 'retos' | 'personalizada'

export type CustomRoulette = {
  id: string
  name: string
  mode: RouletteMode
  styleId: RouletteStyleId
  items: string[]
  removeWinner: boolean
  history: string[]
  spinId?: number
  spinStartAt?: number
  startAngle?: number
  targetAngle?: number
  spinItems?: string[]
  winner?: string | null
  spinDurationMs?: number
  showTitleOnLive?: boolean
}

export type ExtrasState = {
  rouletteMode: RouletteMode
  rouletteItems: string[]
  rouletteRemoveWinner: boolean
  rouletteHistory: string[]
  rouletteSpinId?: number
  rouletteSpinStartAt?: number
  rouletteStartAngle?: number
  rouletteTargetAngle?: number
  rouletteSpinItems?: string[]
  rouletteWinner?: string | null
  /** Lista de cuadros de ruletas personalizadas independientes */
  roulettes?: CustomRoulette[]
  /** Ruleta activa mostrada en el editor principal y en /obs/ruleta-e41a (si no se especifica ?r=<id>) */
  activeRouletteId?: string
  tapTapTarget: number
  tapTapManualOffset: number
  tapTapReward: string
  /** Fuente de conteo de la barra: likes de esta sesión o total acumulado de la sala TikTok */
  tapTapSource?: 'session' | 'room_total'
  /** Mostrar Top 3 de usuarios con más tap-taps en el overlay en vivo */
  tapTapShowTopUsers?: boolean
  expressDuration?: number
  expressRemaining?: number
  expressStatus?: 'idle' | 'running' | 'paused' | 'done'
  expressEndsAt?: number
  raffleWinnerId?: number | null
  diceValue?: number
  coinSide?: 'Cara' | 'Sello'
  lastQuickAction?: 'raffle' | 'dice' | 'coin' | null
  lastQuickActionAt?: number
  quickNotes: ExtraNoteItem[]
}

export type WowmediaLiveState = {
  version: number
  updatedAt: string
  room: string
  rooms?: RoomInfo[]
  connected: boolean
  /**
   * Pausa la recolección de puntajes sin desconectar la cuenta del LIVE de TikTok ni reiniciar datos.
   */
  collectionPaused?: boolean
  sessionSeconds: number
  totalEventsCount: number
  activeEvent: EventName
  selectedEvent: EventName
  participants: Participant[]
  autoAssignTargetId?: number | null
  donorAutoAssignRules?: Record<string, number>
  /**
   * Activaciones temporales por ronda creadas cuando un donador envía el icono activador
   * de una participante (`@donador -> participantId`). Se limpian al reiniciar la ronda.
   */
  donorIconActivations?: Record<string, number>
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
  extras?: ExtrasState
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

import type {
  CollectionHistoryEntry,
  CompetitionEventName,
  CustomRoulette,
  EventConfigItem,
  EventMechanicsState,
  EventName,
  EventScoresMap,
  EventTimerState,
  ExtraOverlayKind,
  ExtrasState,
  GiftCatalogItem,
  GiftEvent,
  ObsWidgetConfig,
  Participant,
  RoomInfo,
  SessionParticipantBreakdown,
  SessionReportRecord,
  TeamId,
  TikTokRemoteGift,
  WowmediaLiveState,
} from '@/types/wowmedia'

export const EVENT_NAMES: EventName[] = [
  'Activaciones',
  'VS',
  'Multi PK',
  'Equipos',
  'Metas',
  'Papa Quemada',
]

export const OBS_SLUGS: Record<EventName, string> = {
  Activaciones: 'activaciones-a84f',
  VS: 'vs-7c21',
  'Multi PK': 'multi-pk-b902',
  Equipos: 'equipos-35de',
  Metas: 'metas-6a17',
  'Papa Quemada': 'papa-quemada-4fd8',
}

export const SLUG_TO_EVENT: Record<string, EventName> = Object.fromEntries(
  Object.entries(OBS_SLUGS).map(([event, slug]) => [slug, event as EventName]),
) as Record<string, EventName>

export const EXTRA_OBS_SLUGS: Record<ExtraOverlayKind, string> = {
  ruleta: 'ruleta-e41a',
  'tap-taps': 'tap-taps-c82b',
  cronometro: 'cronometro-d73c',
  sorteo: 'sorteo-f94d',
  encuesta: 'encuesta-p52e',
}

export const SLUG_TO_EXTRA: Record<string, ExtraOverlayKind> = Object.fromEntries(
  Object.entries(EXTRA_OBS_SLUGS).map(([kind, slug]) => [slug, kind as ExtraOverlayKind]),
) as Record<string, ExtraOverlayKind>

export const TIKTOK_ROOMS = [
  '@sweetdance_wow',
  '@girl_dancewow',
] as const

/**
 * Construye el listado inicial de salas con miembros propios por cuenta de TikTok.
 */
export function createInitialRooms(primaryParticipants?: Participant[]): RoomInfo[] {
  const mainMembers = primaryParticipants ?? createInitialParticipants()

  const roomSeeds: Array<{
    handle: string
    name: string
    members: Array<{ name: string; user: string; gift: string; teamId: TeamId }>
  }> = [
    {
      handle: '@sweetdance_wow',
      name: 'sweetdance_wow',
      members: [],
    },
    {
      handle: '@girl_dancewow',
      name: 'girl_dancewow',
      members: [],
    },
  ]

  return roomSeeds.map((seed, index) => {
    const participants: Participant[] =
      index === 0
        ? mainMembers
        : seed.members.map((m, idx) => ({
            id: idx + 1,
            name: m.name,
            user: m.user,
            gift: m.gift,
            score: 0,
            active: true,
            wins: 0,
            teamId: m.teamId,
            potatoStatus: idx === 0 ? 'turno' : 'espera',
            tiktokUrl: `https://www.tiktok.com/${m.user}`,
          }))

    return {
      id: seed.handle.toLowerCase(),
      handle: seed.handle,
      name: seed.name,
      tiktokUrl: `https://www.tiktok.com/${seed.handle}`,
      participants,
    }
  })
}

const FEATURED_PARTICIPANTS: Array<{
  name: string
  user: string
  gift: string
  score: number
  wins: number
  teamId: TeamId
}> = [
  { name: 'Antua', user: '@antua.oficial', gift: 'Rosa', score: 0, wins: 0, teamId: 'rosa' },
  { name: 'Nico', user: '@nico.enlive', gift: 'TikTok', score: 0, wins: 0, teamId: 'rosa' },
  { name: 'Xiomara', user: '@xiomara.tv', gift: 'Gatito', score: 0, wins: 0, teamId: 'azul' },
  { name: 'Victoria', user: '@victoriawow', gift: 'Helado', score: 0, wins: 0, teamId: 'azul' },
  { name: 'Valeria', user: '@valeria.live', gift: 'GG', score: 0, wins: 0, teamId: 'morado' },
  { name: 'Camila', user: '@camila.wow', gift: 'Heart Me', score: 0, wins: 0, teamId: 'morado' },
]

const EXTRA_NAMES = ['Mariana', 'José', 'Luz', 'Mateo', 'Sofía', 'Diego', 'Valentina', 'Lucas']
const EXTRA_GIFTS = [
  'Pesas',
  'Chile',
  'Tenis',
  'Rosa Blanca',
  'Fresa',
  'Balón',
  'Café',
  'Paleta',
  'Estrella',
  'Aplauso',
  'Naranja',
  'Boba',
]
const TEAM_ORDER: TeamId[] = ['rosa', 'azul', 'morado']

/**
 * Genera el padrón inicial de 52 participantes reales (6 activos en escena y 46 en reserva listos para habilitar sin reiniciar).
 */
export function createInitialParticipants(): Participant[] {
  const featured: Participant[] = FEATURED_PARTICIPANTS.map((item, idx) => ({
    id: idx + 1,
    name: item.name,
    user: item.user,
    gift: item.gift,
    score: item.score,
    active: true,
    wins: item.wins,
    teamId: item.teamId,
    potatoStatus: idx === 0 ? 'turno' : 'espera',
  }))

  const standby: Participant[] = Array.from({ length: 46 }, (_, index) => {
    const id = index + 7
    const baseName = EXTRA_NAMES[index % EXTRA_NAMES.length]
    return {
      id,
      name: `${baseName} ${String(id).padStart(2, '0')}`,
      user: `@talento${String(id).padStart(2, '0')}`,
      gift: EXTRA_GIFTS[index % EXTRA_GIFTS.length],
      score: 0,
      active: false,
      wins: 0,
      teamId: TEAM_ORDER[index % TEAM_ORDER.length],
      potatoStatus: 'espera',
    }
  })

  return [...featured, ...standby]
}

/**
 * Detecta multiplicadores en nombres de paquetes de regalos (ej. "Rosa x10" -> 10).
 */
export function getGiftBundleMultiplier(name: string): number {
  const match = name.match(/\b[x×]\s*(\d+)\b/i)
  if (!match) return 1
  const parsed = Number.parseInt(match[1], 10)
  return Number.isFinite(parsed) && parsed > 1 ? parsed : 1
}

/**
 * Clasifica la categoría visual del regalo según su precio real en monedas de TikTok.
 */
export function classifyGiftCategory(coins: number): GiftCatalogItem['category'] {
  if (coins >= 1000) return 'Premium'
  if (coins >= 100) return 'Medio'
  return 'Básico'
}

// Precios verificados con la cantidad real de monedas/diamantes de TikTok LIVE (diamond_count)
export const INITIAL_GIFT_CATALOG: GiftCatalogItem[] = [
  { id: 1, name: 'Rosa', points: 1, diamonds: 1, tiktokGiftId: 5655, category: 'Básico' },
  { id: 2, name: 'TikTok', points: 1, diamonds: 1, tiktokGiftId: 5269, category: 'Básico' },
  { id: 3, name: 'Gatito', points: 1, diamonds: 1, category: 'Básico' },
  { id: 4, name: 'Helado', points: 1, diamonds: 1, tiktokGiftId: 5827, category: 'Básico' },
  { id: 5, name: 'GG', points: 1, diamonds: 1, category: 'Básico' },
  { id: 6, name: 'Heart Me', points: 1, diamonds: 1, category: 'Básico' },
  { id: 7, name: 'Pesas', points: 1, diamonds: 1, category: 'Básico' },
  { id: 8, name: 'Chile', points: 1, diamonds: 1, category: 'Básico' },
  { id: 9, name: 'Tenis', points: 1, diamonds: 1, category: 'Básico' },
  { id: 10, name: 'Rosa Blanca', points: 1, diamonds: 1, category: 'Básico' },
  { id: 11, name: 'Fresa', points: 1, diamonds: 1, category: 'Básico' },
  { id: 12, name: 'Balón', points: 1, diamonds: 1, category: 'Básico' },
  { id: 13, name: 'Café', points: 1, diamonds: 1, category: 'Básico' },
  { id: 14, name: 'Paleta', points: 1, diamonds: 1, category: 'Básico' },
  { id: 15, name: 'Estrella', points: 1, diamonds: 1, category: 'Básico' },
  { id: 16, name: 'Aplauso', points: 1, diamonds: 1, category: 'Básico' },
  { id: 17, name: 'Naranja', points: 1, diamonds: 1, category: 'Básico' },
  { id: 18, name: 'Boba', points: 1, diamonds: 1, category: 'Básico' },
  { id: 19, name: 'Corazón', points: 5, diamonds: 5, tiktokGiftId: 5487, category: 'Básico' },
  { id: 20, name: 'Panda', points: 5, diamonds: 5, category: 'Básico' },
  { id: 21, name: 'Rosa x10', points: 10, diamonds: 10, tiktokGiftId: 5655, category: 'Básico' },
  { id: 22, name: 'Fuego', points: 10, diamonds: 10, category: 'Básico' },
  { id: 23, name: 'Perfume', points: 20, diamonds: 20, tiktokGiftId: 5658, category: 'Básico' },
  { id: 24, name: 'Dona', points: 30, diamonds: 30, category: 'Básico' },
  { id: 25, name: 'Gorra', points: 99, diamonds: 99, category: 'Básico' },
  { id: 26, name: 'Confeti', points: 100, diamonds: 100, tiktokGiftId: 5585, category: 'Medio' },
  { id: 27, name: 'Micrófono', points: 199, diamonds: 199, tiktokGiftId: 133120, category: 'Medio' },
  { id: 28, name: 'Gafas', points: 199, diamonds: 199, tiktokGiftId: 5509, category: 'Medio' },
  { id: 29, name: 'Corona', points: 299, diamonds: 299, category: 'Medio' },
  { id: 30, name: 'Dragón', points: 500, diamonds: 500, tiktokGiftId: 13072, category: 'Medio' },
  { id: 31, name: 'Pistola de Dinero', points: 500, diamonds: 500, category: 'Medio' },
  { id: 32, name: 'Cisne', points: 699, diamonds: 699, category: 'Medio' },
  { id: 33, name: 'Galaxia', points: 1000, diamonds: 1000, tiktokGiftId: 11046, category: 'Premium' },
  { id: 34, name: 'Fuego Artificial', points: 1088, diamonds: 1088, tiktokGiftId: 6090, category: 'Premium' },
  { id: 35, name: 'Diamante', points: 1099, diamonds: 1099, tiktokGiftId: 16286, category: 'Premium' },
  { id: 36, name: 'Auto Deportivo', points: 7000, diamonds: 7000, category: 'Premium' },
  { id: 37, name: 'Yate', points: 9888, diamonds: 9888, category: 'Premium' },
  { id: 38, name: 'Cohete', points: 10000, diamonds: 10000, tiktokGiftId: 6149, category: 'Premium' },
  { id: 39, name: 'Castillo', points: 20000, diamonds: 20000, tiktokGiftId: 6833, category: 'Premium' },
  { id: 40, name: 'León', points: 29999, diamonds: 29999, tiktokGiftId: 6369, category: 'Premium' },
  { id: 41, name: 'Universo TikTok', points: 44999, diamonds: 44999, tiktokGiftId: 9101, category: 'Premium' },
]

export const DEFAULT_TEAM_NAMES: Record<TeamId, string> = {
  rosa: 'Equipo Rosa',
  azul: 'Equipo Azul',
  morado: 'Equipo Morado',
}

/**
 * Devuelve los nombres personalizados de los equipos con respaldo seguro por defecto.
 */
export function getTeamNames(config?: Pick<EventConfigItem, 'teamNames'>): Record<TeamId, string> {
  const custom = config?.teamNames
  return {
    rosa: custom?.rosa?.trim() || DEFAULT_TEAM_NAMES.rosa,
    azul: custom?.azul?.trim() || DEFAULT_TEAM_NAMES.azul,
    morado: custom?.morado?.trim() || DEFAULT_TEAM_NAMES.morado,
  }
}

function normalizeGiftNameKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

/**
 * Selecciona un icono activador de 1 punto que no esté siendo usado por otro participante.
 * Si todos los de 1 punto del catálogo ya están ocupados, busca uno libre en los regalos remotos de TikTok
 * o elige el regalo libre de menor valor.
 */
export function pickUnusedActivationGift(
  participants: Pick<Participant, 'gift' | 'active'>[],
  giftCatalog: GiftCatalogItem[],
  remoteGifts: TikTokRemoteGift[] = [],
  excludeParticipantId?: number,
): { giftName: string; iconUrl?: string; newCatalogItem?: GiftCatalogItem } {
  const relevant = participants as Array<Pick<Participant, 'gift' | 'active'> & { id?: number }>
  const usedByActive = new Set(
    relevant
      .filter((p) => p.active && p.id !== excludeParticipantId)
      .map((p) => normalizeGiftNameKey(p.gift)),
  )
  const usedByAny = new Set(
    relevant
      .filter((p) => p.id !== excludeParticipantId)
      .map((p) => normalizeGiftNameKey(p.gift)),
  )

  const onePointCatalog = giftCatalog.filter(
    (g) => g.points === 1 || g.diamonds === 1,
  )

  // 1) Priorizar un icono de 1 pt libre en toda la sala; si no hay, al menos libre entre activos
  const freeOnePtAll = onePointCatalog.find((g) => !usedByAny.has(normalizeGiftNameKey(g.name)))
  if (freeOnePtAll) {
    return { giftName: freeOnePtAll.name, iconUrl: freeOnePtAll.iconUrl }
  }
  const freeOnePtActive = onePointCatalog.find((g) => !usedByActive.has(normalizeGiftNameKey(g.name)))
  if (freeOnePtActive) {
    return { giftName: freeOnePtActive.name, iconUrl: freeOnePtActive.iconUrl }
  }

  // 2) Buscar iconos de 1 moneda extraídos de TikTok que aún no se usen
  const freeRemoteOnePt = remoteGifts.find(
    (rg) =>
      rg.diamonds === 1 &&
      !usedByActive.has(normalizeGiftNameKey(rg.name)) &&
      !giftCatalog.some((g) => g.tiktokGiftId === rg.id),
  )
  if (freeRemoteOnePt) {
    const nextId = Math.max(0, ...giftCatalog.map((g) => g.id)) + 1
    const newCatalogItem: GiftCatalogItem = {
      id: nextId,
      name: freeRemoteOnePt.name,
      points: 1,
      diamonds: 1,
      category: 'Básico',
      iconUrl: freeRemoteOnePt.iconUrl,
      tiktokGiftId: freeRemoteOnePt.id,
    }
    return {
      giftName: newCatalogItem.name,
      iconUrl: newCatalogItem.iconUrl,
      newCatalogItem,
    }
  }

  // 3) Respaldo: regalo no usado ordenado por menor cantidad de puntos
  const byLowest = [...giftCatalog].sort((a, b) => a.points - b.points)
  const freeAny =
    byLowest.find((g) => !usedByAny.has(normalizeGiftNameKey(g.name))) ??
    byLowest.find((g) => !usedByActive.has(normalizeGiftNameKey(g.name))) ??
    byLowest[0]

  return {
    giftName: freeAny?.name ?? 'Rosa',
    iconUrl: freeAny?.iconUrl,
  }
}

export const INITIAL_GIFT_EVENTS: GiftEvent[] = []

const DEFAULT_DURATIONS: Record<EventName, number> = {
  Activaciones: 600,
  VS: 180,
  'Multi PK': 180,
  Equipos: 300,
  Metas: 300,
  'Papa Quemada': 30,
}

function createBaseConfig(event: EventName): EventConfigItem {
  return {
    durationSeconds: DEFAULT_DURATIONS[event],
    extraTimeSeconds: event === 'Metas' ? 30 : 15,
    roundsCount: event === 'VS' ? 5 : 3,
    extraLifeWinsThreshold: 3,
    revanchaEnabled: true,
    teamCount: 3,
    teamMembersLimit: 4,
    capacity: 60,
    tapTapEnabled: true,
    tapTapLikesPerPoint: 100,
    tapTapPointsValue: 10,
    cooldownSeconds: 5,
    keywords: 'antua, nico, xiomara',
    visualEffectMode: 'niebla_destello',
    manualLiveAdjustments: true,
    obsEffectsEnabled: true,
    multiplierFactor: event === 'Multi PK' ? 3 : 2,
    multiplierGiftThreshold: event === 'Metas' ? 300 : 100,
    goalMode: 'escenario',
    libreTarget: 25000,
    scenarioLevels: [1000, 2000, 5000],
    potatoStepGoal: 30,
    teamNames: { ...DEFAULT_TEAM_NAMES },
  }
}

function createBaseTimer(event: EventName): EventTimerState {
  return {
    durationSeconds: DEFAULT_DURATIONS[event],
    remainingSeconds: DEFAULT_DURATIONS[event],
    status: 'idle',
    round: 1,
  }
}

function createBaseMechanics(event: EventName): EventMechanicsState {
  return {
    fog: false,
    frozen: false,
    frozenScores: {},
    multiplierActive: false,
    multiplierSecondsLeft: 0,
    multiplierGiftProgress: 0,
    multiplierTargetGifts: event === 'Metas' ? 300 : 100,
    multiplierFactor: event === 'Multi PK' ? 3 : 2,
  }
}

function createBaseObsConfig(): ObsWidgetConfig {
  return {
    scale: 100,
    style: 'Coronas',
    showNames: true,
    showWinsMvp: true,
    enableFogFreeze: true,
  }
}

export const INITIAL_SESSIONS: SessionReportRecord[] = []

/**
 * Construye un estado inicial completo y consistente para el sistema en vivo.
 */
export function createInitialLiveState(): WowmediaLiveState {
  const timers = Object.fromEntries(EVENT_NAMES.map((e) => [e, createBaseTimer(e)])) as Record<
    EventName,
    EventTimerState
  >
  const mechanics = Object.fromEntries(EVENT_NAMES.map((e) => [e, createBaseMechanics(e)])) as Record<
    EventName,
    EventMechanicsState
  >
  const configs = Object.fromEntries(EVENT_NAMES.map((e) => [e, createBaseConfig(e)])) as Record<
    EventName,
    EventConfigItem
  >
  const obsWidgets = Object.fromEntries(EVENT_NAMES.map((e) => [e, createBaseObsConfig()])) as Record<
    EventName,
    ObsWidgetConfig
  >

  const participants = createInitialParticipants()

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    room: '@sweetdance_wow',
    rooms: createInitialRooms(participants),
    connected: false,
    collectionPaused: false,
    sessionSeconds: 0,
    totalEventsCount: 0,
    activeEvent: 'Activaciones',
    selectedEvent: 'Activaciones',
    participants,
    donorIconActivations: {},
    eventScores: {},
    giftCatalog: INITIAL_GIFT_CATALOG,
    giftEvents: INITIAL_GIFT_EVENTS,
    timers,
    mechanics,
    configs,
    obsWidgets,
    vs: {
      leftParticipantId: 1,
      rightParticipantId: 2,
      revanchasCount: 0,
    },
    multiPk: {
      slotsCount: 4,
      participantIds: [1, 2, 3, 4],
    },
    goals: {
      mode: 'escenario',
      representativeId: 1,
      libreTarget: 25000,
      scenarioLevel: 1,
      extraTimeAddedSeconds: 0,
    },
    potato: {
      currentTurnParticipantId: 1,
      currentRound: 1,
      roundGoal: 30,
      turnScore: 0,
      championParticipantId: null,
    },
    rankingCode: 'WOW-2478',
    sessions: INITIAL_SESSIONS,
    collectionHistory: [],
    extras: createInitialExtrasState(),
  }
}

export const DEFAULT_ROULETTE_CHALLENGES = [
  'Baile rápido 30s',
  'Saludo especial',
  'Doble puntos x2 (1 min)',
  'Cantar coro 15s',
  'Pose foto ganadora',
  'Reto sorpresa del chat',
  'Giro extra',
  'Invitar a un VS',
]

export const DEFAULT_ROULETTE_PRIZES = [
  'Corona VIP 5 min',
  'Elige la canción',
  'Saludo con mención',
  'Doble puntos x2',
  'Foto especial',
  'Seguir de vuelta',
]

export const DEFAULT_ROULETTE_PUNISHMENTS = [
  'Sentadillas x10',
  'Sin reír 30s',
  'Voz grave 1 min',
  'Coreografía improvisada',
  'Reto de miradas',
  'Imitar un emoji',
]

/**
 * Crea el set inicial de cuadros de ruletas personalizadas para el apartado Extras.
 */
export function createInitialRoulettes(): CustomRoulette[] {
  return [
    {
      id: 'ruleta-retos',
      name: 'Retos del Live',
      mode: 'retos',
      styleId: 'classic',
      items: [...DEFAULT_ROULETTE_CHALLENGES],
      removeWinner: false,
      history: [],
      spinId: 0,
      spinStartAt: 0,
      startAngle: 0,
      targetAngle: 0,
      spinItems: [],
      winner: null,
      spinDurationMs: 3800,
      showTitleOnLive: true,
    },
    {
      id: 'ruleta-premios',
      name: 'Premios Sorpresa',
      mode: 'personalizada',
      styleId: 'gold',
      items: [...DEFAULT_ROULETTE_PRIZES],
      removeWinner: false,
      history: [],
      spinId: 0,
      spinStartAt: 0,
      startAngle: 0,
      targetAngle: 0,
      spinItems: [],
      winner: null,
      spinDurationMs: 3800,
      showTitleOnLive: true,
    },
    {
      id: 'ruleta-participantes',
      name: 'Participantes Activas',
      mode: 'participantes',
      styleId: 'tiktok',
      items: [],
      removeWinner: false,
      history: [],
      spinId: 0,
      spinStartAt: 0,
      startAngle: 0,
      targetAngle: 0,
      spinItems: [],
      winner: null,
      spinDurationMs: 3800,
      showTitleOnLive: true,
    },
  ]
}

/**
 * Valores predeterminados del apartado Extras (ruletas personalizadas, tap-taps y notas rápidas).
 */
export function createInitialExtrasState(): ExtrasState {
  const roulettes = createInitialRoulettes()
  return {
    rouletteMode: 'retos',
    rouletteItems: [...DEFAULT_ROULETTE_CHALLENGES],
    rouletteRemoveWinner: false,
    rouletteHistory: [],
    rouletteSpinId: 0,
    rouletteSpinStartAt: 0,
    rouletteStartAngle: 0,
    rouletteTargetAngle: 0,
    rouletteSpinItems: [],
    rouletteWinner: null,
    roulettes,
    activeRouletteId: roulettes[0].id,
    tapTapTarget: 10000,
    tapTapManualOffset: 0,
    tapTapReward: 'Reto sorpresa en vivo',
    tapTapSource: 'session',
    tapTapShowTopUsers: true,
    expressDuration: 60,
    expressRemaining: 60,
    expressStatus: 'idle',
    expressEndsAt: undefined,
    raffleWinnerId: null,
    diceValue: 6,
    coinSide: 'Cara',
    lastQuickAction: null,
    lastQuickActionAt: 0,
    quickNotes: [
      { id: 'note-1', text: 'Meta de 10k Tap-Taps para baile grupal', done: false },
      { id: 'note-2', text: 'Recordar seguir y compartir el LIVE', done: false },
    ],
  }
}

/**
 * Construye una entrada estandarizada de historial de recaudación y la antepone conservando un límite seguro.
 */
export function appendCollectionHistory(
  current: CollectionHistoryEntry[] | undefined,
  entry: Omit<CollectionHistoryEntry, 'id' | 'timestamp' | 'timeLabel'> & {
    id?: string
    timestamp?: string
    timeLabel?: string
  },
  limit = 1000,
): CollectionHistoryEntry[] {
  const now = new Date()
  const timeLabel =
    entry.timeLabel ??
    [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((n) => String(n).padStart(2, '0'))
      .join(':')

  const nextItem: CollectionHistoryEntry = {
    ...entry,
    id: entry.id ?? `hist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: entry.timestamp ?? now.toISOString(),
    timeLabel,
  }

  return [nextItem, ...(current ?? [])].slice(0, limit)
}

/**
 * Genera el desglose de recaudación por participante activo para guardar cortes o finales de ronda.
 */
export function buildParticipantBreakdown(participants: Participant[]): SessionParticipantBreakdown[] {
  return participants
    .filter((p) => p.active || p.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((p) => ({
      id: p.id,
      name: p.name,
      user: p.user,
      score: p.score,
      wins: p.wins,
    }))
}

/**
 * Formatea segundos como MM:SS (o HH:MM:SS cuando showHours = true).
 */
export function formatClock(totalSeconds: number, showHours = false): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(safe / 3600)
  const mins = Math.floor((safe % 3600) / 60)
  const secs = safe % 60
  if (showHours || hours > 0) {
    return [hours, mins, secs].map((v) => String(v).padStart(2, '0')).join(':')
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

/**
 * Convierte una cadena "MM:SS" o número de segundos en segundos enteros válidos.
 */
export function parseClockToSeconds(input: string, fallbackSeconds = 180): number {
  const trimmed = input.trim()
  if (!trimmed) return fallbackSeconds
  if (/^\d+$/.test(trimmed)) {
    return Math.max(5, Math.min(35999, Number(trimmed)))
  }
  const parts = trimmed.split(':').map((part) => Number(part))
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return fallbackSeconds
  if (parts.length === 2) {
    return Math.max(5, Math.min(35999, parts[0] * 60 + parts[1]))
  }
  if (parts.length === 3) {
    return Math.max(5, Math.min(35999, parts[0] * 3600 + parts[1] * 60 + parts[2]))
  }
  return fallbackSeconds
}

/**
 * Devuelve el puntaje vigente para una dinámica específica:
 * - En Activaciones devuelve `participant.score` (tabla acumulada de todo el live).
 * - En VS, Multi PK, Equipos, Metas y Papa Quemada devuelve su puntaje propio reiniciable.
 */
export function getParticipantEventScore(
  state: Pick<WowmediaLiveState, 'eventScores'>,
  event: EventName,
  participant: Pick<Participant, 'id' | 'score'>,
): number {
  if (event === 'Activaciones') return participant.score
  return state.eventScores?.[event]?.[participant.id] ?? 0
}

/**
 * Suma puntos al marcador propio de una dinámica competitiva (sin alterar Activaciones).
 */
export function addToEventScores(
  eventScores: EventScoresMap | undefined,
  event: EventName,
  participantId: number,
  delta: number,
  absolute = false,
): EventScoresMap {
  if (event === 'Activaciones' || participantId <= 0) {
    return eventScores ?? {}
  }
  const compEvent = event as CompetitionEventName
  const prevBoard = eventScores?.[compEvent] ?? {}
  const prevVal = prevBoard[participantId] ?? 0
  const nextVal = Math.max(0, absolute ? delta : prevVal + delta)
  return {
    ...(eventScores ?? {}),
    [compEvent]: {
      ...prevBoard,
      [participantId]: nextVal,
    },
  }
}

/**
 * Reinicia a 0 el marcador propio de una dinámica competitiva sin tocar Activaciones.
 */
export function resetEventScoreBoard(
  eventScores: EventScoresMap | undefined,
  event: EventName,
): EventScoresMap {
  if (event === 'Activaciones') return eventScores ?? {}
  return {
    ...(eventScores ?? {}),
    [event as CompetitionEventName]: {},
  }
}

/**
 * Resuelve los slots configurables de Multi PK respetando la cantidad exacta elegida por el operador.
 * Si el estado aún no tiene `multiPk` configurado (compatibilidad hacia atrás), toma los primeros activos.
 */
export function resolveMultiPkParticipants(
  state: Pick<WowmediaLiveState, 'participants' | 'multiPk'>,
): {
  slotsCount: number
  slots: Array<Participant | null>
  assigned: Participant[]
} {
  const active = state.participants.filter((p) => p.active)
  const rawCount = state.multiPk?.slotsCount
  const slotsCount =
    typeof rawCount === 'number' && Number.isFinite(rawCount)
      ? Math.max(2, Math.min(12, Math.round(rawCount)))
      : Math.max(2, Math.min(8, active.length || 4))

  const hasSavedSlots = Array.isArray(state.multiPk?.participantIds)
  const savedIds = hasSavedSlots
    ? state.multiPk!.participantIds
    : active.slice(0, slotsCount).map((p) => p.id)

  const seen = new Set<number>()
  const slots: Array<Participant | null> = Array.from({ length: slotsCount }, (_, idx) => {
    const id = savedIds[idx] ?? 0
    if (!id || seen.has(id)) return null
    const found = active.find((p) => p.id === id)
    if (!found) return null
    seen.add(id)
    return found
  })

  const assigned = slots.filter((p): p is Participant => Boolean(p))
  return { slotsCount, slots, assigned }
}

/**
 * Obtiene el puntaje que debe mostrarse en un widget OBS considerando el estado de Congelados.
 */
export function getObsVisibleScore(
  participant: Participant,
  mechanics: EventMechanicsState,
  baseScore?: number,
): number {
  if (mechanics.frozen && participant.id in mechanics.frozenScores) {
    return mechanics.frozenScores[participant.id]
  }
  return baseScore ?? participant.score
}

/**
 * Calcula porcentajes, diferencia y líder real del duelo VS sin valores fijos.
 */
export function computeVsMetrics(leftScore: number, rightScore: number) {
  const total = leftScore + rightScore
  const leftPercent = total > 0 ? Number(((leftScore / total) * 100).toFixed(1)) : 50
  const rightPercent = total > 0 ? Number((100 - leftPercent).toFixed(1)) : 50
  const diff = Math.abs(leftScore - rightScore)
  const leader: 'left' | 'right' | 'tie' =
    leftScore > rightScore ? 'left' : rightScore > leftScore ? 'right' : 'tie'
  return { total, leftPercent, rightPercent, diff, leader }
}

/**
 * Normaliza un @usuario donador para usarlo como clave estable en reglas y activaciones.
 */
export function normalizeDonorHandleKey(donorHandle: string): string {
  const cleaned = donorHandle.trim().toLowerCase().replace(/^@+/, '')
  return cleaned ? `@${cleaned}` : ''
}

function normalizeMatchKey(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^@+/, '')
    .trim()
}

/**
 * Busca si un regalo coincide con el icono activador único asignado a una participante activa.
 * En VS y Multi PK, si varias reservas comparten el mismo icono pero solo una compite en la
 * dinámica actual, prioriza a la competidora en juego.
 */
export function findParticipantByTriggerIcon(
  state: Pick<
    WowmediaLiveState,
    'participants' | 'giftCatalog' | 'activeEvent' | 'vs' | 'multiPk'
  >,
  input: {
    giftName: string
    tiktokGiftId?: number
  },
): Participant | null {
  const active = state.participants.filter((p) => p.active)
  if (active.length === 0) return null

  const giftKey = normalizeMatchKey(input.giftName)
  const matchedCatalog =
    (input.tiktokGiftId
      ? (state.giftCatalog.find(
          (g) => g.tiktokGiftId === input.tiktokGiftId && !/\b[x×]\s*\d+\b/i.test(g.name),
        ) ?? state.giftCatalog.find((g) => g.tiktokGiftId === input.tiktokGiftId))
      : undefined) ??
    (giftKey ? state.giftCatalog.find((g) => normalizeMatchKey(g.name) === giftKey) : undefined)

  const iconCandidates = active.filter((p) => {
    const pGiftKey = normalizeMatchKey(p.gift)
    if (!pGiftKey) return false
    if (giftKey && pGiftKey === giftKey) return true
    if (matchedCatalog && pGiftKey === normalizeMatchKey(matchedCatalog.name)) return true
    if (input.tiktokGiftId) {
      const pCatalog = state.giftCatalog.find((g) => normalizeMatchKey(g.name) === pGiftKey)
      if (pCatalog?.tiktokGiftId === input.tiktokGiftId) return true
    }
    return false
  })

  if (iconCandidates.length === 1) {
    return iconCandidates[0]
  }

  if (iconCandidates.length > 1) {
    let competingIds: Set<number> | null = null
    if (state.activeEvent === 'VS' && state.vs) {
      competingIds = new Set(
        [state.vs.leftParticipantId, state.vs.rightParticipantId].filter((id) => id > 0),
      )
    } else if (state.activeEvent === 'Multi PK' && state.multiPk) {
      const assigned = resolveMultiPkParticipants({
        participants: active,
        multiPk: state.multiPk,
      }).assigned
      competingIds = new Set(assigned.map((p) => p.id))
    }

    if (competingIds && competingIds.size > 0) {
      const competingCandidates = iconCandidates.filter((p) => competingIds.has(p.id))
      if (competingCandidates.length === 1) {
        return competingCandidates[0]
      }
    }
  }

  return null
}

/**
 * Indica si un regalo específico corresponde al icono activador configurado para esa participante.
 */
export function isGiftTriggerIconForParticipant(
  participant: Participant,
  giftCatalog: WowmediaLiveState['giftCatalog'],
  input: {
    giftName: string
    tiktokGiftId?: number
  },
): boolean {
  const pGiftKey = normalizeMatchKey(participant.gift)
  if (!pGiftKey) return false
  const giftKey = normalizeMatchKey(input.giftName)
  if (giftKey && pGiftKey === giftKey) return true

  const matchedCatalog =
    (input.tiktokGiftId
      ? (giftCatalog.find(
          (g) => g.tiktokGiftId === input.tiktokGiftId && !/\b[x×]\s*\d+\b/i.test(g.name),
        ) ?? giftCatalog.find((g) => g.tiktokGiftId === input.tiktokGiftId))
      : undefined) ??
    (giftKey ? giftCatalog.find((g) => normalizeMatchKey(g.name) === giftKey) : undefined)

  if (matchedCatalog && pGiftKey === normalizeMatchKey(matchedCatalog.name)) return true
  if (input.tiktokGiftId) {
    const pCatalog = giftCatalog.find((g) => normalizeMatchKey(g.name) === pGiftKey)
    if (pCatalog?.tiktokGiftId === input.tiktokGiftId) return true
  }
  return false
}

/**
 * Cuenta cuántos donadores distintos tienen activada a cada participante activa mediante su icono.
 */
export function countDonorIconActivationsByParticipant(
  activations: Record<string, number> | undefined,
  activeParticipants: Participant[],
): Record<number, number> {
  const counts: Record<number, number> = {}
  if (!activations) return counts
  const activeIds = new Set(activeParticipants.filter((p) => p.active).map((p) => p.id))
  for (const participantId of Object.values(activations)) {
    if (activeIds.has(participantId)) {
      counts[participantId] = (counts[participantId] ?? 0) + 1
    }
  }
  return counts
}

export type GiftRoutingResult = {
  participant: Participant | null
  reason: GiftEvent['activationSource'] | null
  /** true cuando el regalo recibido coincide con el icono activador y debe activar/cambiar al donador. */
  triggeredIcon: boolean
}

/**
 * Devuelve los segundos restantes reales usando `endsAt` cuando el temporizador está corriendo,
 * evitando saltos hacia atrás o desfases entre el panel y OBS/TikTok Studio.
 */
export function getLiveRemainingSeconds(timer: EventTimerState, nowMs = Date.now()): number {
  if (timer.status === 'running' && typeof timer.endsAt === 'number' && Number.isFinite(timer.endsAt)) {
    return Math.max(0, Math.ceil((timer.endsAt - nowMs) / 1000))
  }
  return Math.max(0, Math.round(Number.isFinite(timer.remainingSeconds) ? timer.remainingSeconds : 0))
}

/**
 * Indica si la dinámica Metas está activa y con recolección habilitada.
 * Antes de iniciar ('idle') o en pausa no suma; una vez iniciada ('running'),
 * sigue recaudando incluso tras acabar el tiempo ('finished') hasta cambiar de participante o reiniciar.
 */
export function isMetasCollecting(
  state: Partial<Pick<WowmediaLiveState, 'activeEvent' | 'timers' | 'collectionPaused'>>,
): boolean {
  if (state.activeEvent !== 'Metas') return false
  if (state.collectionPaused) return false
  const status = state.timers?.Metas?.status
  return status === 'running' || status === 'finished'
}

/**
 * Resuelve automáticamente a qué participante activa pertenece un regalo recibido:
 * - En `Metas`: mientras la meta está corriendo, TODOS los regalos se acumulan en la
 *   representante activa sin mirar icono activador ni reglas previas. Si la meta no ha
 *   iniciado o está pausada/finalizada, no asigna puntos.
 * - En las demás dinámicas (`Activaciones`, `VS`, `Multi PK`, `Equipos`, `Papa Quemada`):
 *   1) Modo foco fijado por el operador (`autoAssignTargetId`).
 *   2) Regla de donador fijo (`donorAutoAssignRules`) creada con "Vincular todos".
 *   3) Icono activador único enviado por el donador (activa/cambia su vinculación para regalos grandes).
 *   4) Destinatario directo enviado por TikTok (`receiverUser` / `receiverName`).
 *   5) Activación vigente por icono (`donorIconActivations`) de este donador en la ronda actual.
 *   6) Coincidencia por `@donador` (auto-regalo).
 */
export function resolveGiftRouting(
  state: Pick<
    WowmediaLiveState,
    | 'participants'
    | 'giftCatalog'
    | 'autoAssignTargetId'
    | 'donorAutoAssignRules'
    | 'donorIconActivations'
  > &
    Partial<Pick<WowmediaLiveState, 'activeEvent' | 'vs' | 'multiPk' | 'goals' | 'timers' | 'collectionPaused'>>,
  input: {
    donorHandle: string
    giftName: string
    tiktokGiftId?: number
    receiverUser?: string
    receiverName?: string
  },
): GiftRoutingResult {
  const active = state.participants.filter((p) => p.active)
  if (active.length === 0) {
    return { participant: null, reason: null, triggeredIcon: false }
  }

  // Regla exclusiva de Metas: solo recolecta mientras está en 'running' y TODOS los regalos
  // van directo a la representante en turno, ignorando por completo el icono activador.
  if (state.activeEvent === 'Metas') {
    if (!isMetasCollecting(state)) {
      return { participant: null, reason: null, triggeredIcon: false }
    }
    const rep =
      (state.goals?.representativeId
        ? active.find((p) => p.id === state.goals?.representativeId)
        : undefined) ?? active[0]
    return { participant: rep ?? null, reason: rep ? 'metas_all_gifts' : null, triggeredIcon: false }
  }

  if (state.autoAssignTargetId && state.autoAssignTargetId > 0) {
    const pinned = active.find((p) => p.id === state.autoAssignTargetId)
    if (pinned) {
      return {
        participant: pinned,
        reason: 'auto_focus',
        triggeredIcon: isGiftTriggerIconForParticipant(pinned, state.giftCatalog, input),
      }
    }
  }

  const donorRuleKey = input.donorHandle.trim().toLowerCase()
  const donorRuleKeyWithAt = normalizeDonorHandleKey(input.donorHandle)
  const mappedParticipantId =
    (donorRuleKeyWithAt ? state.donorAutoAssignRules?.[donorRuleKeyWithAt] : undefined) ??
    state.donorAutoAssignRules?.[donorRuleKey]
  if (mappedParticipantId && mappedParticipantId > 0) {
    const mapped = active.find((p) => p.id === mappedParticipantId)
    if (mapped) {
      return {
        participant: mapped,
        reason: 'donor_rule',
        triggeredIcon: isGiftTriggerIconForParticipant(mapped, state.giftCatalog, input),
      }
    }
  }

  // Evaluar primero el icono activador antes que la activación previa, para permitir cambiar de chica
  const triggerMatch = findParticipantByTriggerIcon(
    {
      participants: state.participants,
      giftCatalog: state.giftCatalog,
      activeEvent: state.activeEvent ?? 'Activaciones',
      vs: state.vs ?? { leftParticipantId: 0, rightParticipantId: 0, revanchasCount: 0 },
      multiPk: state.multiPk,
    },
    { giftName: input.giftName, tiktokGiftId: input.tiktokGiftId },
  )
  if (triggerMatch) {
    return { participant: triggerMatch, reason: 'trigger_icon', triggeredIcon: true }
  }

  const recvUserKey = input.receiverUser ? normalizeMatchKey(input.receiverUser) : ''
  const recvNameKey = input.receiverName ? normalizeMatchKey(input.receiverName) : ''
  if (recvUserKey || recvNameKey) {
    const byReceiver =
      (recvUserKey ? active.find((p) => normalizeMatchKey(p.user) === recvUserKey) : undefined) ??
      (recvNameKey ? active.find((p) => normalizeMatchKey(p.name) === recvNameKey) : undefined)
    if (byReceiver) {
      return { participant: byReceiver, reason: 'receiver', triggeredIcon: false }
    }
  }

  // Si el donador ya envió el icono activador antes en esta ronda, acreditar regalos más grandes a ella
  const activatedParticipantId =
    (donorRuleKeyWithAt ? state.donorIconActivations?.[donorRuleKeyWithAt] : undefined) ??
    state.donorIconActivations?.[donorRuleKey]
  if (activatedParticipantId && activatedParticipantId > 0) {
    const activated = active.find((p) => p.id === activatedParticipantId)
    if (activated) {
      return { participant: activated, reason: 'icon_activation', triggeredIcon: false }
    }
  }

  const donorKey = normalizeMatchKey(input.donorHandle)
  if (donorKey) {
    const byDonor = active.find((p) => normalizeMatchKey(p.user) === donorKey)
    if (byDonor) {
      return { participant: byDonor, reason: 'self_donor', triggeredIcon: false }
    }
  }

  return { participant: null, reason: null, triggeredIcon: false }
}

/**
 * Wrapper de compatibilidad que retorna únicamente la participante resuelta por `resolveGiftRouting`.
 */
export function resolveAutoAssignParticipant(
  state: Pick<
    WowmediaLiveState,
    | 'participants'
    | 'giftCatalog'
    | 'autoAssignTargetId'
    | 'donorAutoAssignRules'
    | 'donorIconActivations'
  > &
    Partial<Pick<WowmediaLiveState, 'activeEvent' | 'vs' | 'multiPk' | 'goals' | 'timers' | 'collectionPaused'>>,
  input: {
    donorHandle: string
    giftName: string
    tiktokGiftId?: number
    receiverUser?: string
    receiverName?: string
  },
): Participant | null {
  return resolveGiftRouting(state, input).participant
}

/**
 * Calcula el donador con mayor aporte acumulado dentro de un conjunto de regalos,
 * agrupando por @usuario único pero mostrando el nombre de cuenta (`donorName`).
 */
function findTopDonor(events: GiftEvent[]): { donor: string; points: number } | null {
  if (events.length === 0) return null
  const totals = new Map<string, { displayName: string; points: number }>()
  for (const ev of events) {
    const key = ev.donor.trim().toLowerCase()
    const displayName = ev.donorName?.trim() || ev.donor
    const prev = totals.get(key)
    totals.set(key, {
      displayName: ev.donorName?.trim() || prev?.displayName || displayName,
      points: (prev?.points ?? 0) + ev.points,
    })
  }
  let topDisplayName = events[0].donorName?.trim() || events[0].donor
  let topPoints = 0
  for (const entry of totals.values()) {
    if (entry.points > topPoints) {
      topDisplayName = entry.displayName
      topPoints = entry.points
    }
  }
  return { donor: topDisplayName, points: topPoints }
}

/**
 * Filtra los regalos recibidos pertenecientes exclusivamente a la sala especificada.
 */
export function filterRoomGiftEvents(giftEvents: GiftEvent[], room: string): GiftEvent[] {
  const roomKey = room.trim().toLowerCase()
  return giftEvents.filter((ev) => !ev.room || ev.room.trim().toLowerCase() === roomKey)
}

/**
 * Calcula el donador TOP MVP real a partir del registro de regalos.
 */
export function computeTopMvp(giftEvents: GiftEvent[]): { donor: string; points: number } {
  return findTopDonor(giftEvents) ?? { donor: 'Sin donaciones', points: 0 }
}

/**
 * Calcula el donador principal (Top MVP) para un participante específico dentro de una sala.
 */
export function computeParticipantTopMvp(
  giftEvents: GiftEvent[],
  participantId: number,
): { donor: string; points: number } | null {
  const playerEvents = giftEvents.filter((ev) => ev.participantId === participantId && ev.points > 0)
  return findTopDonor(playerEvents)
}

const SIMULATED_DONORS = [
  '@soyluis_27',
  '@marcela.g',
  '@elparce88',
  '@daniela_mx',
  '@carlos.pro',
  '@sofia.tiktok',
  '@mateo99_live',
  '@kathe.vip',
  '@julian_stream',
  '@valen.club',
]

/**
 * Selecciona aleatoriamente un regalo ponderado y un donador para simular envíos de TikTok Live.
 */
export function pickSimulatedGiftSample(catalog: GiftCatalogItem[]): {
  gift: GiftCatalogItem
  donor: string
} {
  const fallback: GiftCatalogItem = { id: 1, name: 'Rosa', points: 1, diamonds: 1, category: 'Básico' }
  if (catalog.length === 0) {
    return { gift: fallback, donor: SIMULATED_DONORS[0] }
  }

  // Dar mayor probabilidad a regalos básicos/medios y ocasionalmente premios grandes
  const weightedPool: GiftCatalogItem[] = []
  for (const item of catalog) {
    const weight = item.category === 'Básico' ? 5 : item.category === 'Medio' ? 3 : 1
    for (let i = 0; i < weight; i++) {
      weightedPool.push(item)
    }
  }

  const gift = weightedPool[Math.floor(Math.random() * weightedPool.length)] ?? catalog[0]
  const donor = SIMULATED_DONORS[Math.floor(Math.random() * SIMULATED_DONORS.length)]
  return { gift, donor }
}

/**
 * Calcula progreso, objetivo actual y etiqueta de nivel en el modo Metas.
 */
export function computeGoalProgress(
  score: number,
  mode: 'libre' | 'escenario',
  libreTarget: number,
  scenarioLevels: [number, number, number],
  scenarioLevel: 1 | 2 | 3 | 4,
) {
  const safeScore = Number.isFinite(score) ? Math.max(0, score) : 0
  if (mode === 'libre') {
    const safeLibre = Number.isFinite(libreTarget) ? libreTarget : 5000
    const target = Math.max(100, safeLibre)
    const percent = Math.min(100, Math.round((safeScore / target) * 100))
    return {
      label: `META LIBRE · ${target.toLocaleString('es-CO')} PTS`,
      nextLabel:
        safeScore >= target
          ? 'META COMPLETADA'
          : `FALTAN ${(target - safeScore).toLocaleString('es-CO')} PTS`,
      target,
      percent,
      completed: safeScore >= target,
      isFevertime: false,
    }
  }

  const [rawLv1, rawLv2, rawLv3] = scenarioLevels
  const lv1 = Math.max(100, Number.isFinite(rawLv1) ? rawLv1 : 1000)
  const lv2 = Math.max(100, Number.isFinite(rawLv2) ? rawLv2 : 2000)
  const lv3 = Math.max(100, Number.isFinite(rawLv3) ? rawLv3 : 5000)
  const cumulativeTargets = [lv1, lv1 + lv2, lv1 + lv2 + lv3]
  const safeLevel = (Math.min(4, Math.max(1, Math.round(Number(scenarioLevel) || 1))) as
    | 1
    | 2
    | 3
    | 4)

  if (safeLevel === 4) {
    const maxTarget = cumulativeTargets[2]
    return {
      label: 'FEVERTIME ∞ · TIEMPO EXTRA ACTIVO',
      nextLabel: 'TIEMPO EXTRA ACTIVO · SIN LÍMITE',
      target: Math.max(maxTarget, safeScore),
      percent: 100,
      completed: false,
      isFevertime: true,
    }
  }

  const currentTarget = cumulativeTargets[safeLevel - 1]
  const percent = Math.min(100, Math.round((safeScore / Math.max(1, currentTarget)) * 100))
  const nextLabel =
    safeLevel < 3 ? `PRÓXIMO · LV${safeLevel + 1}` : 'PRÓXIMO · FEVERTIME ∞'

  return {
    label: `LV${safeLevel} · META PROGRESIVA`,
    nextLabel,
    target: currentTarget,
    percent,
    completed: safeScore >= currentTarget,
    isFevertime: false,
  }
}

/**
 * Avanza automáticamente el nivel en modo Metas (Escenario) cuando el representante activo
 * alcanza los umbrales acumulados de LV1 / LV2 / LV3 y suma el tiempo extra correspondiente.
 */
export function advanceGoalLevelIfReached(
  state: WowmediaLiveState,
  nextParticipants: Participant[],
  nextEventScores = state.eventScores,
): {
  state: WowmediaLiveState
  levelsGained: number
  extraAdded: number
  newLevel: 1 | 2 | 3 | 4
} {
  const unchanged = {
    state: { ...state, participants: nextParticipants, eventScores: nextEventScores },
    levelsGained: 0,
    extraAdded: 0,
    newLevel: state.goals.scenarioLevel,
  }

  if (
    state.activeEvent !== 'Metas' ||
    state.goals.mode !== 'escenario' ||
    state.goals.scenarioLevel >= 4
  ) {
    return unchanged
  }

  const activeList = nextParticipants.filter((p) => p.active)
  const rep = activeList.find((p) => p.id === state.goals.representativeId) ?? activeList[0]
  if (!rep) return unchanged

  const repGoalScore = nextEventScores?.Metas?.[rep.id] ?? 0
  const [rawLv1, rawLv2, rawLv3] = state.configs.Metas.scenarioLevels
  const lv1 = Math.max(100, Number.isFinite(rawLv1) ? rawLv1 : 1000)
  const lv2 = Math.max(100, Number.isFinite(rawLv2) ? rawLv2 : 2000)
  const lv3 = Math.max(100, Number.isFinite(rawLv3) ? rawLv3 : 5000)
  const thresholds = [lv1, lv1 + lv2, lv1 + lv2 + lv3]
  const extraPerLevel = Math.max(0, Number(state.configs.Metas.extraTimeSeconds) || 0)

  let level = state.goals.scenarioLevel
  let levelsGained = 0
  let extraAdded = 0

  while (level <= 3 && repGoalScore >= thresholds[level - 1]) {
    level = (level + 1) as 1 | 2 | 3 | 4
    levelsGained += 1
    extraAdded += extraPerLevel
  }

  if (levelsGained === 0) return unchanged

  const prevTimer = state.timers.Metas
  const nowMs = Date.now()
  const baseRem = getLiveRemainingSeconds(prevTimer, nowMs)
  const nextRem = baseRem + extraAdded
  const nextEndsAt =
    prevTimer.status === 'running'
      ? Math.max(nowMs, prevTimer.endsAt ?? nowMs) + extraAdded * 1000
      : undefined
  return {
    state: {
      ...state,
      participants: nextParticipants,
      eventScores: nextEventScores,
      goals: {
        ...state.goals,
        scenarioLevel: level,
        extraTimeAddedSeconds: state.goals.extraTimeAddedSeconds + extraAdded,
      },
      timers: {
        ...state.timers,
        Metas: {
          ...prevTimer,
          remainingSeconds: nextRem,
          endsAt: nextEndsAt,
        },
      },
    },
    levelsGained,
    extraAdded,
    newLevel: level,
  }
}

/**
 * Calcula estadísticas de reportes filtradas por sala TikTok y ventana temporal.
 */
export function computeReportsSummary(
  state: WowmediaLiveState,
  roomFilter: string,
  rangeDays: 7 | 30 | 90,
) {
  const roomSessions = state.sessions.filter((s) => roomFilter === 'Todas' || s.room === roomFilter)
  const baseDiamonds = roomSessions.reduce((acc, s) => acc + s.diamonds, 0)
  const liveBonus =
    roomFilter === 'Todas' || roomFilter === state.room
      ? state.participants.filter((p) => p.active).reduce((acc, p) => acc + p.score, 0)
      : 0

  const multiplier = rangeDays === 7 ? 1 : rangeDays === 30 ? 2.8 : 6.4
  const totalDiamonds = Math.round(baseDiamonds * multiplier + liveBonus)
  const totalSessions = Math.max(1, Math.round(roomSessions.length * (rangeDays === 7 ? 1 : rangeDays === 30 ? 3 : 8)))
  const unassignedCount = state.giftEvents.filter((g) => g.participantId === 0).length
  const totalUnassigned =
    roomSessions.reduce((acc, s) => acc + s.unassignedCount, 0) +
    (roomFilter === 'Todas' || roomFilter === state.room ? unassignedCount : 0)

  const totalMinutes = Math.round((roomSessions.length * 175 + state.sessionSeconds / 60) * (rangeDays === 7 ? 1 : 2.2))
  const hours = Math.floor(totalMinutes / 60)
  const mins = totalMinutes % 60

  const topCreators = [...state.participants]
    .filter((p) => p.active)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)

  return {
    totalDiamonds,
    totalSessions,
    durationText: `${hours} h ${mins} min`,
    totalUnassigned,
    filteredSessions: roomSessions,
    topCreators,
  }
}

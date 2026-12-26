import type {
  CollectionHistoryEntry,
  CompetitionEventName,
  EventConfigItem,
  EventMechanicsState,
  EventName,
  EventScoresMap,
  EventTimerState,
  GiftCatalogItem,
  GiftEvent,
  ObsWidgetConfig,
  Participant,
  RoomInfo,
  SessionParticipantBreakdown,
  SessionReportRecord,
  TeamId,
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
  { name: 'Antua', user: '@antua.oficial', gift: 'León', score: 14920, wins: 2, teamId: 'rosa' },
  { name: 'Nico', user: '@nico.enlive', gift: 'Galaxia', score: 12480, wins: 1, teamId: 'rosa' },
  { name: 'Xiomara', user: '@xiomara.tv', gift: 'Rosa', score: 8750, wins: 2, teamId: 'azul' },
  { name: 'Victoria', user: '@victoriawow', gift: 'Perfume', score: 6320, wins: 1, teamId: 'azul' },
  { name: 'Valeria', user: '@valeria.live', gift: 'Confeti', score: 5940, wins: 1, teamId: 'morado' },
  { name: 'Camila', user: '@camila.wow', gift: 'Corazón', score: 4810, wins: 0, teamId: 'morado' },
]

const EXTRA_NAMES = ['Mariana', 'José', 'Luz', 'Mateo', 'Sofía', 'Diego', 'Valentina', 'Lucas']
const EXTRA_GIFTS = ['Rosa', 'Corazón', 'Perfume', 'Confeti', 'TikTok']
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
    potatoStatus: idx === 0 ? 'salvado' : idx === 1 ? 'turno' : idx === 3 ? 'eliminado' : 'espera',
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
  { id: 2, name: 'Corazón', points: 5, diamonds: 5, tiktokGiftId: 5487, category: 'Básico' },
  { id: 3, name: 'TikTok', points: 1, diamonds: 1, tiktokGiftId: 5269, category: 'Básico' },
  { id: 4, name: 'Helado', points: 1, diamonds: 1, tiktokGiftId: 5827, category: 'Básico' },
  { id: 5, name: 'Micrófono', points: 199, diamonds: 199, tiktokGiftId: 133120, category: 'Medio' },
  { id: 6, name: 'Confeti', points: 100, diamonds: 100, tiktokGiftId: 5585, category: 'Medio' },
  { id: 7, name: 'Perfume', points: 20, diamonds: 20, tiktokGiftId: 5658, category: 'Básico' },
  { id: 8, name: 'Gafas', points: 199, diamonds: 199, tiktokGiftId: 5509, category: 'Medio' },
  { id: 9, name: 'Rosa x10', points: 10, diamonds: 10, tiktokGiftId: 5655, category: 'Básico' },
  { id: 10, name: 'Corona', points: 299, diamonds: 299, category: 'Medio' },
  { id: 11, name: 'Fuego Artificial', points: 1088, diamonds: 1088, tiktokGiftId: 6090, category: 'Premium' },
  { id: 12, name: 'Diamante', points: 1099, diamonds: 1099, tiktokGiftId: 16286, category: 'Premium' },
  { id: 13, name: 'Galaxia', points: 1000, diamonds: 1000, tiktokGiftId: 11046, category: 'Premium' },
  { id: 14, name: 'Cohete', points: 10000, diamonds: 10000, tiktokGiftId: 6149, category: 'Premium' },
  { id: 15, name: 'León', points: 29999, diamonds: 29999, tiktokGiftId: 6369, category: 'Premium' },
  { id: 16, name: 'Castillo', points: 20000, diamonds: 20000, tiktokGiftId: 6833, category: 'Premium' },
  { id: 17, name: 'Dragón', points: 500, diamonds: 500, tiktokGiftId: 13072, category: 'Medio' },
  { id: 18, name: 'Universo TikTok', points: 44999, diamonds: 44999, tiktokGiftId: 9101, category: 'Premium' },
]

export const INITIAL_GIFT_EVENTS: GiftEvent[] = [
  { id: 1, donor: '@soyluis_27', gift: 'León', points: 29999, time: '20:41:08', participantId: 1, room: '@sweetdance_wow' },
  { id: 2, donor: '@marcela.g', gift: 'Galaxia', points: 1000, time: '20:40:52', participantId: 2, room: '@sweetdance_wow' },
  { id: 3, donor: '@elparce88', gift: 'Rosa x10', points: 10, time: '20:40:31', participantId: 3, room: '@sweetdance_wow' },
  { id: 4, donor: '@daniela_mx', gift: 'Perfume', points: 20, time: '20:39:56', participantId: 4, room: '@sweetdance_wow' },
  { id: 5, donor: '@carlos.pro', gift: 'Confeti', points: 100, time: '20:39:22', participantId: 0, room: '@sweetdance_wow' },
]

const DEFAULT_DURATIONS: Record<EventName, number> = {
  Activaciones: 600,
  VS: 180,
  'Multi PK': 180,
  Equipos: 300,
  Metas: 300,
  'Papa Quemada': 30,
}

const DEFAULT_REMAINING: Record<EventName, number> = {
  Activaciones: 600,
  VS: 105,
  'Multi PK': 105,
  Equipos: 208,
  Metas: 258,
  'Papa Quemada': 18,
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
  }
}

function createBaseTimer(event: EventName): EventTimerState {
  return {
    durationSeconds: DEFAULT_DURATIONS[event],
    remainingSeconds: DEFAULT_REMAINING[event],
    status: event === 'VS' ? 'running' : 'idle',
    round: event === 'Multi PK' ? 3 : event === 'Papa Quemada' ? 2 : 1,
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

  const initialHistory: CollectionHistoryEntry[] = INITIAL_GIFT_EVENTS.map((ev, idx) => {
    const p = participants.find((item) => item.id === ev.participantId)
    return {
      id: `hist-seed-${ev.id}`,
      timestamp: new Date(Date.now() - idx * 45000).toISOString(),
      timeLabel: ev.time,
      room: ev.room,
      mode: 'Activaciones',
      round: 1,
      kind: 'gift_tiktok',
      participantId: ev.participantId,
      participantName: p?.name ?? 'Sin asignar',
      participantUser: p?.user ?? '—',
      donorOrActor: ev.donor,
      detail: `Regalo ${ev.gift}`,
      pointsDelta: ev.points,
      resultingScore: p?.score,
    }
  })

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    room: '@sweetdance_wow',
    rooms: createInitialRooms(participants),
    connected: true,
    sessionSeconds: 4462, // 01:14:22
    totalEventsCount: 284,
    activeEvent: 'VS',
    selectedEvent: 'Activaciones',
    participants,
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
    goals: {
      mode: 'escenario',
      representativeId: 1,
      libreTarget: 25000,
      scenarioLevel: 2,
      extraTimeAddedSeconds: 0,
    },
    potato: {
      currentTurnParticipantId: 2,
      currentRound: 2,
      roundGoal: 60,
      turnScore: 34,
      championParticipantId: null,
    },
    rankingCode: 'WOW-2478',
    sessions: INITIAL_SESSIONS,
    collectionHistory: initialHistory,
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
 * Calcula el donador con mayor aporte acumulado dentro de un conjunto de regalos.
 */
function findTopDonor(events: GiftEvent[]): { donor: string; points: number } | null {
  if (events.length === 0) return null
  const totals = new Map<string, number>()
  for (const ev of events) {
    totals.set(ev.donor, (totals.get(ev.donor) ?? 0) + ev.points)
  }
  let topDonor = events[0].donor
  let topPoints = 0
  for (const [donor, points] of totals.entries()) {
    if (points > topPoints) {
      topDonor = donor
      topPoints = points
    }
  }
  return { donor: topDonor, points: topPoints }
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
  if (mode === 'libre') {
    const target = Math.max(100, libreTarget)
    const percent = Math.min(100, Math.round((score / target) * 100))
    return {
      label: `META LIBRE · ${target.toLocaleString('es-CO')} PTS`,
      nextLabel: score >= target ? 'META COMPLETADA' : `FALTAN ${(target - score).toLocaleString('es-CO')} PTS`,
      target,
      percent,
      completed: score >= target,
    }
  }

  const [lv1, lv2, lv3] = scenarioLevels
  const cumulativeTargets = [lv1, lv1 + lv2, lv1 + lv2 + lv3]
  if (scenarioLevel === 4) {
    const maxTarget = cumulativeTargets[2]
    return {
      label: 'FEVERTIME ∞ · TIEMPO EXTRA ACTIVO',
      nextLabel: 'MÁXIMO NIVEL ALCANZADO',
      target: Math.max(maxTarget, score),
      percent: 100,
      completed: true,
    }
  }

  const currentTarget = cumulativeTargets[scenarioLevel - 1]
  const percent = Math.min(100, Math.round((score / Math.max(1, currentTarget)) * 100))
  const nextLabel =
    scenarioLevel < 3 ? `PRÓXIMO · LV${scenarioLevel + 1}` : 'PRÓXIMO · FEVERTIME ∞'

  return {
    label: `LV${scenarioLevel} · META PROGRESIVA`,
    nextLabel,
    target: currentTarget,
    percent,
    completed: score >= currentTarget,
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

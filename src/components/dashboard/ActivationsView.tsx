'use client'

import { useEffect, useMemo, useState } from 'react'
import { ActivationsLiveOverlay } from '@/components/obs/ActivationsLiveOverlay'
import { LivePreviewStage } from '@/components/obs/LivePreviewStage'
import { computeTopMvp, filterRoomGiftEvents } from '@/lib/wowmedia-defaults'
import type {
  EventName,
  Participant,
  SessionReportRecord,
  TikTokRemoteGift,
  WowmediaLiveState,
} from '@/types/wowmedia'
import {
  HistoryModal,
  type RestoreManyRow,
  type RestoreParticipantPayload,
} from './HistoryModal'
import { TikTokGiftBrowserModal } from './TikTokGiftBrowserModal'
import {
  Avatar,
  Button,
  GiftBadgeIcon,
  Icon,
  ObsUrl,
  TikTokLogo,
  normalizeGiftKey,
  resolveGiftIconUrl,
} from './ui'

/**
 * Vista operativa en vivo para la dinámica Activaciones:
 * - Filtrado real de regalos por sala.
 * - Popover modal de iconos reales de TikTok con su precio exacto en monedas.
 * - Indicadores coherentes de Niebla, Congelados y Multiplicador.
 * - Controles rápidos (-100 / +100 / +500 / Ajuste), auto-asignación y reinicio de ronda.
 */
export function ActivationsView({
  state,
  isActive,
  flashParticipantId,
  onAdjust,
  onQuickAdjust,
  onAssignParticipantGift,
  onAutoAssignRoomGifts,
  onSetAutoAssignTarget,
  onLinkAllFromDonor,
  onRemoveDonorRule,
  onResetRound,
  onSyncParticipant,
  onSyncAllParticipants,
  syncingParticipantId,
  syncingAllParticipants,
  remoteGifts = [],
  loadingRemoteGifts = false,
  onRefreshRemoteGifts,
  onEditParticipants,
  onOpenCatalog,
  onOpenRegisterGift,
  onSaveSnapshot,
  onRestoreSnapshot,
  onRestoreParticipantScore,
  onRestoreManyScores,
  onActivate,
  onAssignGift,
  onToggleFog,
  onToggleFreeze,
  onActivateMultiplier,
}: {
  state: WowmediaLiveState
  isActive: boolean
  flashParticipantId: number | null
  onAdjust: (p: Participant) => void
  onQuickAdjust: (participantId: number, delta: number) => void
  onAssignParticipantGift: (
    participantId: number,
    giftName: string,
    iconUrl?: string,
    meta?: { tiktokGiftId?: number; diamonds?: number },
  ) => void
  onAutoAssignRoomGifts: () => void
  onSetAutoAssignTarget: (participantId: number | null) => void
  onLinkAllFromDonor: (donorHandle: string, participantId: number) => void
  onRemoveDonorRule: (donorKey: string) => void
  onResetRound: () => void
  onSyncParticipant: (participantId: number) => void
  onSyncAllParticipants: () => void
  syncingParticipantId: number | null
  syncingAllParticipants: boolean
  remoteGifts?: TikTokRemoteGift[]
  loadingRemoteGifts?: boolean
  onRefreshRemoteGifts?: () => void
  onEditParticipants: () => void
  onOpenCatalog: () => void
  onOpenRegisterGift: () => void
  onSaveSnapshot: (mode: EventName) => void
  onRestoreSnapshot: (session: SessionReportRecord) => void
  onRestoreParticipantScore: (payload: RestoreParticipantPayload) => void
  onRestoreManyScores: (room: string, rows: RestoreManyRow[], sourceLabel: string) => void
  onActivate: () => void
  onAssignGift: (eventId: number, participantId: number) => void
  onToggleFog: (event: EventName) => void
  onToggleFreeze: (event: EventName) => void
  onActivateMultiplier: (event: EventName) => void
}) {
  const [filter, setFilter] = useState<'Todos' | 'Vinculado' | 'Sin vincular' | 'Grandes (1k+)'>('Todos')
  const [query, setQuery] = useState('')
  const [participantSearch, setParticipantSearch] = useState('')
  const [pickingGiftFor, setPickingGiftFor] = useState<Participant | null>(null)
  const [showAllIconsBrowser, setShowAllIconsBrowser] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [showHistoryModal, setShowHistoryModal] = useState(false)
  const [showOverlayPreview, setShowOverlayPreview] = useState(false)
  const [simulateTikTokView, setSimulateTikTokView] = useState(false)

  // Cerrar modales flotantes con la tecla Escape
  useEffect(() => {
    if (!pickingGiftFor && !showHistoryModal && !showOverlayPreview) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPickingGiftFor(null)
        setShowHistoryModal(false)
        setShowOverlayPreview(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pickingGiftFor, showHistoryModal, showOverlayPreview])

  const active = useMemo(
    () => state.participants.filter((p) => p.active).sort((a, b) => b.score - a.score),
    [state.participants],
  )

  const filteredParticipants = useMemo(() => {
    const q = participantSearch.trim().toLowerCase()
    if (!q) return active
    return active.filter(
      (p) => p.name.toLowerCase().includes(q) || p.user.toLowerCase().includes(q),
    )
  }, [active, participantSearch])

  // Filtrar los regalos exclusivamente por la sala actual
  const roomEvents = useMemo(
    () => filterRoomGiftEvents(state.giftEvents, state.room),
    [state.giftEvents, state.room],
  )
  const topMvp = useMemo(() => computeTopMvp(roomEvents), [roomEvents])

  const unassignedCount = useMemo(
    () => roomEvents.filter((e) => e.participantId === 0).length,
    [roomEvents],
  )

  const pendingByDonor = useMemo(() => {
    const counts = new Map<string, number>()
    for (const ev of roomEvents) {
      if (ev.participantId !== 0) continue
      const k = ev.donor.trim().toLowerCase()
      const keyAt = k.startsWith('@') ? k : `@${k}`
      counts.set(keyAt, (counts.get(keyAt) ?? 0) + 1)
    }
    return counts
  }, [roomEvents])

  const donorRulesList = useMemo(() => {
    const rules = state.donorAutoAssignRules ?? {}
    return Object.entries(rules)
      .map(([donorKey, pId]) => {
        const person = active.find((p) => p.id === pId)
        if (!person) return null
        const sampleEv = roomEvents.find((ev) => {
          const k = ev.donor.trim().toLowerCase()
          return (k.startsWith('@') ? k : `@${k}`) === donorKey
        })
        return {
          donorKey,
          donorLabel: sampleEv?.donorName?.trim() || donorKey,
          participantName: person.name,
        }
      })
      .filter((x): x is { donorKey: string; donorLabel: string; participantName: string } =>
        Boolean(x),
      )
  }, [state.donorAutoAssignRules, active, roomEvents])

  const visibleEvents = useMemo(() => {
    const q = query.trim().toLowerCase()
    return roomEvents.filter((e) => {
      const matchesFilter =
        filter === 'Todos' ||
        (filter === 'Vinculado' && e.participantId > 0) ||
        (filter === 'Sin vincular' && e.participantId === 0) ||
        (filter === 'Grandes (1k+)' && e.points >= 1000)
      const matchesQuery =
        !q ||
        (e.donorName ?? '').toLowerCase().includes(q) ||
        e.donor.toLowerCase().includes(q) ||
        e.gift.toLowerCase().includes(q) ||
        (e.receiverName ?? '').toLowerCase().includes(q)
      return matchesFilter && matchesQuery
    })
  }, [roomEvents, filter, query])

  const timer = state.timers.Activaciones
  const mech = state.mechanics.Activaciones
  const multPct = Math.min(
    100,
    Math.round((mech.multiplierGiftProgress / Math.max(1, mech.multiplierTargetGifts)) * 100),
  )

  const quickAddSmall = mech.multiplierActive ? 100 * mech.multiplierFactor : 100
  const quickAddBig = mech.multiplierActive ? 500 * mech.multiplierFactor : 500

  return (
    <>
      <div className="page-heading compact">
        <div>
          <p className="eyebrow">Operación en vivo · Activaciones · {state.room}</p>
          <h1>Activaciones · Ronda {timer.round}</h1>
          <p>Regalos, iconos de TikTok, podio y puntajes filtrados por sala en tiempo real.</p>
        </div>
        <div className="heading-actions">
          <Button icon="monitor" onClick={() => setShowOverlayPreview(true)}>
            Vista previa TikTok
          </Button>
          <Button icon="history" onClick={() => setShowHistoryModal(true)}>
            Historial
          </Button>
          <Button icon="users" onClick={onEditParticipants}>
            Participantes ({active.length}/{state.participants.length})
          </Button>
          <Button icon="gift" onClick={() => setShowAllIconsBrowser(true)}>
            Iconos TikTok ({remoteGifts.length > 0 ? remoteGifts.length : state.giftCatalog.length})
          </Button>
          <Button
            icon="rotate"
            disabled={!isActive}
            onClick={() => setConfirmReset(true)}
          >
            Nueva ronda
          </Button>
          {isActive ? (
            <span className="live-pill">EN CURSO</span>
          ) : (
            <Button tone="primary" onClick={onActivate}>
              Activar Activaciones
            </Button>
          )}
        </div>
      </div>

      <ObsUrl event="Activaciones" />

      <section className="panel activations-timer-bar activations-mech-bar">
        <div className="activations-mult-progress">
          <span className="activations-mech-label">
            MULTIPLICADOR x{mech.multiplierFactor} · {mech.multiplierGiftProgress}/
            {mech.multiplierTargetGifts} regalos ({multPct}%)
          </span>
          <div
            className="mini-progress-track"
            title={`Multiplicador: ${mech.multiplierGiftProgress}/${mech.multiplierTargetGifts} regalos (${multPct}%)`}
          >
            <span style={{ width: `${Math.max(2, multPct)}%` }} className="mult-fill" />
          </div>
        </div>

        <div className="activations-timer-controls">
          <button
            type="button"
            className={`mini-mech-btn mech-fog ${mech.fog ? 'enabled' : ''}`}
            disabled={!isActive}
            onClick={() => onToggleFog('Activaciones')}
          >
            <Icon name="fog" size={14} /> Niebla
          </button>
          <button
            type="button"
            className={`mini-mech-btn mech-freeze ${mech.frozen ? 'enabled' : ''}`}
            disabled={!isActive}
            onClick={() => onToggleFreeze('Activaciones')}
          >
            <Icon name="snow" size={14} /> Congelados
          </button>
          <Button
            tone={mech.multiplierActive ? 'primary' : 'default'}
            icon="zap"
            disabled={!isActive}
            onClick={() => onActivateMultiplier('Activaciones')}
          >
            {mech.multiplierActive
              ? `x${mech.multiplierFactor} (${mech.multiplierSecondsLeft}s)`
              : `Activar x${mech.multiplierFactor} (${multPct}%)`}
          </Button>
        </div>
      </section>

      {(mech.fog || mech.frozen || mech.multiplierActive || !isActive) && (
        <div className="activations-effect-strip">
          {!isActive && (
            <span className="effect-chip preview">
              Vista previa — activa Activaciones para modificar puntajes o activar efectos
            </span>
          )}
          {mech.multiplierActive && (
            <span className="effect-chip mult">
              <Icon name="zap" size={13} /> Multiplicador x{mech.multiplierFactor} activo ({mech.multiplierSecondsLeft}s)
            </span>
          )}
          {mech.fog && (
            <span className="effect-chip fog">
              <Icon name="fog" size={13} /> Niebla activa: los puntajes están ocultos en OBS
            </span>
          )}
          {mech.frozen && (
            <span className="effect-chip freeze">
              <Icon name="snow" size={13} /> Marcador congelado en OBS (ves ambos valores aquí)
            </span>
          )}
        </div>
      )}

      <div className="live-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Participantes activos</h2>
              <p>
                {active.length} activos · {state.participants.length} en padrón de {state.room}
              </p>
            </div>
            <div className="panel-head-tools">
              <div className="search compact">
                <Icon name="search" size={14} />
                <input
                  value={participantSearch}
                  onChange={(e) => setParticipantSearch(e.target.value)}
                  placeholder="Filtrar participante"
                />
              </div>
              <Button
                icon="link"
                disabled={syncingAllParticipants}
                onClick={onSyncAllParticipants}
              >
                {syncingAllParticipants ? 'Vinculando…' : 'Vincular TikTok'}
              </Button>
              <Button tone="primary" onClick={onEditParticipants}>
                Gestionar 50+
              </Button>
            </div>
          </div>

          <div className="talent-list scrollable">
            {filteredParticipants.length === 0 ? (
              <div className="empty-state">
                <Icon name="search" size={20} />
                <strong>Sin coincidencias</strong>
                <span>Prueba con otro nombre o @usuario.</span>
              </div>
            ) : (
              filteredParticipants.map((p, i) => {
                const isFrozen = mech.frozen && p.id in mech.frozenScores
                return (
                  <div
                    className={`talent-row ${flashParticipantId === p.id ? 'flash-score' : ''}`}
                    key={p.id}
                  >
                    <span className={`rank ${i < 3 ? `rank-${i + 1}` : ''}`}>{i + 1}</span>
                    <Avatar person={p} size={38} />
                    <div className="talent-name">
                      <strong>
                        {p.name}
                        {p.isLive && <em className="participant-live-pill">LIVE</em>}
                        {p.verified && <em className="verified-badge" title="Cuenta verificada">✓</em>}
                      </strong>
                      <span className="participant-handle-meta">
                        <a
                          className={`tiktok-account-link ${p.tiktokLinked ? 'is-linked' : ''}`}
                          href={
                            p.tiktokUrl ||
                            `https://www.tiktok.com/${p.user.startsWith('@') ? p.user : `@${p.user}`}`
                          }
                          target="_blank"
                          rel="noreferrer"
                          title={`Abrir cuenta de ${p.name} en TikTok`}
                        >
                          {p.user}
                        </a>
                        {p.tiktokLinked ? (
                          <em className="linked-tag">Vinculada</em>
                        ) : (
                          <button
                            type="button"
                            className="mini-link-btn"
                            disabled={syncingParticipantId === p.id}
                            onClick={() => onSyncParticipant(p.id)}
                            title={`Vincular cuenta real de TikTok para ${p.name}`}
                          >
                            {syncingParticipantId === p.id ? 'Buscando…' : 'Vincular'}
                          </button>
                        )}
                      </span>
                    </div>

                    <div className="gift-icon-cell">
                      <button
                        type="button"
                        className={`gift-icon-trigger ${pickingGiftFor?.id === p.id ? 'active' : ''}`}
                        onClick={() => setPickingGiftFor(p)}
                        title={`${p.gift} — clic para vincular otro icono de TikTok`}
                      >
                        <GiftBadgeIcon
                          name={p.gift}
                          iconUrl={resolveGiftIconUrl(p.gift, state.giftCatalog, p.giftIconUrl)}
                          size={28}
                        />
                      </button>
                    </div>

                    <div className="score">
                      <strong>{p.score.toLocaleString('es-CO')}</strong>
                      <span>
                        {isFrozen
                          ? `OBS: ${mech.frozenScores[p.id].toLocaleString('es-CO')}`
                          : mech.fog
                            ? 'Oculto OBS'
                            : 'puntos'}
                      </span>
                    </div>

                    <div className="row-quick-actions">
                      <button
                        type="button"
                        className="quick-pts-btn minus"
                        disabled={!isActive}
                        onClick={() => onQuickAdjust(p.id, -100)}
                        title="Restar 100 pts"
                      >
                        −100
                      </button>
                      <button
                        type="button"
                        className="quick-pts-btn"
                        disabled={!isActive}
                        onClick={() => onQuickAdjust(p.id, 100)}
                        title={`Sumar ${quickAddSmall} pts a ${p.name}`}
                      >
                        +{quickAddSmall}
                      </button>
                      <button
                        type="button"
                        className="quick-pts-btn big"
                        disabled={!isActive}
                        onClick={() => onQuickAdjust(p.id, 500)}
                        title={`Sumar ${quickAddBig} pts a ${p.name}`}
                      >
                        +{quickAddBig}
                      </button>
                      <button
                        type="button"
                        className="adjust"
                        disabled={!isActive}
                        onClick={() => onAdjust(p)}
                      >
                        Ajustar
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </section>

        <section className="panel gift-log">
          <div className="panel-head events-head">
            <div>
              <h2>
                Registro de regalos · {state.room}{' '}
                {unassignedCount > 0 && (
                  <span className="unassigned-badge">{unassignedCount} sin asignar</span>
                )}
              </h2>
              <p>Filtrado automáticamente por la sala activa; asigna con un clic</p>
            </div>
            <div className="panel-head-tools">
              <div className="search compact">
                <Icon name="search" size={16} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar cuenta o regalo"
                />
              </div>
              <Button icon="plus" onClick={onOpenRegisterGift} disabled={!isActive}>
                Registrar
              </Button>
            </div>
          </div>

          <div className="quick-filters" style={{ flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            {(['Todos', 'Vinculado', 'Sin vincular', 'Grandes (1k+)'] as const).map((x) => (
              <button
                type="button"
                className={filter === x ? 'active' : ''}
                onClick={() => setFilter(x)}
                key={x}
              >
                {x}
                {x === 'Sin vincular' ? ` (${unassignedCount})` : ''}
              </button>
            ))}

            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>
                Auto-asignar nuevos a:
              </span>
              <select
                className="participant-select"
                value={state.autoAssignTargetId ?? 0}
                onChange={(e) => {
                  const nextId = Number(e.target.value)
                  onSetAutoAssignTarget(nextId > 0 ? nextId : null)
                }}
                disabled={!isActive}
                title="Elige Automático (por destinatario, icono único o @usuario) o fija una sola participante para recibir todos los regalos nuevos."
              >
                <option value={0}>Automático (destinatario / icono)</option>
                {active.map((p) => (
                  <option value={p.id} key={p.id}>
                    Solo {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {donorRulesList.length > 0 && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 6,
                marginBottom: 10,
                padding: '6px 10px',
                borderRadius: 10,
                background: 'var(--success-bg)',
                border: '1px solid var(--success-border)',
                fontSize: 12,
              }}
            >
              <strong style={{ color: 'var(--success-text)', fontSize: 11 }}>
                Donadores fijos:
              </strong>
              {donorRulesList.map((rule) => (
                <span
                  key={rule.donorKey}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '2px 8px',
                    borderRadius: 99,
                    background: '#fff',
                    border: '1px solid var(--success-border)',
                    color: 'var(--text-primary)',
                    fontWeight: 600,
                    fontSize: 11,
                  }}
                >
                  <span>
                    {rule.donorLabel} → {rule.participantName}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemoveDonorRule(rule.donorKey)}
                    disabled={!isActive}
                    title={`Quitar regla automática de ${rule.donorLabel}`}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--text-muted)',
                      padding: 0,
                      lineHeight: 1,
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          {unassignedCount > 0 && (
            <div className="unassigned">
              <span className="unassigned-icon">
                <Icon name="warning" size={16} />
              </span>
              <div>
                <strong>
                  {unassignedCount}{' '}
                  {unassignedCount === 1 ? 'regalo sin asignar' : 'regalos sin asignar'} en {state.room}
                </strong>
                <span>Auto-asigna por modo foco, destinatario, icono único o @usuario.</span>
              </div>
              <div className="unassigned-actions">
                <button type="button" onClick={onAutoAssignRoomGifts} disabled={!isActive}>
                  Auto-asignar
                </button>
                {filter !== 'Sin vincular' && (
                  <button type="button" onClick={() => setFilter('Sin vincular')}>
                    Ver pendientes
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Donador</th>
                  <th>Icono</th>
                  <th>Puntos</th>
                  <th>Hora</th>
                  <th>Participante</th>
                </tr>
              </thead>
              <tbody>
                {visibleEvents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="empty-table-cell">
                      No hay regalos registrados en {state.room} con este filtro.
                    </td>
                  </tr>
                ) : (
                  visibleEvents.map((e) => {
                    const donorLabel = e.donorName?.trim() || e.donor
                    const handleRaw = e.donor.startsWith('@') ? e.donor : `@${e.donor}`
                    const donorRuleKey = handleRaw.trim().toLowerCase()
                    const linkedRuleParticipantId = state.donorAutoAssignRules?.[donorRuleKey]
                    const isPinnedToThis =
                      e.participantId > 0 && linkedRuleParticipantId === e.participantId
                    const pendingForDonor = pendingByDonor.get(donorRuleKey) ?? 0
                    const assignedPersonName =
                      e.participantId > 0
                        ? active.find((p) => p.id === e.participantId)?.name
                        : undefined
                    return (
                    <tr key={e.id} className={e.participantId === 0 ? 'row-unassigned' : ''}>
                      <td>
                        <a
                          className="tiktok-account-link donor-link"
                          href={`https://www.tiktok.com/${encodeURIComponent(handleRaw).replace('%40', '@')}`}
                          target="_blank"
                          rel="noreferrer"
                          title={`Ver perfil de ${donorLabel} (${handleRaw}) en TikTok`}
                        >
                          <TikTokLogo size={11} />
                          <strong>{donorLabel}</strong>
                        </a>
                        {e.receiverName && (
                          <small
                            style={{
                              display: 'block',
                              fontSize: 11,
                              color: 'var(--text-muted)',
                              marginTop: 2,
                            }}
                          >
                            Para: {e.receiverName}
                          </small>
                        )}
                      </td>
                      <td>
                        <span className="destination gift-table-icon" title={e.gift}>
                          <GiftBadgeIcon
                            name={e.gift}
                            iconUrl={resolveGiftIconUrl(
                              e.gift,
                              state.giftCatalog,
                              e.giftIconUrl,
                              e.tiktokGiftId,
                              remoteGifts,
                            )}
                            size={24}
                          />
                        </span>
                      </td>
                      <td className="points">+{e.points.toLocaleString('es-CO')}</td>
                      <td className="time">{e.time}</td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                          <select
                            className={`participant-select ${e.participantId === 0 ? 'is-unassigned' : ''}`}
                            value={e.participantId}
                            onChange={(x) => onAssignGift(e.id, Number(x.target.value))}
                            disabled={!isActive}
                          >
                            <option value={0}>Sin asignar</option>
                            {active.map((p) => (
                              <option value={p.id} key={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>

                          {e.participantId > 0 && assignedPersonName && (
                            <button
                              type="button"
                              disabled={!isActive}
                              onClick={() => {
                                if (isPinnedToThis && pendingForDonor === 0) {
                                  onRemoveDonorRule(donorRuleKey)
                                } else {
                                  onLinkAllFromDonor(handleRaw, e.participantId)
                                }
                              }}
                              title={
                                isPinnedToThis && pendingForDonor === 0
                                  ? `Todos los regalos de ${donorLabel} van a ${assignedPersonName}. Clic para quitar.`
                                  : `Vincula todos los regalos pendientes de ${donorLabel} y sus próximos envíos a ${assignedPersonName}.`
                              }
                              style={{
                                border: `1px solid ${isPinnedToThis ? 'var(--success-border)' : 'var(--brand-200)'}`,
                                background: isPinnedToThis ? 'var(--success-bg)' : 'var(--brand-50)',
                                color: isPinnedToThis ? 'var(--success-text)' : 'var(--brand-700)',
                                borderRadius: 99,
                                padding: '2px 8px',
                                fontSize: 10.5,
                                fontWeight: 700,
                                lineHeight: 1.3,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {isPinnedToThis && pendingForDonor === 0
                                ? '✓ Fijo para este usuario (quitar)'
                                : pendingForDonor > 0
                                  ? `Vincular todos (+${pendingForDonor})`
                                  : 'Vincular todos los suyos'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Navegador completo de TODOS los iconos oficiales de TikTok con búsqueda, filtro de valor y asignación */}
      {(pickingGiftFor || showAllIconsBrowser) && (
        <TikTokGiftBrowserModal
          participants={state.participants}
          initialParticipantId={pickingGiftFor?.id ?? null}
          giftCatalog={state.giftCatalog}
          remoteGifts={remoteGifts}
          loadingRemote={loadingRemoteGifts}
          onRefreshRemote={() => onRefreshRemoteGifts?.()}
          onAssign={(participantId, gift) => {
            onAssignParticipantGift(participantId, gift.name, gift.iconUrl, {
              tiktokGiftId: gift.tiktokGiftId,
              diamonds: gift.diamonds,
            })
          }}
          onOpenManualCatalog={onOpenCatalog}
          onClose={() => {
            setPickingGiftFor(null)
            setShowAllIconsBrowser(false)
          }}
        />
      )}

      {/* Vista previa transparente del overlay vertical de Activaciones */}
      {showOverlayPreview && (
        <div className="modal-backdrop" onMouseDown={() => setShowOverlayPreview(false)}>
          <div
            className="overlay-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Vista previa del overlay Activaciones para TikTok Studio"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="gift-picker-modal-head">
              <div>
                <span>OVERLAY TRANSPARENTE ACTIVACIONES · {state.room}</span>
                <h3>Vista previa Activaciones para TikTok Studio</h3>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowOverlayPreview(false)}
                aria-label="Cerrar vista previa"
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            <div className="overlay-preview-toolbar">
              <small className="widget-mvp-note">
                MVP sala: {topMvp.donor} · {topMvp.points.toLocaleString('es-CO')} pts
              </small>
              <div className="overlay-preview-actions">
                <button
                  type="button"
                  className={`mini-mech-btn mech-fog ${mech.fog ? 'enabled' : ''}`}
                  disabled={!isActive}
                  onClick={() => onToggleFog('Activaciones')}
                >
                  <Icon name="fog" size={13} /> Niebla
                </button>
                <button
                  type="button"
                  className={`mini-mech-btn mech-freeze ${mech.frozen ? 'enabled' : ''}`}
                  disabled={!isActive}
                  onClick={() => onToggleFreeze('Activaciones')}
                >
                  <Icon name="snow" size={13} /> Congelados
                </button>
                <Button
                  tone={mech.multiplierActive ? 'primary' : 'default'}
                  icon="zap"
                  disabled={!isActive}
                  onClick={() => onActivateMultiplier('Activaciones')}
                >
                  {mech.multiplierActive
                    ? `x${mech.multiplierFactor} (${mech.multiplierSecondsLeft}s)`
                    : `x${mech.multiplierFactor}`}
                </Button>
                <button
                  type="button"
                  className={`btn btn-default ${simulateTikTokView ? 'is-tiktok' : ''}`}
                  onClick={() => setSimulateTikTokView((v) => !v)}
                >
                  <Icon name="monitor" size={14} />
                  {simulateTikTokView ? 'Modo operador' : 'Vista exacta TikTok'}
                </button>
              </div>
            </div>

            <div className="activation-vertical-preview-stage modal-stage">
              <LivePreviewStage room={state.room}>
                <ActivationsLiveOverlay
                  state={state}
                  operatorMode={!simulateTikTokView}
                  onSelectParticipant={
                    isActive && !simulateTikTokView
                      ? (p) => {
                          setShowOverlayPreview(false)
                          onAdjust(p)
                        }
                      : undefined
                  }
                />
              </LivePreviewStage>
            </div>
          </div>
        </div>
      )}

      {/* Modal reutilizable de historial de puntos */}
      {showHistoryModal && (
        <HistoryModal
          state={state}
          contextMode="Activaciones"
          onClose={() => setShowHistoryModal(false)}
          onSaveSnapshot={onSaveSnapshot}
          onRestoreSnapshot={onRestoreSnapshot}
          onRestoreParticipantScore={onRestoreParticipantScore}
          onRestoreManyScores={onRestoreManyScores}
        />
      )}

      {/* Modal de confirmación para iniciar nueva ronda de Activaciones */}
      {confirmReset && (
        <div className="modal-backdrop" onMouseDown={() => setConfirmReset(false)}>
          <section className="confirm-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
            <span className="confirm-icon">
              <Icon name="rotate" />
            </span>
            <h2>¿Iniciar nueva ronda en {state.room}?</h2>
            <p>
              Los puntajes de la ronda actual se guardarán como resumen en <strong>Reportes</strong> y volverán a{' '}
              <strong>0</strong>. Tus participantes, iconos y cuentas vinculadas de TikTok se conservarán intactos.
            </p>
            <div>
              <Button onClick={() => setConfirmReset(false)}>Cancelar</Button>
              <Button
                tone="primary"
                onClick={() => {
                  onResetRound()
                  setConfirmReset(false)
                }}
              >
                Guardar y reiniciar
              </Button>
            </div>
          </section>
        </div>
      )}
    </>
  )
}

'use client'

import { useMemo, useState } from 'react'
import { EVENT_NAMES, TIKTOK_ROOMS, formatClock } from '@/lib/wowmedia-defaults'
import type { CollectionHistoryEntry, CollectionHistoryKind, WowmediaLiveState } from '@/types/wowmedia'
import { Button, Icon } from './ui'

const KIND_LABELS: Record<CollectionHistoryKind, { label: string; tone: string }> = {
  gift_tiktok: { label: 'Regalo TikTok', tone: 'tiktok' },
  gift_manual: { label: 'Regalo manual', tone: 'manual' },
  adjust_manual: { label: 'Ajuste manual', tone: 'adjust' },
  tap_tap: { label: 'Tap-Tap', tone: 'taptap' },
  assign_gift: { label: 'Asignación', tone: 'assign' },
  round_finish: { label: 'Fin de ronda', tone: 'round' },
  round_reset: { label: 'Nueva ronda', tone: 'round' },
  backup_snapshot: { label: 'Respaldo', tone: 'backup' },
}

function formatIsoDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('es-CO', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

/**
 * Vista de Historial completo del proceso de recaudación y cortes de respaldo
 * para auditoría y recuperación ante cortes de luz o cierres inesperados.
 */
export function HistoryView({
  state,
  sessionSeconds,
  onCreateBackupSnapshot,
}: {
  state: WowmediaLiveState
  sessionSeconds: number
  onCreateBackupSnapshot: (reason: string) => void
}) {
  const [roomFilter, setRoomFilter] = useState<string>('Todas')
  const [kindFilter, setKindFilter] = useState<'Todos' | 'regalos' | 'ajustes' | 'taptap' | 'cortes'>('Todos')
  const [modeFilter, setModeFilter] = useState<string>('Todas')
  const [query, setQuery] = useState('')
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(
    state.sessions[0]?.id ?? null,
  )

  const roomOptions = useMemo(() => {
    const fromState = (state.rooms ?? []).map((r) => r.handle)
    const fromHistory = (state.collectionHistory ?? []).map((h) => h.room)
    return Array.from(new Set([...fromState, ...fromHistory, ...TIKTOK_ROOMS]))
  }, [state.rooms, state.collectionHistory])

  const activeParticipants = useMemo(
    () => state.participants.filter((p) => p.active).sort((a, b) => b.score - a.score),
    [state.participants],
  )
  const currentTotalPoints = useMemo(
    () => activeParticipants.reduce((sum, p) => sum + p.score, 0),
    [activeParticipants],
  )

  const filteredHistory = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (state.collectionHistory ?? []).filter((entry) => {
      if (roomFilter !== 'Todas' && entry.room.toLowerCase() !== roomFilter.toLowerCase()) {
        return false
      }
      if (modeFilter !== 'Todas' && entry.mode !== modeFilter) {
        return false
      }
      if (kindFilter === 'regalos' && entry.kind !== 'gift_tiktok' && entry.kind !== 'gift_manual' && entry.kind !== 'assign_gift') {
        return false
      }
      if (kindFilter === 'ajustes' && entry.kind !== 'adjust_manual') {
        return false
      }
      if (kindFilter === 'taptap' && entry.kind !== 'tap_tap') {
        return false
      }
      if (
        kindFilter === 'cortes' &&
        entry.kind !== 'backup_snapshot' &&
        entry.kind !== 'round_finish' &&
        entry.kind !== 'round_reset'
      ) {
        return false
      }
      if (!q) return true
      return (
        entry.participantName.toLowerCase().includes(q) ||
        entry.participantUser.toLowerCase().includes(q) ||
        entry.donorOrActor.toLowerCase().includes(q) ||
        entry.detail.toLowerCase().includes(q)
      )
    })
  }, [state.collectionHistory, roomFilter, kindFilter, modeFilter, query])

  const filteredSessions = useMemo(
    () =>
      state.sessions.filter(
        (s) => roomFilter === 'Todas' || s.room.toLowerCase() === roomFilter.toLowerCase(),
      ),
    [state.sessions, roomFilter],
  )

  const metrics = useMemo(() => {
    let addedPoints = 0
    let deductedPoints = 0
    let giftsCount = 0
    let adjustmentsCount = 0
    for (const item of filteredHistory) {
      if (item.pointsDelta > 0) addedPoints += item.pointsDelta
      if (item.pointsDelta < 0) deductedPoints += Math.abs(item.pointsDelta)
      if (item.kind === 'gift_tiktok' || item.kind === 'gift_manual') giftsCount += 1
      if (item.kind === 'adjust_manual') adjustmentsCount += 1
    }
    return {
      addedPoints,
      deductedPoints,
      netPoints: addedPoints - deductedPoints,
      giftsCount,
      adjustmentsCount,
      snapshotsCount: filteredSessions.length,
    }
  }, [filteredHistory, filteredSessions.length])

  function exportHistoryCsv() {
    const header = [
      'Fecha y hora',
      'Sala',
      'Dinámica',
      'Ronda',
      'Tipo',
      'Origen / Donador',
      'Participante',
      'Usuario',
      'Variación pts',
      'Acumulado después',
      'Detalle',
    ]
    const rows = filteredHistory.map((h: CollectionHistoryEntry) => [
      formatIsoDateTime(h.timestamp),
      h.room,
      h.mode,
      String(h.round),
      KIND_LABELS[h.kind]?.label ?? h.kind,
      h.donorOrActor,
      h.participantName,
      h.participantUser,
      String(h.pointsDelta),
      h.resultingScore !== undefined ? String(h.resultingScore) : '',
      h.detail,
    ])
    const csv =
      '\uFEFF' +
      [header, ...rows]
        .map((r) => r.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
        .join('\n')

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `wowmedia-historial-${roomFilter.replace('@', '')}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <div className="page-heading compact">
        <div>
          <p className="eyebrow">Respaldo continuo SQLite · Auditoría en vivo</p>
          <h1>Historial de recaudación</h1>
          <p>
            Todo el proceso de recaudación paso a paso, cortes de ronda y respaldo inmediato ante
            cortes de luz o cierres inesperados.
          </p>
        </div>
        <div className="heading-actions">
          <Button icon="download" onClick={exportHistoryCsv}>
            Exportar historial CSV
          </Button>
          <Button
            tone="primary"
            icon="check"
            onClick={() => onCreateBackupSnapshot('Respaldo manual por cierre o contingencia')}
          >
            Guardar corte ahora
          </Button>
        </div>
      </div>

      {/* Estado recuperado automáticamente desde SQLite */}
      <section className="panel history-recovery-card">
        <div className="history-recovery-head">
          <div className="history-recovery-title">
            <span className="history-shield-badge">
              <Icon name="check" size={16} />
            </span>
            <div>
              <span className="history-recovery-eyebrow">
                RESPALDO ACTIVO EN SQLITE · ÚLTIMO GUARDADO {formatIsoDateTime(state.updatedAt)}
              </span>
              <h2>
                Sesión recuperable en {state.room} · {state.activeEvent} (Ronda{' '}
                {state.timers[state.activeEvent].round})
              </h2>
            </div>
          </div>
          <div className="history-recovery-totals">
            <div>
              <small>Recaudación actual</small>
              <strong>{currentTotalPoints.toLocaleString('es-CO')} pts</strong>
            </div>
            <div>
              <small>Tiempo de sesión</small>
              <strong>{formatClock(sessionSeconds, true)}</strong>
            </div>
            <div>
              <small>Movimientos guardados</small>
              <strong>{(state.collectionHistory ?? []).length}</strong>
            </div>
          </div>
        </div>

        <div className="history-current-breakdown">
          {activeParticipants.length === 0 ? (
            <span className="history-muted-note">No hay participantes activos en esta sala.</span>
          ) : (
            activeParticipants.map((p, idx) => (
              <div className="history-player-chip" key={p.id}>
                <span className="history-player-rank">#{idx + 1}</span>
                <div>
                  <strong>{p.name}</strong>
                  <small>{p.user}</small>
                </div>
                <b>{p.score.toLocaleString('es-CO')} pts</b>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Filtros del historial */}
      <div className="filters history-filters">
        <label>
          <Icon name="live" size={15} />
          <select value={roomFilter} onChange={(e) => setRoomFilter(e.target.value)}>
            <option value="Todas">Todas las salas</option>
            {roomOptions.map((room) => (
              <option key={room} value={room}>
                {room}
              </option>
            ))}
          </select>
        </label>

        <label>
          <Icon name="trophy" size={15} />
          <select value={modeFilter} onChange={(e) => setModeFilter(e.target.value)}>
            <option value="Todas">Todas las dinámicas</option>
            {EVENT_NAMES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>

        <label>
          <Icon name="history" size={15} />
          <select
            value={kindFilter}
            onChange={(e) =>
              setKindFilter(e.target.value as 'Todos' | 'regalos' | 'ajustes' | 'taptap' | 'cortes')
            }
          >
            <option value="Todos">Todos los movimientos</option>
            <option value="regalos">Regalos y asignaciones</option>
            <option value="ajustes">Ajustes manuales</option>
            <option value="taptap">Tap-Tap / Likes</option>
            <option value="cortes">Cortes y rondas</option>
          </select>
        </label>

        <div className="search compact history-search">
          <Icon name="search" size={14} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar participante, @usuario o regalo"
          />
        </div>
      </div>

      {/* KPIs de recaudación del historial */}
      <div className="kpi-grid">
        {[
          [
            'diamond',
            'Recaudación neta',
            `${metrics.netPoints.toLocaleString('es-CO')} pts`,
            `+${metrics.addedPoints.toLocaleString('es-CO')} / -${metrics.deductedPoints.toLocaleString('es-CO')}`,
          ],
          ['gift', 'Regalos en bitácora', String(metrics.giftsCount), 'TikTok Live y manuales'],
          ['edit', 'Ajustes manuales', String(metrics.adjustmentsCount), 'Sumas, restas y correcciones'],
          ['history', 'Cortes y rondas', String(metrics.snapshotsCount), 'Respaldos y cierres guardados'],
        ].map((k, i) => (
          <div className="panel kpi" key={k[1]}>
            <div className={`kpi-icon kpi-${i}`}>
              <Icon name={k[0] as 'diamond' | 'gift' | 'edit' | 'history'} />
            </div>
            <span>{k[1]}</span>
            <strong>{k[2]}</strong>
            <small className={i === 0 ? 'positive' : ''}>{k[3]}</small>
          </div>
        ))}
      </div>

      <div className="history-layout-grid">
        {/* Proceso detallado paso a paso */}
        <section className="panel history-timeline-panel">
          <div className="panel-head">
            <div>
              <h2>Proceso detallado de recaudación</h2>
              <p>{filteredHistory.length} movimientos registrados en orden cronológico</p>
            </div>
          </div>

          <div className="table-wrap history-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Hora</th>
                  <th>Sala / Modo</th>
                  <th>Tipo</th>
                  <th>Origen / Motivo</th>
                  <th>Participante</th>
                  <th>Variación</th>
                  <th>Acumulado</th>
                </tr>
              </thead>
              <tbody>
                {filteredHistory.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="empty-table-cell">
                      No hay movimientos registrados con los filtros actuales.
                    </td>
                  </tr>
                ) : (
                  filteredHistory.map((item) => {
                    const kindMeta = KIND_LABELS[item.kind] ?? { label: item.kind, tone: 'assign' }
                    const isPositive = item.pointsDelta > 0
                    const isNegative = item.pointsDelta < 0
                    return (
                      <tr key={item.id}>
                        <td className="time" title={formatIsoDateTime(item.timestamp)}>
                          <div>{item.timeLabel}</div>
                          <small className="history-date-sub">
                            {new Date(item.timestamp).toLocaleDateString('es-CO', {
                              day: '2-digit',
                              month: 'short',
                            })}
                          </small>
                        </td>
                        <td>
                          <div className="history-room-cell">
                            <strong>{item.room}</strong>
                            <small>
                              {item.mode} · R{item.round}
                            </small>
                          </div>
                        </td>
                        <td>
                          <span className={`history-kind-pill tone-${kindMeta.tone}`}>
                            {kindMeta.label}
                          </span>
                        </td>
                        <td>
                          <div className="history-detail-cell">
                            <strong>{item.donorOrActor}</strong>
                            <small>{item.detail}</small>
                          </div>
                        </td>
                        <td>
                          <div className="history-participant-cell">
                            <strong>{item.participantName}</strong>
                            <small>{item.participantUser}</small>
                          </div>
                        </td>
                        <td
                          className={`points ${
                            isPositive ? 'is-plus' : isNegative ? 'is-minus' : 'is-neutral'
                          }`}
                        >
                          {isPositive
                            ? `+${item.pointsDelta.toLocaleString('es-CO')}`
                            : isNegative
                              ? item.pointsDelta.toLocaleString('es-CO')
                              : '—'}
                          {item.multiplierApplied && item.multiplierApplied > 1 ? (
                            <em className="history-mult-tag">x{item.multiplierApplied}</em>
                          ) : null}
                        </td>
                        <td className="history-accumulated">
                          {item.resultingScore !== undefined
                            ? `${item.resultingScore.toLocaleString('es-CO')} pts`
                            : '—'}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Cortes y rondas con desglose */}
        <section className="panel history-sessions-panel">
          <div className="panel-head">
            <div>
              <h2>Cortes y rondas guardadas</h2>
              <p>Haz clic en un registro para ver el desglose por participante</p>
            </div>
          </div>

          <div className="history-sessions-list">
            {filteredSessions.length === 0 ? (
              <div className="empty-state">
                <Icon name="history" size={20} />
                <strong>Sin cortes guardados</strong>
                <span>Usa &ldquo;Guardar corte ahora&rdquo; o finaliza una ronda.</span>
              </div>
            ) : (
              filteredSessions.map((ses) => {
                const isExpanded = expandedSessionId === ses.id
                const breakdown = ses.participantBreakdown ?? []
                return (
                  <div
                    key={ses.id}
                    className={`history-session-card ${isExpanded ? 'is-expanded' : ''}`}
                  >
                    <button
                      type="button"
                      className="history-session-trigger"
                      onClick={() => setExpandedSessionId(isExpanded ? null : ses.id)}
                    >
                      <div className="history-session-main">
                        <div className="history-session-top">
                          <strong>
                            {ses.room} · {ses.mode}
                          </strong>
                          <span
                            className={`history-status-pill status-${ses.status
                              .toLowerCase()
                              .replace(/\s+/g, '-')}`}
                          >
                            {ses.status}
                          </span>
                        </div>
                        <small>
                          {ses.dateLabel} · Duración {ses.durationLabel} · Ganadora: {ses.winner}
                        </small>
                        {ses.reason && <em className="history-session-reason">{ses.reason}</em>}
                      </div>
                      <div className="history-session-right">
                        <b>{ses.diamonds.toLocaleString('es-CO')} pts</b>
                        <Icon name="chevron" size={14} />
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="history-session-breakdown">
                        {breakdown.length === 0 ? (
                          <small className="history-muted-note">
                            Registro resumido ({ses.diamonds.toLocaleString('es-CO')} pts ·{' '}
                            {ses.unassignedCount} sin asignar).
                          </small>
                        ) : (
                          <ul>
                            {breakdown.map((row, idx) => (
                              <li key={row.id}>
                                <span>
                                  <b>#{idx + 1}</b> {row.name} <small>{row.user}</small>
                                </span>
                                <strong>{row.score.toLocaleString('es-CO')} pts</strong>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </section>
      </div>
    </>
  )
}

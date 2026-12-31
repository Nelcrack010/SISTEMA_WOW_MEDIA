'use client'

import { useMemo, useState } from 'react'
import {
  TIKTOK_ROOMS,
  computeReportsSummary,
  filterRoomGiftEvents,
} from '@/lib/wowmedia-defaults'
import type { EventName, SessionReportRecord, WowmediaLiveState } from '@/types/wowmedia'
import { Avatar, Button, Icon, copyTextToClipboard, useTikTokStudioTunnel } from './ui'

type ReportsTab = 'resumen' | 'sesiones' | 'ranking'

const MODE_BADGE_COLORS: Record<string, string> = {
  Activaciones: '#4f46e5',
  VS: '#e11d48',
  'Multi PK': '#0284c7',
  Equipos: '#7c3aed',
  Metas: '#d97706',
  'Papa Quemada': '#ea580c',
}

/**
 * Vista de Reportes reorganizada en pestañas claras (Resumen, Sesiones y Ranking público),
 * con filtros instantáneos por sala y rango de días, métricas reales por creadora/modo/donador,
 * desglose por sesión y exportación a Excel (CSV) / PDF.
 */
export function ReportsView({ state }: { state: WowmediaLiveState }) {
  const [appliedRoom, setAppliedRoom] = useState<string>(state.room || '@sweetdance_wow')
  const [appliedDays, setAppliedDays] = useState<7 | 30 | 90>(7)
  const [activeTab, setActiveTab] = useState<ReportsTab>('resumen')
  const [sessionSearch, setSessionSearch] = useState('')
  const [sessionModeFilter, setSessionModeFilter] = useState<'Todos' | EventName>('Todos')
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null)
  const [copiedCode, setCopiedCode] = useState(false)
  const [copiedPublicLink, setCopiedPublicLink] = useState(false)
  const { tunnel } = useTikTokStudioTunnel()

  const summary = useMemo(
    () => computeReportsSummary(state, appliedRoom, appliedDays),
    [state, appliedRoom, appliedDays],
  )

  const roomHandles = useMemo(() => {
    const fromState = (state.rooms ?? []).map((r) => r.handle)
    return Array.from(new Set([...fromState, ...TIKTOK_ROOMS]))
  }, [state.rooms])

  const accounts = useMemo(() => {
    return roomHandles.map((roomName) => {
      const roomSessions = state.sessions.filter((s) => s.room === roomName)
      const baseDiamonds = roomSessions.reduce((acc, s) => acc + s.diamonds, 0)
      const isLiveRoom = state.room === roomName && state.connected
      const liveScore = isLiveRoom
        ? state.participants.filter((p) => p.active).reduce((acc, p) => acc + p.score, 0)
        : 0
      const info = (state.rooms ?? []).find(
        (r) => r.handle.toLowerCase() === roomName.toLowerCase(),
      )
      return {
        room: roomName,
        name: info?.name || roomName,
        avatarUrl: info?.avatarUrl,
        status: isLiveRoom ? 'En vivo' : 'Disponible',
        isLive: isLiveRoom,
        sessionsCount: roomSessions.length + (isLiveRoom ? 1 : 0),
        diamonds: baseDiamonds + liveScore,
      }
    })
  }, [roomHandles, state.sessions, state.room, state.connected, state.participants, state.rooms])

  // Ranking real de creadoras (con todos los puntos actuales de la sala seleccionada)
  const realCreators = useMemo(() => {
    const list =
      appliedRoom === 'Todas'
        ? (state.rooms ?? []).flatMap((r) => r.participants.filter((p) => p.active))
        : state.room.toLowerCase() === appliedRoom.toLowerCase()
          ? state.participants.filter((p) => p.active)
          : ((state.rooms ?? []).find((r) => r.handle.toLowerCase() === appliedRoom.toLowerCase())
              ?.participants.filter((p) => p.active) ?? [])

    const sorted = [...list].sort((a, b) => b.score - a.score || b.wins - a.wins)
    return sorted.slice(0, 10)
  }, [appliedRoom, state.room, state.rooms, state.participants])

  const maxCreatorScore = Math.max(1, ...realCreators.map((c) => c.score))
  const totalCreatorsScore = realCreators.reduce((sum, c) => sum + c.score, 0)

  // Distribución real de diamantes por dinámica según las sesiones filtradas
  const modeBreakdown = useMemo(() => {
    const totals = new Map<string, { mode: string; diamonds: number; sessions: number }>()
    for (const s of summary.filteredSessions) {
      const prev = totals.get(s.mode) ?? { mode: s.mode, diamonds: 0, sessions: 0 }
      prev.diamonds += s.diamonds
      prev.sessions += 1
      totals.set(s.mode, prev)
    }
    return Array.from(totals.values()).sort((a, b) => b.diamonds - a.diamonds)
  }, [summary.filteredSessions])
  const modeMaxDiamonds = Math.max(1, ...modeBreakdown.map((m) => m.diamonds))

  // Top donadores reales desde los regalos de la sala seleccionada
  const topDonors = useMemo(() => {
    const events =
      appliedRoom === 'Todas'
        ? state.giftEvents
        : filterRoomGiftEvents(state.giftEvents, appliedRoom)
    const byDonor = new Map<
      string,
      { handle: string; displayName: string; points: number; gifts: number }
    >()
    for (const ev of events) {
      const handle = ev.donor.startsWith('@') ? ev.donor : `@${ev.donor}`
      const key = handle.toLowerCase()
      const prev = byDonor.get(key) ?? {
        handle,
        displayName: ev.donorName?.trim() || handle,
        points: 0,
        gifts: 0,
      }
      prev.points += ev.points
      prev.gifts += 1
      if (ev.donorName?.trim()) prev.displayName = ev.donorName.trim()
      byDonor.set(key, prev)
    }
    return Array.from(byDonor.values())
      .sort((a, b) => b.points - a.points)
      .slice(0, 8)
  }, [appliedRoom, state.giftEvents])

  // Filtrado de sesiones en la pestaña Sesiones
  const visibleSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase()
    return summary.filteredSessions.filter((s) => {
      if (sessionModeFilter !== 'Todos' && s.mode !== sessionModeFilter) return false
      if (!q) return true
      return (
        s.dateLabel.toLowerCase().includes(q) ||
        s.room.toLowerCase().includes(q) ||
        s.mode.toLowerCase().includes(q) ||
        s.winner.toLowerCase().includes(q) ||
        (s.reason ?? '').toLowerCase().includes(q)
      )
    })
  }, [summary.filteredSessions, sessionSearch, sessionModeFilter])

  function exportExcelCsv() {
    const header = ['Fecha', 'Sala', 'Modo', 'Duración', 'Diamantes', 'Ganadora', 'Estado']
    const rows = summary.filteredSessions.map((s) => [
      s.dateLabel,
      s.room,
      s.mode,
      s.durationLabel,
      String(s.diamonds),
      s.winner,
      s.status,
    ])
    const sanitizeCsvCell = (raw: string) => {
      const value = String(raw)
      const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
      return `"${safe.replaceAll('"', '""')}"`
    }
    const csvContent =
      '\uFEFF' +
      [header, ...rows]
        .map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','))
        .join('\n')

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `wowmedia-reportes-${appliedRoom.replace('@', '')}-${appliedDays}d.csv`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function exportPdfPrint() {
    window.print()
  }

  function copyRankingCode() {
    void copyTextToClipboard(state.rankingCode)
    setCopiedCode(true)
    window.setTimeout(() => setCopiedCode(false), 1800)
  }

  function copyPublicRankingUrl() {
    const path = `/ranking/${state.rankingCode}`
    const fullUrl = tunnel.publicUrl
      ? `${tunnel.publicUrl.replace(/\/+$/, '')}${path}`
      : typeof window !== 'undefined'
        ? `${window.location.origin}${path}`
        : path
    void copyTextToClipboard(fullUrl)
    setCopiedPublicLink(true)
    window.setTimeout(() => setCopiedPublicLink(false), 1800)
  }

  const expandedSession: SessionReportRecord | null = expandedSessionId
    ? visibleSessions.find((s) => s.id === expandedSessionId) ?? null
    : null

  return (
    <div className="rep-page">
      {/* Encabezado principal */}
      <div className="page-heading compact">
        <div>
          <p className="eyebrow">Rendimiento y estadísticas</p>
          <h1>Reportes</h1>
          <p>
            Resumen claro por sala, creadoras, dinámicas, donadores e historial de sesiones.
          </p>
        </div>
        <div className="heading-actions">
          <Button icon="download" onClick={exportPdfPrint}>
            Exportar PDF
          </Button>
          <Button tone="primary" icon="download" onClick={exportExcelCsv}>
            Exportar Excel
          </Button>
        </div>
      </div>

      {/* Selector rápido de cuentas + ventana de tiempo (filtros instantáneos) */}
      <section className="panel rep-filter-panel">
        <div className="rep-filter-top">
          <div className="rep-filter-title">
            <strong>Cuentas TikTok</strong>
            <small>Mostrando: {appliedRoom === 'Todas' ? 'Todas las salas' : appliedRoom}</small>
          </div>
          <div className="rep-days-pills" role="group" aria-label="Rango de días">
            {([7, 30, 90] as const).map((days) => (
              <button
                key={days}
                type="button"
                className={appliedDays === days ? 'active' : ''}
                onClick={() => setAppliedDays(days)}
              >
                {days} días
              </button>
            ))}
          </div>
        </div>

        <div className="rep-accounts-strip">
          <button
            type="button"
            className={`rep-account-pill ${appliedRoom === 'Todas' ? 'active' : ''}`}
            onClick={() => setAppliedRoom('Todas')}
          >
            <span className="rep-account-ico">
              <Icon name="globe" size={16} />
            </span>
            <div>
              <strong>Todas las salas</strong>
              <small>{state.sessions.length} sesiones totales</small>
            </div>
          </button>

          {accounts.map((a) => (
            <button
              key={a.room}
              type="button"
              className={`rep-account-pill ${appliedRoom === a.room ? 'active' : ''}`}
              onClick={() => setAppliedRoom(a.room)}
            >
              <span className={`rep-account-ico ${a.isLive ? 'is-live' : ''}`}>
                {a.room[1]?.toUpperCase() || 'W'}
              </span>
              <div>
                <strong>
                  {a.room}
                  {a.isLive && <em>LIVE</em>}
                </strong>
                <small>
                  {a.sessionsCount} ses. · {a.diamonds.toLocaleString('es-CO')} pts
                </small>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* KPIs principales */}
      <div className="rep-kpi-grid">
        <div className="panel rep-kpi-card">
          <span className="rep-kpi-icon is-indigo">
            <Icon name="diamond" size={18} />
          </span>
          <div>
            <small>Diamantes acumulados</small>
            <strong>{summary.totalDiamonds.toLocaleString('es-CO')}</strong>
            <em>{appliedRoom === 'Todas' ? 'Todas las salas' : appliedRoom}</em>
          </div>
        </div>

        <div className="panel rep-kpi-card">
          <span className="rep-kpi-icon is-emerald">
            <Icon name="live" size={18} />
          </span>
          <div>
            <small>Sesiones guardadas</small>
            <strong>{summary.totalSessions}</strong>
            <em>Últimos {appliedDays} días</em>
          </div>
        </div>

        <div className="panel rep-kpi-card">
          <span className="rep-kpi-icon is-sky">
            <Icon name="clock" size={18} />
          </span>
          <div>
            <small>Duración total</small>
            <strong>{summary.durationText}</strong>
            <em>Tiempo transmitido</em>
          </div>
        </div>

        <div className={`panel rep-kpi-card ${summary.totalUnassigned > 0 ? 'is-warn' : ''}`}>
          <span className="rep-kpi-icon is-amber">
            <Icon name="gift" size={18} />
          </span>
          <div>
            <small>Sin asignar</small>
            <strong>{summary.totalUnassigned}</strong>
            <em>{summary.totalUnassigned > 0 ? 'Regalos pendientes' : 'Todo asignado'}</em>
          </div>
        </div>
      </div>

      {/* Sub-pestañas organizadas */}
      <nav className="rep-subtabs" aria-label="Vistas de reportes">
        <button
          type="button"
          className={activeTab === 'resumen' ? 'active' : ''}
          onClick={() => setActiveTab('resumen')}
        >
          <Icon name="trophy" size={15} /> Resumen
        </button>
        <button
          type="button"
          className={activeTab === 'sesiones' ? 'active' : ''}
          onClick={() => setActiveTab('sesiones')}
        >
          <Icon name="history" size={15} /> Sesiones ({summary.filteredSessions.length})
        </button>
        <button
          type="button"
          className={activeTab === 'ranking' ? 'active' : ''}
          onClick={() => setActiveTab('ranking')}
        >
          <Icon name="link" size={15} /> Ranking público
        </button>
      </nav>

      {/* Pestaña 1: Resumen (datos reales) */}
      {activeTab === 'resumen' && (
        <div className="rep-summary-grid">
          {/* Top creadoras reales */}
          <section className="panel rep-card">
            <div className="panel-head">
              <div>
                <h2>Top creadoras</h2>
                <p>Puntajes reales registrados en {appliedRoom}</p>
              </div>
              <span className="rep-head-pill">
                {totalCreatorsScore.toLocaleString('es-CO')} pts
              </span>
            </div>
            <div className="rep-card-body">
              {realCreators.length === 0 ? (
                <p className="rep-empty-note">Sin participantes activos en esta sala.</p>
              ) : (
                <ol className="rep-rank-list">
                  {realCreators.map((c, idx) => {
                    const pct =
                      c.score > 0 ? Math.max(4, Math.round((c.score / maxCreatorScore) * 100)) : 0
                    const share =
                      totalCreatorsScore > 0
                        ? Math.round((c.score / totalCreatorsScore) * 100)
                        : 0
                    return (
                      <li key={`${c.id}-${idx}`} className={idx < 3 ? `is-top-${idx + 1}` : ''}>
                        <span className="rep-rank-pos">
                          {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                        </span>
                        <Avatar person={c} size={34} />
                        <div className="rep-rank-info">
                          <div className="rep-rank-name-row">
                            <strong>{c.name}</strong>
                            <small>
                              {c.user} · {c.wins} {c.wins === 1 ? 'win' : 'wins'}
                            </small>
                          </div>
                          <div className="rep-bar-track">
                            <span style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                        <div className="rep-rank-val">
                          <b>{c.score.toLocaleString('es-CO')}</b>
                          <small>{share}%</small>
                        </div>
                      </li>
                    )
                  })}
                </ol>
              )}
            </div>
          </section>

          <div className="rep-side-stack">
            {/* Rendimiento por dinámica */}
            <section className="panel rep-card">
              <div className="panel-head">
                <div>
                  <h2>Por dinámica</h2>
                  <p>Distribución de diamantes por tipo de juego</p>
                </div>
              </div>
              <div className="rep-card-body">
                {modeBreakdown.length === 0 ? (
                  <p className="rep-empty-note">Aún no hay sesiones guardadas en este periodo.</p>
                ) : (
                  <div className="rep-mode-bars">
                    {modeBreakdown.map((m) => {
                      const pct =
                        m.diamonds > 0
                          ? Math.max(5, Math.round((m.diamonds / modeMaxDiamonds) * 100))
                          : 0
                      const color = MODE_BADGE_COLORS[m.mode] ?? '#4f46e5'
                      return (
                        <div className="rep-mode-row" key={m.mode}>
                          <div className="rep-mode-row-top">
                            <span className="rep-mode-chip" style={{ background: color }}>
                              {m.mode}
                            </span>
                            <small>
                              {m.sessions} {m.sessions === 1 ? 'sesión' : 'sesiones'}
                            </small>
                            <strong>{m.diamonds.toLocaleString('es-CO')} pts</strong>
                          </div>
                          <div className="rep-bar-track">
                            <span style={{ width: `${pct}%`, background: color }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </section>

            {/* Top donadores reales de la sesión */}
            <section className="panel rep-card">
              <div className="panel-head">
                <div>
                  <h2>Top donadores</h2>
                  <p>Usuarios que más han apoyado en los regalos actuales</p>
                </div>
              </div>
              <div className="rep-card-body">
                {topDonors.length === 0 ? (
                  <p className="rep-empty-note">Sin regalos registrados todavía.</p>
                ) : (
                  <ol className="rep-donors-list">
                    {topDonors.map((d, idx) => (
                      <li key={d.handle}>
                        <span className="rep-donor-pos">{idx + 1}</span>
                        <div className="rep-donor-name">
                          <strong>{d.displayName}</strong>
                          <small>
                            {d.handle} · {d.gifts} {d.gifts === 1 ? 'regalo' : 'regalos'}
                          </small>
                        </div>
                        <b>{d.points.toLocaleString('es-CO')}</b>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Pestaña 2: Historial detallado de sesiones */}
      {activeTab === 'sesiones' && (
        <section className="panel rep-card">
          <div className="panel-head">
            <div>
              <h2>Sesiones registradas</h2>
              <p>
                Mostrando {visibleSessions.length} de {summary.filteredSessions.length} registros
              </p>
            </div>
            <div className="rep-sessions-toolbar">
              <div className="search compact">
                <Icon name="search" size={14} />
                <input
                  value={sessionSearch}
                  onChange={(e) => setSessionSearch(e.target.value)}
                  placeholder="Buscar ganadora, sala o fecha…"
                />
              </div>
              <select
                className="participants-toolbar-select"
                value={sessionModeFilter}
                onChange={(e) => setSessionModeFilter(e.target.value as 'Todos' | EventName)}
                aria-label="Filtrar por dinámica"
              >
                <option value="Todos">Todas las dinámicas</option>
                <option value="Activaciones">Activaciones</option>
                <option value="VS">VS</option>
                <option value="Multi PK">Multi PK</option>
                <option value="Equipos">Equipos</option>
                <option value="Metas">Metas</option>
                <option value="Papa Quemada">Papa Quemada</option>
              </select>
            </div>
          </div>

          <div className="rep-table-wrap">
            {visibleSessions.length === 0 ? (
              <p className="rep-empty-note rep-padded">
                No se encontraron sesiones con este filtro.
              </p>
            ) : (
              <table className="rep-sessions-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Sala</th>
                    <th>Dinámica</th>
                    <th>Duración</th>
                    <th>Diamantes</th>
                    <th>Ganadora</th>
                    <th>Estado</th>
                    <th>Detalle</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleSessions.map((r) => {
                    const hasBreakdown =
                      Array.isArray(r.participantBreakdown) && r.participantBreakdown.length > 0
                    const isOpen = expandedSessionId === r.id
                    return (
                      <tr key={r.id}>
                        <td>{r.dateLabel}</td>
                        <td>{r.room}</td>
                        <td>
                          <span
                            className="rep-mode-chip"
                            style={{ background: MODE_BADGE_COLORS[r.mode] ?? '#475569' }}
                          >
                            {r.mode}
                          </span>
                        </td>
                        <td>{r.durationLabel}</td>
                        <td className="rep-num-cell">{r.diamonds.toLocaleString('es-CO')}</td>
                        <td>
                          <span className="winner">{r.winner}</span>
                        </td>
                        <td>
                          <span className="complete">{r.status}</span>
                        </td>
                        <td>
                          {hasBreakdown ? (
                            <button
                              type="button"
                              className="rep-detail-btn"
                              onClick={() => setExpandedSessionId(isOpen ? null : r.id)}
                            >
                              {isOpen ? 'Ocultar' : `Ver (${r.participantBreakdown!.length})`}
                            </button>
                          ) : (
                            <span className="rep-muted-dash">—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>

          {expandedSession && expandedSession.participantBreakdown && (
            <div className="rep-breakdown-box">
              <div className="rep-breakdown-head">
                <div>
                  <strong>
                    Desglose · {expandedSession.dateLabel} ({expandedSession.mode})
                  </strong>
                  <small>
                    {expandedSession.room}
                    {expandedSession.reason ? ` · ${expandedSession.reason}` : ''}
                  </small>
                </div>
                <button
                  type="button"
                  className="rep-detail-btn"
                  onClick={() => setExpandedSessionId(null)}
                >
                  Cerrar
                </button>
              </div>
              <div className="rep-breakdown-grid">
                {[...expandedSession.participantBreakdown]
                  .sort((a, b) => b.score - a.score)
                  .map((p, idx) => (
                    <div key={`${p.id}-${idx}`} className="rep-breakdown-item">
                      <span>
                        <b>#{idx + 1}</b> {p.name}
                      </span>
                      <strong>{p.score.toLocaleString('es-CO')} pts</strong>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Pestaña 3: Ranking público */}
      {activeTab === 'ranking' && (
        <section className="panel rep-card rep-ranking-share">
          <div className="panel-head">
            <div>
              <h2>Ranking público en vivo</h2>
              <p>Comparte esta vista con participantes o administradores sin dar acceso al panel</p>
            </div>
            <Icon name="trophy" />
          </div>

          <div className="rep-ranking-body">
            <div className="ranking-code rep-code-box">
              <span>Código de acceso</span>
              <strong>{state.rankingCode}</strong>
              <button type="button" onClick={copyRankingCode} title="Copiar código">
                <Icon name={copiedCode ? 'check' : 'copy'} />
              </button>
            </div>

            <p className="rep-ranking-hint">
              Quien tenga el código o el enlace podrá consultar las posiciones y puntajes en tiempo
              real sin iniciar sesión.
            </p>

            <div className="public-ranking-actions">
              <a
                className="btn btn-primary"
                href={`/ranking/${state.rankingCode}`}
                target="_blank"
                rel="noreferrer"
              >
                <Icon name="external" size={15} /> Abrir vista pública
              </a>
              <Button
                tone={copiedPublicLink ? 'primary' : 'default'}
                icon={copiedPublicLink ? 'check' : 'copy'}
                onClick={copyPublicRankingUrl}
              >
                {copiedPublicLink ? 'Enlace copiado' : tunnel.publicUrl ? 'Copiar enlace HTTPS' : 'Copiar enlace local'}
              </Button>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}

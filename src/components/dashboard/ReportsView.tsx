'use client'

import { useMemo, useState } from 'react'
import { TIKTOK_ROOMS, computeReportsSummary } from '@/lib/wowmedia-defaults'
import type { WowmediaLiveState } from '@/types/wowmedia'
import { Button, Icon, copyTextToClipboard, useTikTokStudioTunnel } from './ui'

/**
 * Vista de reportes filtrada por sala de TikTok, rango de días, exportación CSV/PDF y ranking público.
 */
export function ReportsView({ state }: { state: WowmediaLiveState }) {
  const [selectedRoom, setSelectedRoom] = useState<string>(state.room || '@sweetdance_wow')
  const [appliedRoom, setAppliedRoom] = useState<string>(state.room || '@sweetdance_wow')
  const [selectedDays, setSelectedDays] = useState<7 | 30 | 90>(7)
  const [appliedDays, setAppliedDays] = useState<7 | 30 | 90>(7)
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
      return {
        room: roomName,
        status: isLiveRoom ? 'En vivo' : 'Disponible',
        sessionsCount: roomSessions.length + (isLiveRoom ? 1 : 0),
        diamonds: baseDiamonds + liveScore,
      }
    })
  }, [roomHandles, state.sessions, state.room, state.connected, state.participants])

  function applyFilters() {
    setAppliedRoom(selectedRoom)
    setAppliedDays(selectedDays)
  }

  function handleSelectAccount(roomName: string) {
    setSelectedRoom(roomName)
    setAppliedRoom(roomName)
  }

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

  const top3 = summary.topCreators
  const maxCreatorScore = Math.max(1000, ...top3.map((c) => c.score))
  const buildPolyline = (baseScore: number, offset: number) => {
    const factors = [0.42, 0.56, 0.49, 0.78, 0.66, 0.94, 0.85]
    return factors
      .map((f, idx) => {
        const x = 20 + idx * 135
        const ratio = Math.min(1, ((baseScore * f) + offset * 400) / (maxCreatorScore * 1.15))
        const y = Math.round(196 - ratio * 180)
        return `${x},${y}`
      })
      .join(' ')
  }

  return (
    <>
      <div className="page-heading compact">
        <div>
          <p className="eyebrow">Rendimiento</p>
          <h1>Reportes</h1>
          <p>Métricas consolidadas y filtradas por cuenta TikTok.</p>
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

      <section className="panel accounts-list">
        <div className="panel-head">
          <div>
            <h2>Listado de cuentas · Salas TikTok</h2>
            <p>Selecciona una cuenta para filtrar todas las métricas</p>
          </div>
          <div className="panel-head-tools">
            <button
              type="button"
              className={`quick-all-rooms ${appliedRoom === 'Todas' ? 'active' : ''}`}
              onClick={() => handleSelectAccount('Todas')}
            >
              Ver todas
            </button>
            <span>{accounts.length} cuentas vinculadas</span>
          </div>
        </div>
        <div className="account-cards">
          {accounts.map((a) => (
            <button
              type="button"
              className={appliedRoom === a.room ? 'selected' : ''}
              onClick={() => handleSelectAccount(a.room)}
              key={a.room}
            >
              <span className="room-avatar">{a.room[1].toUpperCase()}</span>
              <div>
                <strong>{a.room}</strong>
                <span>
                  <i /> {a.status}
                </span>
              </div>
              <dl>
                <div>
                  <dt>Sesiones</dt>
                  <dd>{a.sessionsCount}</dd>
                </div>
                <div>
                  <dt>Diamantes</dt>
                  <dd>{a.diamonds.toLocaleString('es-CO')}</dd>
                </div>
              </dl>
            </button>
          ))}
        </div>
      </section>

      <div className="filters">
        <label>
          <Icon name="calendar" size={16} />
          <select
            value={selectedDays}
            onChange={(e) => setSelectedDays(Number(e.target.value) as 7 | 30 | 90)}
          >
            <option value={7}>Últimos 7 días</option>
            <option value={30}>Últimos 30 días</option>
            <option value={90}>Últimos 90 días</option>
          </select>
        </label>
        <label>
          <Icon name="live" size={16} />
          <select value={selectedRoom} onChange={(e) => setSelectedRoom(e.target.value)}>
            <option value="Todas">Todas las salas</option>
            {roomHandles.map((room) => (
              <option key={room} value={room}>
                {room}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={applyFilters}>
          Aplicar filtros
        </button>
        <span>
          Filtrando: {appliedRoom} · {appliedDays} días
        </span>
      </div>

      <div className="kpi-grid">
        {[
          ['diamond', 'Diamantes', summary.totalDiamonds.toLocaleString('es-CO'), `${appliedRoom}`],
          ['live', 'Sesiones', String(summary.totalSessions), `Ventana de ${appliedDays} días`],
          ['clock', 'Duración total', summary.durationText, 'Transmisión acumulada'],
          ['gift', 'Sin asignar', String(summary.totalUnassigned), 'Regalos pendientes por asignar'],
        ].map((k, i) => (
          <div className="panel kpi" key={k[1]}>
            <div className={`kpi-icon kpi-${i}`}>
              <Icon name={k[0] as 'diamond' | 'live' | 'clock' | 'gift'} />
            </div>
            <span>{k[1]}</span>
            <strong>{k[2]}</strong>
            <small className={i < 3 ? 'positive' : ''}>{k[3]}</small>
          </div>
        ))}
      </div>

      <div className="reports-grid">
        <section className="panel chart-card">
          <div className="panel-head">
            <div>
              <h2>Diamantes por creadora</h2>
              <p>Comparativo diario · {appliedRoom}</p>
            </div>
            <div className="legend">
              {top3.map((creator, idx) => (
                <span key={creator.id}>
                  <i
                    style={{
                      background: idx === 0 ? '#4F46E5' : idx === 1 ? '#0F766E' : '#D97706',
                    }}
                  />
                  {creator.name}
                </span>
              ))}
            </div>
          </div>
          <div className="chart">
            <div className="y-labels">
              <span>{Math.round(maxCreatorScore / 1000)}k</span>
              <span>{Math.round((maxCreatorScore * 0.75) / 1000)}k</span>
              <span>{Math.round((maxCreatorScore * 0.5) / 1000)}k</span>
              <span>{Math.round((maxCreatorScore * 0.25) / 1000)}k</span>
              <span>0</span>
            </div>
            <svg viewBox="0 0 850 210" preserveAspectRatio="none">
              <g className="grid-lines">
                <line x1="0" y1="10" x2="850" y2="10" />
                <line x1="0" y1="57" x2="850" y2="57" />
                <line x1="0" y1="104" x2="850" y2="104" />
                <line x1="0" y1="151" x2="850" y2="151" />
                <line x1="0" y1="198" x2="850" y2="198" />
              </g>
              {top3.map((creator, idx) => (
                <polyline
                  key={creator.id}
                  points={buildPolyline(creator.score, idx)}
                  fill="none"
                  stroke={idx === 0 ? '#4F46E5' : idx === 1 ? '#0F766E' : '#D97706'}
                  strokeWidth="3"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
          </div>
        </section>

        <section className="panel public-ranking">
          <div className="panel-head">
            <div>
              <h2>Ranking público</h2>
              <p>Vista compartida en vivo</p>
            </div>
            <Icon name="trophy" />
          </div>
          <div className="ranking-code">
            <span>Código de acceso</span>
            <strong>{state.rankingCode}</strong>
            <button type="button" onClick={copyRankingCode} title="Copiar código">
              <Icon name={copiedCode ? 'check' : 'copy'} />
            </button>
          </div>
          <p>Comparte el código o abre el enlace para consultar la clasificación actual sin iniciar sesión.</p>
          <div className="public-ranking-actions">
            <a
              className="btn btn-default"
              href={`/ranking/${state.rankingCode}`}
              target="_blank"
              rel="noreferrer"
            >
              <Icon name="link" size={15} /> Abrir vista pública
            </a>
            {tunnel.publicUrl && (
              <Button
                tone={copiedPublicLink ? 'primary' : 'default'}
                icon={copiedPublicLink ? 'check' : 'copy'}
                onClick={copyPublicRankingUrl}
              >
                {copiedPublicLink ? 'URL HTTPS copiada' : 'Copiar enlace HTTPS'}
              </Button>
            )}
          </div>
        </section>
      </div>

      <section className="panel sessions-table">
        <div className="panel-head">
          <div>
            <h2>Sesiones recientes</h2>
            <p>Resumen detallado de actividad ({summary.filteredSessions.length} registros)</p>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Sala</th>
              <th>Modo</th>
              <th>Duración</th>
              <th>Diamantes</th>
              <th>Ganadora</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {summary.filteredSessions.map((r) => (
              <tr key={r.id}>
                <td>{r.dateLabel}</td>
                <td>{r.room}</td>
                <td>{r.mode}</td>
                <td>{r.durationLabel}</td>
                <td>{r.diamonds.toLocaleString('es-CO')}</td>
                <td>
                  <span className="winner">{r.winner}</span>
                </td>
                <td>
                  <span className="complete">{r.status}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}

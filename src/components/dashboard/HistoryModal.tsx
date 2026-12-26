'use client'

import { useEffect, useMemo, useState } from 'react'
import type { EventName, SessionReportRecord, WowmediaLiveState } from '@/types/wowmedia'
import { Avatar, Button, Icon } from './ui'

export type RestoreParticipantPayload = {
  room: string
  participantId: number
  name: string
  user: string
  score: number
  wins?: number
  sourceLabel: string
}

export type RestoreManyRow = {
  participantId: number
  name: string
  user: string
  score: number
  wins?: number
}

/**
 * Modal reutilizable de Historial de puntos disponible en todas las dinámicas
 * (Activaciones, VS, Multi PK, Equipos, Metas y Papa Quemada).
 * Incluye scroll vertical real, fotos de participantes, diamantes acumulados
 * y restauración individual o completa tras cortar/reiniciar un live o cambiar de dinámica.
 */
export function HistoryModal({
  state,
  contextMode,
  onClose,
  onSaveSnapshot,
  onRestoreSnapshot,
  onRestoreParticipantScore,
  onRestoreManyScores,
}: {
  state: WowmediaLiveState
  contextMode: EventName
  onClose: () => void
  onSaveSnapshot: (mode: EventName) => void
  onRestoreSnapshot: (session: SessionReportRecord) => void
  onRestoreParticipantScore: (payload: RestoreParticipantPayload) => void
  onRestoreManyScores: (room: string, rows: RestoreManyRow[], sourceLabel: string) => void
}) {
  const [historyOnlyRoom, setHistoryOnlyRoom] = useState(true)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const active = useMemo(
    () => state.participants.filter((p) => p.active).sort((a, b) => b.score - a.score),
    [state.participants],
  )

  // Último puntaje positivo automático guardado por participante en la bitácora de la sala
  const latestRecordedByParticipant = useMemo(() => {
    const map = new Map<
      string,
      {
        participantId: number
        name: string
        user: string
        score: number
        timeLabel: string
        room: string
      }
    >()
    const excludedKinds = new Set(['round_reset', 'round_finish', 'backup_snapshot'])
    for (const entry of state.collectionHistory ?? []) {
      if (excludedKinds.has(entry.kind)) continue
      if (entry.room && entry.room.toLowerCase() !== state.room.toLowerCase()) continue
      if (entry.participantId <= 0) continue
      if (typeof entry.resultingScore !== 'number' || entry.resultingScore <= 0) continue
      const key =
        entry.participantUser && entry.participantUser !== '—'
          ? entry.participantUser.trim().toLowerCase()
          : `id-${entry.participantId}`
      if (!map.has(key)) {
        map.set(key, {
          participantId: entry.participantId,
          name: entry.participantName,
          user: entry.participantUser,
          score: entry.resultingScore,
          timeLabel: entry.timeLabel,
          room: entry.room,
        })
      }
    }
    return Array.from(map.values()).sort((a, b) => b.score - a.score)
  }, [state.collectionHistory, state.room])

  // Cortes y rondas con desglose de puntajes (> 0 pts) para restaurar al reiniciar o cambiar de dinámica
  const restorableSnapshots = useMemo(
    () =>
      state.sessions.filter((s) => {
        if (!s.participantBreakdown || s.participantBreakdown.length === 0) return false
        if (s.diamonds <= 0) return false
        if (historyOnlyRoom && s.room.toLowerCase() !== state.room.toLowerCase()) return false
        return true
      }),
    [state.sessions, historyOnlyRoom, state.room],
  )

  const currentRoomDiamonds = useMemo(
    () => active.reduce((sum, p) => sum + p.score, 0),
    [active],
  )
  const latestAutoDiamonds = useMemo(
    () => latestRecordedByParticipant.reduce((sum, row) => sum + row.score, 0),
    [latestRecordedByParticipant],
  )

  // Busca la foto actual de cada participante dentro de su sala o en el resto de salas
  const resolveHistoryAvatar = (roomHandle: string, participantId: number, handle: string) => {
    const userKey = handle.trim().toLowerCase()
    const roomObj = (state.rooms ?? []).find(
      (r) => r.handle.toLowerCase() === roomHandle.toLowerCase(),
    )
    const pools = [
      roomObj?.participants ?? [],
      state.participants,
      ...(state.rooms ?? []).map((r) => r.participants),
    ]
    for (const pool of pools) {
      const hit =
        (userKey && userKey !== '—'
          ? pool.find((p) => p.user.trim().toLowerCase() === userKey)
          : undefined) ??
        (pool === (roomObj?.participants ?? []) || pool === state.participants
          ? pool.find((p) => p.id === participantId)
          : undefined)
      if (hit?.avatarUrl) return hit.avatarUrl
    }
    return undefined
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="hist-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Historial de puntos de ${state.room}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="gift-picker-modal-head">
          <div>
            <span>HISTORIAL DE ACTIVACIONES · {state.room}</span>
            <h3>Puntajes guardados de Activaciones</h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar historial">
            <Icon name="x" size={16} />
          </button>
        </div>

        <p className="hist-modal-desc">
          Al restaurar solo se actualizan los puntos de la <strong>tabla de Activaciones</strong>{' '}
          (vigente en todo el live). Los marcadores de <strong>VS, Multi PK, Equipos, Metas</strong>{' '}
          y <strong>Papa Quemada</strong> se reinician y llevan por separado.
          {contextMode !== 'Activaciones' ? ` (Estás viendo ${contextMode}.)` : ''}
        </p>

        {/* Resumen de diamantes actuales y recuperables */}
        <div className="hist-diamonds-strip">
          <div className="hist-diamond-stat is-live">
            <span className="hist-diamond-icon">
              <Icon name="diamond" size={16} />
            </span>
            <div>
              <small>Diamantes Activaciones · {state.room}</small>
              <strong>{currentRoomDiamonds.toLocaleString('es-CO')}</strong>
            </div>
          </div>
          <div className="hist-diamond-stat">
            <div>
              <small>Último registro automático</small>
              <strong>{latestAutoDiamonds.toLocaleString('es-CO')}</strong>
            </div>
          </div>
          <div className="hist-diamond-stat">
            <div>
              <small>Cortes guardados</small>
              <strong>{restorableSnapshots.length}</strong>
            </div>
          </div>
        </div>

        <div className="hist-modal-toolbar">
          <div className="quick-filters compact">
            <button
              type="button"
              className={historyOnlyRoom ? 'active' : ''}
              onClick={() => setHistoryOnlyRoom(true)}
            >
              Solo {state.room}
            </button>
            <button
              type="button"
              className={!historyOnlyRoom ? 'active' : ''}
              onClick={() => setHistoryOnlyRoom(false)}
            >
              Todas las salas
            </button>
          </div>
          <Button tone="primary" icon="check" onClick={() => onSaveSnapshot('Activaciones')}>
            Guardar Activaciones ahora
          </Button>
        </div>

        <div
          className="hist-modal-scroll"
          role="region"
          aria-label="Lista desplazable de historial de puntos"
        >
          {latestRecordedByParticipant.length > 0 && (
            <div className="hist-snapshot-card is-auto">
              <div className="hist-snapshot-head">
                <div>
                  <strong>Últimos puntajes automáticos · {state.room}</strong>
                  <small className="hist-snapshot-meta">
                    <span>Registrados antes del reinicio</span>
                    <span className="hist-diamond-pill">
                      <Icon name="diamond" size={11} />
                      {latestAutoDiamonds.toLocaleString('es-CO')} diamantes
                    </span>
                  </small>
                </div>
                <Button
                  tone="primary"
                  icon="rotate"
                  onClick={() => {
                    onRestoreManyScores(
                      state.room,
                      latestRecordedByParticipant.map((row) => ({
                        participantId: row.participantId,
                        name: row.name,
                        user: row.user,
                        score: row.score,
                      })),
                      'últimos puntajes automáticos',
                    )
                    onClose()
                  }}
                >
                  Restaurar todos
                </Button>
              </div>
              <ul className="hist-snapshot-list">
                {latestRecordedByParticipant.map((row, idx) => (
                  <li key={`${row.user}-${row.participantId}`}>
                    <span className="hist-row-person">
                      <b>#{idx + 1}</b>
                      <Avatar
                        person={{
                          id: row.participantId,
                          name: row.name,
                          avatarUrl: resolveHistoryAvatar(row.room, row.participantId, row.user),
                        }}
                        size={34}
                      />
                      <span>
                        <strong>{row.name}</strong>
                        <small>
                          {row.user} · {row.timeLabel}
                        </small>
                      </span>
                    </span>
                    <span className="hist-row-actions">
                      <em>{row.score.toLocaleString('es-CO')} pts</em>
                      <button
                        type="button"
                        className="hist-apply-btn"
                        onClick={() =>
                          onRestoreParticipantScore({
                            room: row.room,
                            participantId: row.participantId,
                            name: row.name,
                            user: row.user,
                            score: row.score,
                            sourceLabel: `último registro (${row.timeLabel})`,
                          })
                        }
                      >
                        Colocar
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {restorableSnapshots.length === 0 ? (
            <div className="empty-state">
              <Icon name="history" size={20} />
              <strong>Sin cortes guardados con puntos</strong>
              <span>
                Pulsa &ldquo;Guardar Activaciones ahora&rdquo; antes de reiniciar o cambiar de dinámica
                para conservar los puntajes aquí.
              </span>
            </div>
          ) : (
            restorableSnapshots.map((ses) => {
              const rows = ses.participantBreakdown ?? []
              return (
                <div key={ses.id} className="hist-snapshot-card">
                  <div className="hist-snapshot-head">
                    <div>
                      <strong>
                        {ses.dateLabel} · {ses.room}
                      </strong>
                      <small className="hist-snapshot-meta">
                        <span>
                          {ses.mode}
                          {ses.reason ? ` · ${ses.reason}` : ''}
                        </span>
                        <span className="hist-diamond-pill">
                          <Icon name="diamond" size={11} />
                          {ses.diamonds.toLocaleString('es-CO')} diamantes
                        </span>
                      </small>
                    </div>
                    <Button
                      tone="primary"
                      icon="rotate"
                      onClick={() => {
                        onRestoreSnapshot(ses)
                        onClose()
                      }}
                    >
                      Restaurar todos
                    </Button>
                  </div>
                  <ul className="hist-snapshot-list">
                    {rows.map((row, idx) => (
                      <li key={`${ses.id}-${row.id}-${row.user}`}>
                        <span className="hist-row-person">
                          <b>#{idx + 1}</b>
                          <Avatar
                            person={{
                              id: row.id,
                              name: row.name,
                              avatarUrl: resolveHistoryAvatar(ses.room, row.id, row.user),
                            }}
                            size={34}
                          />
                          <span>
                            <strong>{row.name}</strong>
                            <small>{row.user}</small>
                          </span>
                        </span>
                        <span className="hist-row-actions">
                          <em>{row.score.toLocaleString('es-CO')} pts</em>
                          <button
                            type="button"
                            className="hist-apply-btn"
                            onClick={() =>
                              onRestoreParticipantScore({
                                room: ses.room,
                                participantId: row.id,
                                name: row.name,
                                user: row.user,
                                score: row.score,
                                wins: row.wins,
                                sourceLabel: ses.dateLabel,
                              })
                            }
                          >
                            Colocar
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}

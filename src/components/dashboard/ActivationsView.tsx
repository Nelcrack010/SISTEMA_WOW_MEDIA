'use client'

import { useMemo, useState } from 'react'
import { computeTopMvp } from '@/lib/wowmedia-defaults'
import type { EventName, Participant, TimerStatus, WowmediaLiveState } from '@/types/wowmedia'
import { Avatar, Button, EditableTimer, Icon, ObsUrl } from './ui'

/**
 * Vista operativa en vivo para la dinámica Activaciones (participantes, regalos, widget y temporizador editable).
 */
export function ActivationsView({
  state,
  isActive,
  onAdjust,
  onEditParticipants,
  onOpenCatalog,
  onOpenRegisterGift,
  onActivate,
  onAssignGift,
  onUpdateTimerSeconds,
  onUpdateDefaultDuration,
  onTimerControl,
  onToggleFog,
  onToggleFreeze,
  onActivateMultiplier,
}: {
  state: WowmediaLiveState
  isActive: boolean
  onAdjust: (p: Participant) => void
  onEditParticipants: () => void
  onOpenCatalog: () => void
  onOpenRegisterGift: () => void
  onActivate: () => void
  onAssignGift: (eventId: number, participantId: number) => void
  onUpdateTimerSeconds: (event: EventName, nextRemaining: number, alsoDefault?: boolean) => void
  onUpdateDefaultDuration: (event: EventName, nextDuration: number) => void
  onTimerControl: (event: EventName, action: TimerStatus) => void
  onToggleFog: (event: EventName) => void
  onToggleFreeze: (event: EventName) => void
  onActivateMultiplier: (event: EventName) => void
}) {
  const [filter, setFilter] = useState<'Todos' | 'Vinculado' | 'Sin vincular' | 'Regalos'>('Todos')
  const [query, setQuery] = useState('')
  const [participantSearch, setParticipantSearch] = useState('')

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

  const unassignedCount = useMemo(
    () => state.giftEvents.filter((e) => e.participantId === 0).length,
    [state.giftEvents],
  )

  const visibleEvents = useMemo(() => {
    const q = query.trim().toLowerCase()
    return state.giftEvents.filter((e) => {
      const matchesFilter =
        filter === 'Todos' ||
        (filter === 'Vinculado' && e.participantId > 0) ||
        (filter === 'Sin vincular' && e.participantId === 0) ||
        (filter === 'Regalos' && Boolean(e.gift))
      const matchesQuery =
        !q ||
        e.donor.toLowerCase().includes(q) ||
        e.gift.toLowerCase().includes(q)
      return matchesFilter && matchesQuery
    })
  }, [state.giftEvents, filter, query])

  const timer = state.timers.Activaciones
  const mech = state.mechanics.Activaciones
  const mvp = computeTopMvp(state.giftEvents)
  const multPct = Math.min(100, Math.round((mech.multiplierGiftProgress / Math.max(1, mech.multiplierTargetGifts)) * 100))

  return (
    <>
      <div className="page-heading compact">
        <div>
          <p className="eyebrow">Operación en vivo · Activaciones</p>
          <h1>Activaciones</h1>
          <p>Regalos, participantes (50+ soportados), tiempo y widget sincronizados en una sola vista.</p>
        </div>
        <div className="heading-actions">
          <Button icon="users" onClick={onEditParticipants}>
            Editar participantes ({active.length}/{state.participants.length})
          </Button>
          <Button icon="gift" onClick={onOpenCatalog}>
            Catálogo de regalos ({state.giftCatalog.length})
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

      <section className="panel activations-timer-bar">
        <EditableTimer
          label="TIEMPO DE ACTIVACIONES"
          timer={timer}
          variant="horizontal"
          onUpdateSeconds={(sec, alsoDef) => onUpdateTimerSeconds('Activaciones', sec, alsoDef)}
          onSaveDefaultDuration={(dur) => onUpdateDefaultDuration('Activaciones', dur)}
        />
        <div className="activations-timer-controls">
          <Button disabled={!isActive} onClick={() => onTimerControl('Activaciones', 'idle')}>
            Listo
          </Button>
          <Button
            tone="primary"
            icon="play"
            disabled={!isActive || timer.status === 'running'}
            onClick={() => onTimerControl('Activaciones', 'running')}
          >
            Iniciar
          </Button>
          <Button
            disabled={!isActive || timer.status !== 'running'}
            onClick={() => onTimerControl('Activaciones', 'paused')}
          >
            Pausar
          </Button>
          <Button tone="danger" disabled={!isActive} onClick={() => onTimerControl('Activaciones', 'finished')}>
            Terminar
          </Button>
          <span className="divider" />
          <button
            type="button"
            className={`mini-mech-btn ${mech.fog ? 'enabled' : ''}`}
            disabled={!isActive}
            onClick={() => onToggleFog('Activaciones')}
          >
            <Icon name="fog" size={14} /> Niebla
          </button>
          <button
            type="button"
            className={`mini-mech-btn ${mech.frozen ? 'enabled' : ''}`}
            disabled={!isActive}
            onClick={() => onToggleFreeze('Activaciones')}
          >
            <Icon name="snow" size={14} /> Congelados
          </button>
          <Button disabled={!isActive} onClick={() => onActivateMultiplier('Activaciones')}>
            {mech.multiplierActive
              ? `x${mech.multiplierFactor} (${mech.multiplierSecondsLeft}s)`
              : `Activar x${mech.multiplierFactor} (${multPct}%)`}
          </Button>
        </div>
      </section>

      <section className="panel activation-widget">
        <div className="widget-caption">
          <span>WIDGET OBS EN VIVO</span>
          <strong>Corona, perfil, regalo y contador</strong>
          <small className="widget-mvp-note">
            MVP actual: {mvp.donor} · {mvp.points.toLocaleString('es-CO')} pts
          </small>
        </div>
        <div className="activation-cards">
          {active.slice(0, 4).map((p, i) => (
            <button
              type="button"
              className="activation-card"
              key={p.id}
              onClick={() => onAdjust(p)}
            >
              <span className="crown">
                <Icon name="trophy" size={13} />
                {i + 1}
              </span>
              <div className="crowned-avatar">
                <Avatar person={p} size={54} />
                <span className="gift-front">
                  <Icon name="gift" size={13} />
                </span>
              </div>
              <strong>{p.name}</strong>
              <small>{p.user}</small>
              <b>{mech.frozen && p.id in mech.frozenScores ? `${mech.frozenScores[p.id].toLocaleString('es-CO')} pts (congelado)` : `${p.score.toLocaleString('es-CO')} pts`}</b>
              <em>{p.gift}</em>
            </button>
          ))}
        </div>
      </section>

      <div className="live-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Participantes activos</h2>
              <p>
                {active.length} activos · {state.participants.length} vinculados en padrón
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
              <Button tone="primary" onClick={onEditParticipants}>
                Gestionar 50+
              </Button>
            </div>
          </div>

          <div className="talent-list scrollable">
            {filteredParticipants.map((p, i) => (
              <div className="talent-row" key={p.id}>
                <span className="rank">{i + 1}</span>
                <Avatar person={p} />
                <div className="talent-name">
                  <strong>{p.name}</strong>
                  <span>{p.user}</span>
                </div>
                <div className="gift-tag">
                  <Icon name="gift" size={14} />
                  {p.gift}
                </div>
                <div className="score">
                  <strong>{p.score.toLocaleString('es-CO')}</strong>
                  <span>puntos</span>
                </div>
                <button type="button" className="adjust" onClick={() => onAdjust(p)}>
                  Ajustar
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="panel gift-log">
          <div className="panel-head events-head">
            <div>
              <h2>
                Registro único de regalos{' '}
                {unassignedCount > 0 && (
                  <span className="unassigned-badge">{unassignedCount} sin asignar</span>
                )}
              </h2>
              <p>Al asignar un regalo a una participante, su puntaje y el widget aumentan al instante</p>
            </div>
            <div className="panel-head-tools">
              <div className="search">
                <Icon name="search" size={16} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar usuario o regalo"
                />
              </div>
              <Button icon="plus" onClick={onOpenRegisterGift}>
                Registrar
              </Button>
            </div>
          </div>

          <div className="quick-filters">
            {(['Todos', 'Vinculado', 'Sin vincular', 'Regalos'] as const).map((x) => (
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
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Donador</th>
                  <th>Regalo</th>
                  <th>Puntos</th>
                  <th>Hora</th>
                  <th>Participante</th>
                </tr>
              </thead>
              <tbody>
                {visibleEvents.map((e) => (
                  <tr key={e.id}>
                    <td>{e.donor}</td>
                    <td>{e.gift}</td>
                    <td className="points">+{e.points.toLocaleString('es-CO')}</td>
                    <td className="time">{e.time}</td>
                    <td>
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  )
}

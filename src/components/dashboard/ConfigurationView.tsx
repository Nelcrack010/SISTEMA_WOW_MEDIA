'use client'

import { useState } from 'react'
import { EVENT_NAMES, formatClock, parseClockToSeconds } from '@/lib/wowmedia-defaults'
import type { EventConfigItem, EventName, Participant, WowmediaLiveState } from '@/types/wowmedia'
import { Avatar, Button, Icon } from './ui'

/**
 * Vista de preparación y configuración por dinámica con edición de tiempos, reglas y participantes.
 */
export function ConfigurationView({
  state,
  onEditParticipants,
  onOpenCatalog,
  onAddParticipant,
  onUpdateParticipant,
  onToggleParticipant,
  onUpdateConfig,
  onUpdateDefaultDuration,
  onApplyToAll,
}: {
  state: WowmediaLiveState
  onEditParticipants: () => void
  onOpenCatalog: () => void
  onAddParticipant: (user: string) => void
  onUpdateParticipant: (id: number, patch: Partial<Participant>) => void
  onToggleParticipant: (id: number) => void
  onUpdateConfig: (event: EventName, patch: Partial<EventConfigItem>) => void
  onUpdateDefaultDuration: (event: EventName, nextDuration: number) => void
  onApplyToAll: (sourceEvent: EventName) => void
}) {
  const [competition, setCompetition] = useState<EventName>('Activaciones')
  const [syncedNotice, setSyncedNotice] = useState(false)
  const [tiktokInput, setTiktokInput] = useState('')
  const [durationDraft, setDurationDraft] = useState<string | null>(null)

  const cfg = state.configs[competition]
  const activeCount = state.participants.filter((p) => p.active).length
  const durationLabel = formatClock(cfg.durationSeconds)

  function handleSelectCompetition(next: EventName) {
    setCompetition(next)
    setDurationDraft(null)
  }

  function handleDurationCommit(raw: string) {
    const parsed = parseClockToSeconds(raw, cfg.durationSeconds)
    onUpdateDefaultDuration(competition, parsed)
    setDurationDraft(null)
  }

  function handleLinkProfile() {
    const trimmed = tiktokInput.trim()
    if (!trimmed) return
    const handle = trimmed.startsWith('@') ? trimmed : `@${trimmed}`
    onAddParticipant(handle)
    setTiktokInput('')
  }

  function handleApplyAll() {
    onApplyToAll(competition)
    setSyncedNotice(true)
    window.setTimeout(() => setSyncedNotice(false), 3000)
  }

  return (
    <>
      <div className="page-heading compact">
        <div>
          <p className="eyebrow">Preparación de sala</p>
          <h1>Configuración de {competition}</h1>
          <p>Reglas, tiempos, perfiles TikTok, regalos y parámetros de cada dinámica.</p>
        </div>
        <Button tone="primary" icon="copy" onClick={handleApplyAll}>
          Aplicar a todos
        </Button>
      </div>

      {syncedNotice && (
        <div className="sync-success">
          Participantes, reglas de interacción y catálogo de regalos sincronizados en las seis dinámicas.
        </div>
      )}

      <div className="config-grid">
        <aside className="panel presets">
          <div className="panel-head">
            <div>
              <h2>Dinámicas</h2>
              <p>Configuración contextual</p>
            </div>
          </div>
          {EVENT_NAMES.map((name) => (
            <button
              type="button"
              className={competition === name ? 'preset-active' : ''}
              onClick={() => handleSelectCompetition(name)}
              key={name}
            >
              <span className="preset-icon">
                <Icon
                  name={name === 'Metas' ? 'report' : name === 'Papa Quemada' ? 'clock' : 'trophy'}
                  size={17}
                />
              </span>
              <span>
                <strong>{name}</strong>
                <small>
                  {name === 'Papa Quemada' ? 'Turno' : 'Duración'} {formatClock(state.configs[name].durationSeconds)}
                  {name === competition ? ' · Editando' : ''}
                </small>
              </span>
              <Icon name="chevron" size={14} />
            </button>
          ))}
        </aside>

        <section className="panel talent-catalog">
          <div className="panel-head">
            <div>
              <h2>Participantes TikTok</h2>
              <p>
                {activeCount} activos · {state.participants.length} vinculados · altas y bajas sin reinicio
              </p>
            </div>
            <Button icon="plus" onClick={onEditParticipants}>
              Gestionar
            </Button>
          </div>

          <div className="tiktok-lookup">
            <div>
              <Icon name="search" />
              <input
                value={tiktokInput}
                onChange={(e) => setTiktokInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleLinkProfile()
                  }
                }}
                placeholder="@usuario de TikTok"
              />
            </div>
            <Button onClick={handleLinkProfile}>Vincular perfil</Button>
          </div>

          {state.participants.slice(0, 6).map((p) => (
            <div className="assign-row" key={p.id}>
              <Avatar person={p} size={38} />
              <div>
                <strong>
                  {p.name}
                  <em>{p.active ? 'En vivo' : 'Pausa'}</em>
                </strong>
                <small>{p.user}</small>
              </div>
              <select
                aria-label={`Regalo destacado de ${p.name}`}
                className="gift-select"
                value={p.gift}
                onChange={(e) => onUpdateParticipant(p.id, { gift: e.target.value })}
              >
                {state.giftCatalog.map((g) => (
                  <option key={g.id} value={g.name}>
                    {g.name} ({g.points} pts)
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="icon-btn"
                title={p.active ? 'Pausar participante' : 'Activar participante'}
                onClick={() => onToggleParticipant(p.id)}
              >
                <Icon name="more" />
              </button>
            </div>
          ))}

          <button type="button" className="catalog-link" onClick={onOpenCatalog}>
            <Icon name="gift" />
            Abrir catálogo de regalos
            <span>{state.giftCatalog.length} disponibles</span>
          </button>
        </section>

        <section className="panel operation-settings">
          <div className="settings-section">
            <div className="section-title">
              <h2>Reglas de interacción</h2>
              <p>Votos y efectos para {competition}</p>
            </div>
            <div className="settings-form">
              <label>
                Tap-Tap / Me gusta
                <select
                  value={cfg.tapTapEnabled ? `${cfg.tapTapLikesPerPoint}:${cfg.tapTapPointsValue}` : 'off'}
                  onChange={(e) => {
                    const val = e.target.value
                    if (val === 'off') {
                      onUpdateConfig(competition, { tapTapEnabled: false })
                    } else {
                      const [likes, pts] = val.split(':').map(Number)
                      onUpdateConfig(competition, {
                        tapTapEnabled: true,
                        tapTapLikesPerPoint: likes,
                        tapTapPointsValue: pts,
                      })
                    }
                  }}
                >
                  <option value="100:10">100 likes = 10 pts</option>
                  <option value="50:5">50 likes = 5 pts</option>
                  <option value="10:1">10 likes = 1 pt</option>
                  <option value="off">Desactivado</option>
                </select>
              </label>

              <label>
                Cooldown (segundos)
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={cfg.cooldownSeconds}
                  onChange={(e) =>
                    onUpdateConfig(competition, { cooldownSeconds: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              </label>

              <label>
                Palabras clave
                <input
                  value={cfg.keywords}
                  onChange={(e) => onUpdateConfig(competition, { keywords: e.target.value })}
                />
              </label>

              <label>
                Efecto visual
                <select
                  value={cfg.visualEffectMode}
                  onChange={(e) =>
                    onUpdateConfig(competition, {
                      visualEffectMode: e.target.value as EventConfigItem['visualEffectMode'],
                    })
                  }
                >
                  <option value="niebla_destello">Niebla + destello sobrio</option>
                  <option value="solo_contador">Solo contador</option>
                </select>
              </label>
            </div>
          </div>

          <div className="settings-section">
            <div className="section-title">
              <h2>Tiempo y parámetros de {competition}</h2>
              <p>Valores sincronizados directamente con el reloj en vivo y OBS</p>
            </div>

            <div className="parameter-list">
              <label>
                <span>
                  {competition === 'Papa Quemada'
                    ? 'Tiempo por turno (MM:SS)'
                    : 'Duración de ronda / bloque (MM:SS)'}
                </span>
                <input
                  value={durationDraft ?? durationLabel}
                  onChange={(e) => setDurationDraft(e.target.value)}
                  onBlur={(e) => handleDurationCommit(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleDurationCommit((e.target as HTMLInputElement).value)
                    }
                  }}
                  placeholder="03:00"
                />
              </label>

              <label>
                <span>Regalos para activar multiplicador x{cfg.multiplierFactor}</span>
                <input
                  type="number"
                  min={10}
                  max={1000}
                  value={cfg.multiplierGiftThreshold}
                  onChange={(e) =>
                    onUpdateConfig(competition, {
                      multiplierGiftThreshold: Math.max(10, Number(e.target.value) || 100),
                    })
                  }
                />
              </label>

              {(competition === 'VS' || competition === 'Multi PK' || competition === 'Equipos') && (
                <label>
                  <span>Cantidad de rondas</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={cfg.roundsCount}
                    onChange={(e) =>
                      onUpdateConfig(competition, {
                        roundsCount: Math.max(1, Number(e.target.value) || 3),
                      })
                    }
                  />
                </label>
              )}

              {competition === 'VS' && (
                <>
                  <label>
                    <span>Wins para obtener vida extra</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={cfg.extraLifeWinsThreshold}
                      onChange={(e) =>
                        onUpdateConfig('VS', {
                          extraLifeWinsThreshold: Math.max(1, Number(e.target.value) || 3),
                        })
                      }
                    />
                  </label>
                  <label>
                    <span>Permitir revancha</span>
                    <select
                      value={cfg.revanchaEnabled ? 'si' : 'no'}
                      onChange={(e) =>
                        onUpdateConfig('VS', { revanchaEnabled: e.target.value === 'si' })
                      }
                    >
                      <option value="si">Habilitada</option>
                      <option value="no">Deshabilitada</option>
                    </select>
                  </label>
                </>
              )}

              {competition === 'Equipos' && (
                <>
                  <label>
                    <span>Cantidad de equipos</span>
                    <select
                      value={cfg.teamCount}
                      onChange={(e) =>
                        onUpdateConfig('Equipos', { teamCount: Number(e.target.value) as 2 | 3 })
                      }
                    >
                      <option value={2}>2 equipos</option>
                      <option value={3}>3 equipos</option>
                    </select>
                  </label>
                  <label>
                    <span>Integrantes sugeridos por equipo</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={cfg.teamMembersLimit}
                      onChange={(e) =>
                        onUpdateConfig('Equipos', {
                          teamMembersLimit: Math.max(1, Number(e.target.value) || 2),
                        })
                      }
                    />
                  </label>
                </>
              )}

              {competition === 'Metas' && (
                <label>
                  <span>Tiempo extra al completar nivel (segundos)</span>
                  <input
                    type="number"
                    min={0}
                    max={600}
                    value={cfg.extraTimeSeconds}
                    onChange={(e) =>
                      onUpdateConfig('Metas', {
                        extraTimeSeconds: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                </label>
              )}

              {competition === 'Papa Quemada' && (
                <label>
                  <span>Incremento de meta por ronda (pts)</span>
                  <input
                    type="number"
                    min={10}
                    max={1000}
                    value={cfg.potatoStepGoal}
                    onChange={(e) =>
                      onUpdateConfig('Papa Quemada', {
                        potatoStepGoal: Math.max(10, Number(e.target.value) || 30),
                      })
                    }
                  />
                </label>
              )}

              {competition === 'Activaciones' && (
                <label>
                  <span>Capacidad máxima de participantes</span>
                  <input
                    type="number"
                    min={10}
                    max={200}
                    value={cfg.capacity}
                    onChange={(e) =>
                      onUpdateConfig('Activaciones', {
                        capacity: Math.max(10, Number(e.target.value) || 60),
                      })
                    }
                  />
                </label>
              )}
            </div>

            <div className="toggles">
              <label>
                <span>
                  <strong>Ajustes manuales en vivo</strong>
                  <small>Sin detener recolección</small>
                </span>
                <input
                  type="checkbox"
                  checked={cfg.manualLiveAdjustments}
                  onChange={(e) =>
                    onUpdateConfig(competition, { manualLiveAdjustments: e.target.checked })
                  }
                />
                <i />
              </label>
              <label>
                <span>
                  <strong>Efectos OBS</strong>
                  <small>Niebla y Congelados según la dinámica</small>
                </span>
                <input
                  type="checkbox"
                  checked={cfg.obsEffectsEnabled}
                  onChange={(e) =>
                    onUpdateConfig(competition, { obsEffectsEnabled: e.target.checked })
                  }
                />
                <i />
              </label>
            </div>
          </div>
        </section>
      </div>
    </>
  )
}

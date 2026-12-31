'use client'

import { useEffect, useState } from 'react'
import {
  DEFAULT_TEAM_NAMES,
  EVENT_NAMES,
  formatClock,
  getTeamNames,
  parseClockToSeconds,
} from '@/lib/wowmedia-defaults'
import type { EventConfigItem, EventName, Participant, TeamId, WowmediaLiveState } from '@/types/wowmedia'
import type { TikTokProfilePreview } from './TikTokConnector'
import { Avatar, Button, Icon } from './ui'

const EVENT_ICONS: Record<EventName, 'sparkles' | 'swords' | 'users' | 'shield' | 'target' | 'flame'> = {
  Activaciones: 'sparkles',
  VS: 'swords',
  'Multi PK': 'users',
  Equipos: 'shield',
  Metas: 'target',
  'Papa Quemada': 'flame',
}

const EVENT_DESCRIPTIONS: Record<EventName, string> = {
  Activaciones: 'Sin límite ni rondas · iconos activadores',
  VS: 'Duelo 1v1 · wins automáticos',
  'Multi PK': 'PK grupal simultáneo',
  Equipos: 'Armado con arrastrar y soltar',
  Metas: 'Todos los regalos van al turno',
  'Papa Quemada': 'Turnos con meta incremental',
}

/**
 * Vista de Configuración simplificada e intuitiva:
 * muestra únicamente los parámetros reales que utiliza cada dinámica,
 * con accesos directos a la ventana amplia de Participantes y al catálogo de regalos.
 */
export function ConfigurationView({
  state,
  onEditParticipants,
  onOpenCatalog,
  onAddParticipant,
  onSyncAllParticipants,
  syncingAllParticipants,
  onUpdateConfig,
  onUpdateDefaultDuration,
  onApplyToAll,
}: {
  state: WowmediaLiveState
  onEditParticipants: () => void
  onOpenCatalog: () => void
  onAddParticipant: (
    user: string,
    name?: string,
    meta?: {
      avatarUrl?: string
      verified?: boolean
      isLive?: boolean
      followers?: number
      found?: boolean
    },
  ) => void
  onUpdateParticipant: (id: number, patch: Partial<Participant>) => void
  onToggleParticipant: (id: number) => void
  onSyncParticipant: (participantId: number, handleOverride?: string) => void
  onSyncAllParticipants: () => void
  syncingParticipantId: number | null
  syncingAllParticipants: boolean
  onUpdateConfig: (event: EventName, patch: Partial<EventConfigItem>) => void
  onUpdateDefaultDuration: (event: EventName, nextDuration: number) => void
  onApplyToAll: (sourceEvent: EventName) => void
}) {
  const [competition, setCompetition] = useState<EventName>('Activaciones')
  const [syncedNotice, setSyncedNotice] = useState(false)
  const [tiktokInput, setTiktokInput] = useState('')
  const [lookupResult, setLookupResult] = useState<TikTokProfilePreview | null>(null)
  const [lookingUp, setLookingUp] = useState(false)
  const [durationDraft, setDurationDraft] = useState<string | null>(null)

  useEffect(() => {
    const clean = tiktokInput.trim().replace(/^@+/, '')
    if (clean.length < 2) {
      setLookupResult(null)
      setLookingUp(false)
      return
    }
    const timer = window.setTimeout(async () => {
      setLookingUp(true)
      try {
        const res = await fetch(
          `/api/wowmedia/tiktok-profile?username=${encodeURIComponent(clean)}`,
          { cache: 'no-store' },
        )
        if (!res.ok) return
        const data = (await res.json()) as { profile?: TikTokProfilePreview }
        setLookupResult(data.profile ?? null)
      } catch {
        setLookupResult(null)
      } finally {
        setLookingUp(false)
      }
    }, 550)
    return () => window.clearTimeout(timer)
  }, [tiktokInput])

  const cfg = state.configs[competition]
  const activeCount = state.participants.filter((p) => p.active).length
  const reserveCount = state.participants.length - activeCount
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

  async function handleLinkProfile() {
    const trimmed = tiktokInput.trim().replace(/^@+/, '')
    if (!trimmed) return

    let profile =
      lookupResult &&
      lookupResult.username.toLowerCase() === trimmed.toLowerCase() &&
      lookupResult.avatarUrl
        ? lookupResult
        : null

    if (!profile) {
      setLookingUp(true)
      try {
        const res = await fetch(
          `/api/wowmedia/tiktok-profile?username=${encodeURIComponent(trimmed)}`,
          { cache: 'no-store' },
        )
        if (res.ok) {
          const data = (await res.json()) as { profile?: TikTokProfilePreview }
          profile = data.profile ?? null
        }
      } catch {
        // Fallback al handle ingresado
      } finally {
        setLookingUp(false)
      }
    }

    const finalHandle = `@${profile?.username || trimmed}`
    onAddParticipant(finalHandle, profile?.found ? profile.displayName : undefined, {
      avatarUrl: profile?.avatarUrl,
      verified: profile?.verified,
      isLive: profile?.isLive,
      followers: profile?.followers,
      found: profile?.found,
    })
    setTiktokInput('')
    setLookupResult(null)
  }

  function handleApplyAll() {
    onApplyToAll(competition)
    setSyncedNotice(true)
    window.setTimeout(() => setSyncedNotice(false), 3000)
  }

  return (
    <div className="cfg-page">
      <div className="page-heading compact">
        <div>
          <p className="eyebrow">Preparación de sala · {state.room}</p>
          <h1>Configuración · {competition}</h1>
          <p>Solo los ajustes que realmente usa cada dinámica, organizados de forma clara.</p>
        </div>
        <Button tone="primary" icon="copy" onClick={handleApplyAll}>
          Aplicar reglas a todas
        </Button>
      </div>

      {syncedNotice && (
        <div className="sync-success">
          Reglas de interacción y efectos sincronizados en las seis dinámicas.
        </div>
      )}

      <div className="cfg-layout">
        {/* Columna izquierda: Dinámicas */}
        <aside className="panel presets cfg-sidebar">
          <div className="panel-head">
            <div>
              <h2>Dinámicas</h2>
              <p>Elige qué juego ajustar</p>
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
                <Icon name={EVENT_ICONS[name]} size={17} />
              </span>
              <span>
                <strong>{name}</strong>
                <small>
                  {name === 'Activaciones'
                    ? 'Sin límite ni rondas'
                    : `${name === 'Papa Quemada' ? 'Turno' : 'Base'} ${formatClock(state.configs[name].durationSeconds)}`}
                  {' · '}
                  {EVENT_DESCRIPTIONS[name].split(' · ')[0]}
                </small>
              </span>
              <Icon name="chevron" size={14} />
            </button>
          ))}
        </aside>

        {/* Columna derecha: Ajustes esenciales en 3 tarjetas limpias */}
        <div className="cfg-main-stack">
          {/* 1. Tiempo y reglas propias de la dinámica */}
          <section className="panel cfg-card">
            <div className="panel-head">
              <div>
                <h2>
                  {competition === 'Activaciones'
                    ? 'Reglas de Activaciones'
                    : `Tiempo y reglas de ${competition}`}
                </h2>
                <p>{EVENT_DESCRIPTIONS[competition]}</p>
              </div>
              <span className="cfg-mode-pill">
                <Icon name={EVENT_ICONS[competition]} size={14} /> {competition}
              </span>
            </div>

            <div className="cfg-card-body">
              <div className="cfg-fields-grid">
                {competition !== 'Activaciones' && (
                  <label className="cfg-field">
                    <span>
                      {competition === 'Papa Quemada'
                        ? 'Duración por turno (MM:SS)'
                        : 'Duración base (MM:SS)'}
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
                    <small>También puedes editarlo en vivo desde «Editar tiempo».</small>
                  </label>
                )}

                <label className="cfg-field">
                  <span>Regalos para multiplicador x{cfg.multiplierFactor}</span>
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
                  <small>Cantidad de regalos para habilitar el botón x{cfg.multiplierFactor}.</small>
                </label>

                {competition === 'VS' && (
                  <>
                    <label className="cfg-field">
                      <span>Wins para vida extra</span>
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
                      <small>Las wins se suman solas al finalizar o lanzar revancha.</small>
                    </label>
                    <label className="cfg-field">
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
                      <small>Muestra el botón Revancha en la pantalla del VS.</small>
                    </label>
                  </>
                )}

                {competition === 'Equipos' && (
                  <>
                    <label className="cfg-field">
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
                      <small>Asigna integrantes arrastrándolos dentro de Equipos.</small>
                    </label>
                    {(['rosa', 'azul', 'morado'] as TeamId[])
                      .slice(0, cfg.teamCount)
                      .map((tid, idx) => {
                        const currentNames = getTeamNames(cfg)
                        return (
                          <label className="cfg-field" key={tid}>
                            <span>Nombre del equipo {idx + 1}</span>
                            <input
                              value={cfg.teamNames?.[tid] ?? currentNames[tid]}
                              placeholder={DEFAULT_TEAM_NAMES[tid]}
                              onChange={(e) =>
                                onUpdateConfig('Equipos', {
                                  teamNames: {
                                    ...currentNames,
                                    [tid]: e.target.value,
                                  },
                                })
                              }
                              onBlur={(e) => {
                                if (!e.target.value.trim()) {
                                  onUpdateConfig('Equipos', {
                                    teamNames: {
                                      ...currentNames,
                                      [tid]: DEFAULT_TEAM_NAMES[tid],
                                    },
                                  })
                                }
                              }}
                            />
                          </label>
                        )
                      })}
                  </>
                )}

                {competition === 'Metas' && (
                  <label className="cfg-field">
                    <span>Tiempo extra al completar nivel (seg)</span>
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
                    <small>Aplica al modo Escenario cuando sube de nivel.</small>
                  </label>
                )}

                {competition === 'Papa Quemada' && (
                  <label className="cfg-field">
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
                    <small>Aumento de objetivo al avanzar cada turno.</small>
                  </label>
                )}
              </div>

              {competition === 'Activaciones' && (
                <div className="cfg-info-note">
                  <Icon name="sparkles" size={15} />
                  <span>
                    <strong>Activaciones</strong> funciona de forma continua (sin reloj ni rondas)
                    y soporta más de 50 participantes. Cada donador activa a una chica enviando su
                    icono activador primero.
                  </span>
                </div>
              )}

              {competition === 'Metas' && (
                <div className="cfg-info-note">
                  <Icon name="target" size={15} />
                  <span>
                    En <strong>Metas</strong> no se usa icono activador: todos los regalos se
                    acumulan directamente en la participante en turno desde que pulsas Iniciar, e
                    incluso después de acabar el reloj hasta cambiar de participante.
                  </span>
                </div>
              )}
            </div>
          </section>

          {/* 2. Interacción y efectos en vivo */}
          <section className="panel cfg-card">
            <div className="panel-head">
              <div>
                <h2>Interacción y efectos OBS</h2>
                <p>Cómo suman los likes y qué efectos visuales se permiten en {competition}</p>
              </div>
            </div>

            <div className="cfg-card-body">
              <div className="cfg-fields-grid">
                <label className="cfg-field">
                  <span>Tap-Tap / Me gusta</span>
                  <select
                    value={
                      cfg.tapTapEnabled ? `${cfg.tapTapLikesPerPoint}:${cfg.tapTapPointsValue}` : 'off'
                    }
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
                  <small>Los likes se acumulan entre ráfagas para sumar puntos reales.</small>
                </label>

                <label className="cfg-field">
                  <span>Estilo visual en OBS</span>
                  <select
                    value={cfg.visualEffectMode}
                    onChange={(e) =>
                      onUpdateConfig(competition, {
                        visualEffectMode: e.target.value as EventConfigItem['visualEffectMode'],
                      })
                    }
                  >
                    <option value="niebla_destello">Niebla + destello</option>
                    <option value="solo_contador">Solo contador (minimal)</option>
                  </select>
                  <small>Elige si quieres animaciones completas o vista limpia.</small>
                </label>
              </div>

              <div className="toggles cfg-toggles">
                <label>
                  <span>
                    <strong>Ajustes manuales en vivo</strong>
                    <small>Permite sumar o restar puntos sin detener la recolección</small>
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
                    <strong>Efectos OBS (Niebla / Congelados)</strong>
                    <small>Habilita los botones de efectos en el overlay de {competition}</small>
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

          {/* 3. Acceso rápido a Participantes y Catálogo de regalos */}
          <section className="panel cfg-card">
            <div className="panel-head">
              <div>
                <h2>Participantes y regalos</h2>
                <p>
                  {activeCount} activos · {reserveCount} en reserva en {state.room}
                </p>
              </div>
              <div className="panel-head-tools">
                <Button icon="link" disabled={syncingAllParticipants} onClick={onSyncAllParticipants}>
                  {syncingAllParticipants ? 'Vinculando…' : 'Sync TikTok'}
                </Button>
                <Button icon="gift" onClick={onOpenCatalog}>
                  Catálogo ({state.giftCatalog.length})
                </Button>
                <Button tone="primary" icon="users" onClick={onEditParticipants}>
                  Ver todos ({state.participants.length})
                </Button>
              </div>
            </div>

            <div className="cfg-card-body">
              <div className="cfg-quick-add">
                <div className="search compact">
                  <Icon name="search" size={14} />
                  <input
                    value={tiktokInput}
                    onChange={(e) => setTiktokInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        void handleLinkProfile()
                      }
                    }}
                    placeholder="Agregar rápido un @usuario de TikTok…"
                  />
                </div>
                <Button
                  tone="primary"
                  icon="plus"
                  onClick={() => void handleLinkProfile()}
                  disabled={lookingUp || !tiktokInput.trim()}
                >
                  {lookingUp ? 'Buscando…' : 'Agregar'}
                </Button>
              </div>

              {lookupResult?.found && (
                <div className="tiktok-lookup-preview compact">
                  <Avatar
                    person={{ id: 1, name: lookupResult.displayName, avatarUrl: lookupResult.avatarUrl }}
                    size={36}
                  />
                  <div>
                    <strong>
                      {lookupResult.displayName}
                      {lookupResult.verified && <em className="verified-badge">✓</em>}
                    </strong>
                    <small>
                      @{lookupResult.username}
                      {typeof lookupResult.followers === 'number'
                        ? ` · ${lookupResult.followers.toLocaleString('es-CO')} seguidores`
                        : ''}
                    </small>
                  </div>
                  <span className={`tiktok-live-chip ${lookupResult.isLive ? 'live' : ''}`}>
                    {lookupResult.isLive ? 'EN VIVO' : 'Verificado'}
                  </span>
                </div>
              )}

              <p className="cfg-helper-text">
                Usa <strong>Ver todos ({state.participants.length})</strong> para buscar, editar o
                eliminar usuarios en la ventana amplia, y configura sus equipos arrastrándolos
                dentro de la pestaña <strong>Equipos</strong>.
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

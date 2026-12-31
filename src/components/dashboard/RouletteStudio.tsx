'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ROULETTE_STYLE_LIST,
  computeRouletteWinner,
  drawRouletteWheel,
  getRouletteTheme,
  resolveRouletteItems,
} from '@/lib/roulette-themes'
import {
  DEFAULT_ROULETTE_CHALLENGES,
  DEFAULT_ROULETTE_PRIZES,
  DEFAULT_ROULETTE_PUNISHMENTS,
  EXTRA_OBS_SLUGS,
  createInitialRoulettes,
} from '@/lib/wowmedia-defaults'
import type {
  CustomRoulette,
  ExtrasState,
  Participant,
  RouletteMode,
  RouletteStyleId,
} from '@/types/wowmedia'
import { Button, Icon, ObsUrl, copyTextToClipboard, useTikTokStudioTunnel } from './ui'

type TemplateId = 'vacia' | 'retos' | 'premios' | 'castigos' | 'participantes'

const TEMPLATE_ITEMS: Record<Exclude<TemplateId, 'vacia' | 'participantes'>, string[]> = {
  retos: DEFAULT_ROULETTE_CHALLENGES,
  premios: DEFAULT_ROULETTE_PRIZES,
  castigos: DEFAULT_ROULETTE_PUNISHMENTS,
}

const SPIN_PRESETS: Array<{ ms: number; label: string }> = [
  { ms: 2500, label: 'Rápida (2.5s)' },
  { ms: 3800, label: 'Normal (3.8s)' },
  { ms: 6000, label: 'Suspenso (6s)' },
]

/**
 * Normaliza la lista de ruletas en el cliente (migra estados anteriores sin `roulettes`).
 */
function ensureRoulettes(extras: ExtrasState): {
  roulettes: CustomRoulette[]
  activeId: string
} {
  if (Array.isArray(extras.roulettes) && extras.roulettes.length > 0) {
    const activeExists = extras.roulettes.some((r) => r.id === extras.activeRouletteId)
    return {
      roulettes: extras.roulettes,
      activeId: activeExists && extras.activeRouletteId ? extras.activeRouletteId : extras.roulettes[0].id,
    }
  }

  const defaults = createInitialRoulettes()
  const migrated: CustomRoulette[] = [
    {
      ...defaults[0],
      mode: extras.rouletteMode,
      items: [...extras.rouletteItems],
      removeWinner: extras.rouletteRemoveWinner,
      history: [...extras.rouletteHistory],
      spinId: extras.rouletteSpinId ?? 0,
      spinStartAt: extras.rouletteSpinStartAt ?? 0,
      startAngle: extras.rouletteStartAngle ?? 0,
      targetAngle: extras.rouletteTargetAngle ?? 0,
      spinItems: extras.rouletteSpinItems ?? [],
      winner: extras.rouletteWinner ?? null,
    },
    ...defaults.slice(1),
  ]
  return {
    roulettes: migrated,
    activeId: migrated[0].id,
  }
}

/**
 * Miniatura real en `<canvas>` para cada cuadro de ruleta personalizada.
 */
function RouletteMiniCanvas({
  roulette,
  participants,
  rotation,
}: {
  roulette: CustomRoulette
  participants: Participant[]
  rotation: number
}) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const items = useMemo(
    () => resolveRouletteItems(roulette, participants),
    [roulette, participants],
  )

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    drawRouletteWheel(ctx, {
      size: canvas.width,
      items,
      rotation,
      styleId: roulette.styleId,
      emptyLabel: 'Vacía',
      compact: true,
    })
  }, [items, roulette.styleId, rotation])

  return (
    <canvas
      ref={ref}
      width={140}
      height={140}
      className="roulette-mini-canvas"
      aria-hidden="true"
    />
  )
}

/**
 * Estudio completo de Ruletas personalizadas: escenario principal con 8 estilos visuales,
 * edición rápida y cuadros independientes con giro en vivo y enlace propio (`/obs/ruleta-e41a?r=<id>`).
 */
export function RouletteStudio({
  room,
  extras,
  participants,
  onUpdateExtras,
  onPlaySound,
}: {
  room: string
  extras: ExtrasState
  participants: Participant[]
  onUpdateExtras: (patch: Partial<ExtrasState>) => void
  onPlaySound: (preset: 'redoble' | 'victoria') => void
}) {
  const { tunnel } = useTikTokStudioTunnel()
  const { roulettes, activeId } = useMemo(() => ensureRoulettes(extras), [extras])
  const activeRoulette = useMemo(
    () => roulettes.find((r) => r.id === activeId) ?? roulettes[0],
    [roulettes, activeId],
  )

  const roulettesRef = useRef(roulettes)
  roulettesRef.current = roulettes
  const activeIdRef = useRef(activeId)
  activeIdRef.current = activeId

  const [origin, setOrigin] = useState('')
  useEffect(() => {
    setOrigin(window.location.origin)
  }, [])

  // Helper que mantiene sincronizados los campos legacy con la ruleta activa
  function commitRoulettes(nextList: CustomRoulette[], nextActiveId = activeIdRef.current) {
    const targetActive = nextList.find((r) => r.id === nextActiveId) ?? nextList[0]
    if (!targetActive) return
    onUpdateExtras({
      roulettes: nextList,
      activeRouletteId: targetActive.id,
      rouletteMode: targetActive.mode,
      rouletteItems: [...targetActive.items],
      rouletteRemoveWinner: targetActive.removeWinner,
      rouletteHistory: [...targetActive.history],
      rouletteSpinId: targetActive.spinId ?? 0,
      rouletteSpinStartAt: targetActive.spinStartAt ?? 0,
      rouletteStartAngle: targetActive.startAngle ?? 0,
      rouletteTargetAngle: targetActive.targetAngle ?? 0,
      rouletteSpinItems: targetActive.spinItems ?? [],
      rouletteWinner: targetActive.winner ?? null,
    })
  }

  function patchRoulette(id: string, patch: Partial<CustomRoulette>, nextActiveId?: string) {
    const nextList = roulettesRef.current.map((r) => (r.id === id ? { ...r, ...patch } : r))
    commitRoulettes(nextList, nextActiveId ?? activeIdRef.current)
  }

  // --- Estado de animación por ruleta ---
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const angleByIdRef = useRef<Record<string, number>>({})
  const rafByIdRef = useRef<Record<string, number>>({})
  const [spinningIds, setSpinningIds] = useState<Record<string, boolean>>({})
  const [miniAngles, setMiniAngles] = useState<Record<string, number>>({})
  const [revealedWinners, setRevealedWinners] = useState<Record<string, string | null>>({})

  // --- Edición de opciones ---
  const [newOption, setNewOption] = useState('')
  const [showBulk, setShowBulk] = useState(false)
  const [bulkText, setBulkText] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // --- Creador rápido de nueva ruleta personalizada ---
  const [showCreator, setShowCreator] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [draftTemplate, setDraftTemplate] = useState<TemplateId>('premios')
  const [draftStyle, setDraftStyle] = useState<RouletteStyleId>('neon')

  const activeItems = useMemo(
    () => resolveRouletteItems(activeRoulette, participants),
    [activeRoulette, participants],
  )
  const activeTheme = getRouletteTheme(activeRoulette.styleId)
  const activeSpinning = Boolean(spinningIds[activeRoulette.id])
  const activeWinner = activeSpinning
    ? null
    : (revealedWinners[activeRoulette.id] ?? activeRoulette.winner ?? null)

  // Redibujar canvas principal cuando cambia la ruleta activa, sus opciones o su estilo
  useEffect(() => {
    const canvas = mainCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const angle = angleByIdRef.current[activeRoulette.id] ?? activeRoulette.targetAngle ?? 0
    angleByIdRef.current[activeRoulette.id] = angle
    drawRouletteWheel(ctx, {
      size: canvas.width,
      items: activeItems,
      rotation: angle,
      styleId: activeRoulette.styleId,
      emptyLabel: 'Agrega opciones',
    })
  }, [activeRoulette.id, activeRoulette.styleId, activeRoulette.targetAngle, activeItems])

  useEffect(() => {
    const rMap = rafByIdRef.current
    return () => {
      for (const raf of Object.values(rMap)) {
        window.cancelAnimationFrame(raf)
      }
    }
  }, [])

  function handleSpinRoulette(targetId: string) {
    const target = roulettesRef.current.find((r) => r.id === targetId)
    if (!target || spinningIds[targetId]) return

    const itemsSnapshot = resolveRouletteItems(target, participants)
    if (itemsSnapshot.length === 0) return

    setSpinningIds((prev) => ({ ...prev, [targetId]: true }))
    setRevealedWinners((prev) => ({ ...prev, [targetId]: null }))
    onPlaySound('redoble')

    const duration = Math.max(1500, Math.min(10000, target.spinDurationMs ?? 3800))
    const startAngle = angleByIdRef.current[targetId] ?? target.targetAngle ?? 0
    const fullSpins = 5 + Math.random() * (duration >= 5000 ? 6 : 3.5)
    const targetDelta = fullSpins * Math.PI * 2 + Math.random() * Math.PI * 2
    const targetAngle = startAngle + targetDelta
    const startTime = performance.now()
    const nextSpinId = (target.spinId ?? 0) + 1
    const { winIndex, winner: picked } = computeRouletteWinner(itemsSnapshot, targetAngle)

    // Enviar el giro al instante para sincronizar el overlay OBS / TikTok Studio
    patchRoulette(targetId, {
      spinId: nextSpinId,
      spinStartAt: Date.now(),
      startAngle,
      targetAngle,
      spinItems: itemsSnapshot,
      winner: picked,
    })

    const stepFrame = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration)
      const eased = 1 - Math.pow(1 - t, 4)
      const currentAngle = startAngle + targetDelta * eased
      angleByIdRef.current[targetId] = currentAngle

      // Dibujar en el canvas principal si sigue siendo la ruleta seleccionada
      if (targetId === activeIdRef.current && mainCanvasRef.current) {
        const ctx = mainCanvasRef.current.getContext('2d')
        const curr = roulettesRef.current.find((r) => r.id === targetId)
        if (ctx && curr) {
          drawRouletteWheel(ctx, {
            size: mainCanvasRef.current.width,
            items: itemsSnapshot,
            rotation: currentAngle,
            styleId: curr.styleId,
            emptyLabel: 'Agrega opciones',
          })
        }
      }

      // Actualizar ángulo de miniatura de forma ligera
      setMiniAngles((prev) => ({ ...prev, [targetId]: currentAngle }))

      if (t < 1) {
        rafByIdRef.current[targetId] = window.requestAnimationFrame(stepFrame)
        return
      }

      delete rafByIdRef.current[targetId]
      setSpinningIds((prev) => ({ ...prev, [targetId]: false }))
      setRevealedWinners((prev) => ({ ...prev, [targetId]: picked }))
      onPlaySound('victoria')

      const latest = roulettesRef.current.find((r) => r.id === targetId)
      if (!latest) return
      const nextHistory = [picked, ...latest.history.slice(0, 11)]
      const nextItems =
        latest.removeWinner && latest.mode !== 'participantes'
          ? latest.items.filter((_, idx) => idx !== winIndex)
          : latest.items

      patchRoulette(targetId, {
        history: nextHistory,
        items: nextItems,
      })
    }

    rafByIdRef.current[targetId] = window.requestAnimationFrame(stepFrame)
  }

  function handleAddOption() {
    const clean = newOption.trim()
    if (!clean) return
    setRevealedWinners((prev) => ({ ...prev, [activeRoulette.id]: null }))
    patchRoulette(activeRoulette.id, {
      mode: activeRoulette.mode === 'participantes' ? 'personalizada' : activeRoulette.mode,
      items: [...activeRoulette.items, clean],
      spinItems: [],
      winner: null,
    })
    setNewOption('')
  }

  function handleBulkAdd() {
    const lines = bulkText
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (lines.length === 0) return
    setRevealedWinners((prev) => ({ ...prev, [activeRoulette.id]: null }))
    patchRoulette(activeRoulette.id, {
      mode: activeRoulette.mode === 'participantes' ? 'personalizada' : activeRoulette.mode,
      items: [...activeRoulette.items, ...lines],
      spinItems: [],
      winner: null,
    })
    setBulkText('')
    setShowBulk(false)
  }

  function handleCreateRoulette() {
    const name = draftName.trim() || `Ruleta ${roulettes.length + 1}`
    const mode: RouletteMode =
      draftTemplate === 'participantes'
        ? 'participantes'
        : draftTemplate === 'retos'
          ? 'retos'
          : 'personalizada'
    const items =
      draftTemplate === 'vacia' || draftTemplate === 'participantes'
        ? []
        : [...TEMPLATE_ITEMS[draftTemplate]]

    const newRoulette: CustomRoulette = {
      id: `ruleta-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name,
      mode,
      styleId: draftStyle,
      items,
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
    }

    commitRoulettes([...roulettes, newRoulette], newRoulette.id)
    setDraftName('')
    setShowCreator(false)
  }

  function handleDuplicateRoulette(source: CustomRoulette) {
    const copy: CustomRoulette = {
      ...source,
      id: `ruleta-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: `${source.name} (copia)`,
      items: [...source.items],
      history: [],
      spinId: 0,
      spinStartAt: 0,
      startAngle: 0,
      targetAngle: 0,
      spinItems: [],
      winner: null,
    }
    commitRoulettes([...roulettes, copy], copy.id)
  }

  function handleDeleteRoulette(id: string) {
    if (roulettes.length <= 1) return
    const nextList = roulettes.filter((r) => r.id !== id)
    const nextActive = activeId === id ? nextList[0].id : activeId
    commitRoulettes(nextList, nextActive)
  }

  function getRouletteShareUrl(id: string): string {
    const path = `/obs/${EXTRA_OBS_SLUGS.ruleta}?r=${encodeURIComponent(id)}`
    if (tunnel.publicUrl) return `${tunnel.publicUrl.replace(/\/+$/, '')}${path}`
    return origin ? `${origin}${path}` : path
  }

  const activeParticipantsCount = participants.filter((p) => p.active && !p.eliminatedFromGoals).length

  return (
    <div className="extras-section-stack">
      <ObsUrl
        slug={EXTRA_OBS_SLUGS.ruleta}
        label={`Ruleta activa · ${activeRoulette.name}`}
      />

      {/* Escenario principal de edición y giro de la ruleta activa */}
      <section className={`panel extras-card roulette-studio-panel style-${activeRoulette.styleId}`}>
        <div className="panel-head roulette-studio-head">
          <div className="roulette-title-edit">
            <div className="roulette-title-row">
              <input
                value={activeRoulette.name}
                onChange={(e) => patchRoulette(activeRoulette.id, { name: e.target.value })}
                className="roulette-name-input"
                aria-label="Nombre de la ruleta activa"
                placeholder="Nombre de la ruleta"
              />
              <span className="roulette-live-badge">EN LIVE</span>
            </div>
            <p>
              Configurando <strong>{activeTheme.label}</strong> · Sala {room} ·{' '}
              {activeItems.length} {activeItems.length === 1 ? 'opción' : 'opciones'}
            </p>
          </div>

          <div className="extras-mode-pills">
            <button
              type="button"
              className={activeRoulette.mode === 'retos' ? 'active' : ''}
              onClick={() => {
                setRevealedWinners((prev) => ({ ...prev, [activeRoulette.id]: null }))
                patchRoulette(activeRoulette.id, {
                  mode: 'retos',
                  items:
                    activeRoulette.items.length > 0 && activeRoulette.mode === 'retos'
                      ? activeRoulette.items
                      : [...DEFAULT_ROULETTE_CHALLENGES],
                  spinItems: [],
                  winner: null,
                })
              }}
            >
              Retos
            </button>
            <button
              type="button"
              className={activeRoulette.mode === 'participantes' ? 'active' : ''}
              onClick={() => {
                setRevealedWinners((prev) => ({ ...prev, [activeRoulette.id]: null }))
                patchRoulette(activeRoulette.id, {
                  mode: 'participantes',
                  spinItems: [],
                  winner: null,
                })
              }}
            >
              Participantes ({activeParticipantsCount})
            </button>
            <button
              type="button"
              className={activeRoulette.mode === 'personalizada' ? 'active' : ''}
              onClick={() => {
                setRevealedWinners((prev) => ({ ...prev, [activeRoulette.id]: null }))
                patchRoulette(activeRoulette.id, {
                  mode: 'personalizada',
                  spinItems: [],
                  winner: null,
                })
              }}
            >
              Personalizada
            </button>
          </div>
        </div>

        {/* Selector visual de estilos de ruleta */}
        <div className="roulette-styles-block">
          <span className="roulette-block-label">Estilo visual de la ruleta</span>
          <div className="roulette-style-grid" role="radiogroup" aria-label="Estilos de ruleta">
            {ROULETTE_STYLE_LIST.map((style) => {
              const selected = activeRoulette.styleId === style.id
              return (
                <button
                  key={style.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`roulette-style-tile ${selected ? 'active' : ''}`}
                  onClick={() => patchRoulette(activeRoulette.id, { styleId: style.id })}
                >
                  <span
                    className="roulette-style-wheel-dot"
                    style={{
                      background: `conic-gradient(${style.colors.slice(0, 6).join(', ')})`,
                      borderColor: style.ringColor,
                    }}
                  />
                  <span className="roulette-style-copy">
                    <strong>{style.label}</strong>
                    <small>{style.description}</small>
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="roulette-layout">
          <div
            className="roulette-stage"
            style={{
              background:
                activeRoulette.styleId === 'neon' ||
                activeRoulette.styleId === 'gold' ||
                activeRoulette.styleId === 'tiktok' ||
                activeRoulette.styleId === 'fire' ||
                activeRoulette.styleId === 'ocean'
                  ? activeTheme.overlayBg
                  : undefined,
              borderColor: activeTheme.overlayBorder,
            }}
          >
            <div
              className="roulette-pointer"
              aria-hidden="true"
              style={{ color: activeTheme.pointerColor }}
            >
              ▼
            </div>
            <canvas
              ref={mainCanvasRef}
              width={320}
              height={320}
              className="roulette-canvas"
            />
            <div className="roulette-spin-row">
              <Button
                tone="primary"
                icon="sparkles"
                disabled={activeSpinning || activeItems.length === 0}
                onClick={() => handleSpinRoulette(activeRoulette.id)}
              >
                {activeSpinning ? 'Girando…' : '¡Girar ruleta!'}
              </Button>
            </div>
            {activeWinner && (
              <div
                className="roulette-winner-banner is-themed"
                role="status"
                style={{
                  background: activeTheme.winnerBg,
                  color: activeTheme.winnerText,
                }}
              >
                <Icon name="trophy" size={16} />
                <span>
                  Resultado: <strong>{activeWinner}</strong>
                </span>
              </div>
            )}
          </div>

          <div className="roulette-sidebar">
            <div className="roulette-add-row">
              <input
                value={newOption}
                onChange={(e) => setNewOption(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddOption()
                }}
                placeholder="Añadir opción, premio o reto…"
              />
              <Button icon="plus" onClick={handleAddOption}>
                Agregar
              </Button>
              <Button onClick={() => setShowBulk((v) => !v)}>
                {showBulk ? 'Cerrar' : 'Pegar varias'}
              </Button>
            </div>

            {showBulk && (
              <div className="roulette-bulk-box">
                <textarea
                  rows={4}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder="Escribe o pega varias opciones (una por línea o separadas por comas)…"
                />
                <div className="roulette-bulk-actions">
                  <Button tone="primary" icon="plus" onClick={handleBulkAdd}>
                    Añadir todas
                  </Button>
                  <Button
                    onClick={() => {
                      setBulkText('')
                      setShowBulk(false)
                    }}
                  >
                    Cancelar
                  </Button>
                </div>
              </div>
            )}

            <div className="roulette-toggles-row">
              <label className="extras-checkbox">
                <input
                  type="checkbox"
                  checked={activeRoulette.removeWinner}
                  disabled={activeRoulette.mode === 'participantes'}
                  onChange={(e) =>
                    patchRoulette(activeRoulette.id, { removeWinner: e.target.checked })
                  }
                />
                <span>Quitar ganador al salir</span>
              </label>

              <label className="extras-checkbox">
                <input
                  type="checkbox"
                  checked={activeRoulette.showTitleOnLive !== false}
                  onChange={(e) =>
                    patchRoulette(activeRoulette.id, { showTitleOnLive: e.target.checked })
                  }
                />
                <span>Mostrar título en el LIVE</span>
              </label>
            </div>

            <div className="roulette-speed-row">
              <span className="roulette-block-label">Duración del giro</span>
              <div className="extras-mode-pills">
                {SPIN_PRESETS.map((preset) => (
                  <button
                    key={preset.ms}
                    type="button"
                    className={(activeRoulette.spinDurationMs ?? 3800) === preset.ms ? 'active' : ''}
                    onClick={() =>
                      patchRoulette(activeRoulette.id, { spinDurationMs: preset.ms })
                    }
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {activeRoulette.mode !== 'participantes' && (
              <div className="roulette-quick-templates">
                <span>Cargar plantilla:</span>
                <button
                  type="button"
                  onClick={() => {
                    setRevealedWinners((prev) => ({ ...prev, [activeRoulette.id]: null }))
                    patchRoulette(activeRoulette.id, {
                      items: [...DEFAULT_ROULETTE_CHALLENGES],
                      spinItems: [],
                      winner: null,
                    })
                  }}
                >
                  Retos
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRevealedWinners((prev) => ({ ...prev, [activeRoulette.id]: null }))
                    patchRoulette(activeRoulette.id, {
                      items: [...DEFAULT_ROULETTE_PRIZES],
                      spinItems: [],
                      winner: null,
                    })
                  }}
                >
                  Premios
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRevealedWinners((prev) => ({ ...prev, [activeRoulette.id]: null }))
                    patchRoulette(activeRoulette.id, {
                      items: [...DEFAULT_ROULETTE_PUNISHMENTS],
                      spinItems: [],
                      winner: null,
                    })
                  }}
                >
                  Castigos
                </button>
                {activeRoulette.items.length > 0 && (
                  <button
                    type="button"
                    className="is-danger"
                    onClick={() => {
                      setRevealedWinners((prev) => ({ ...prev, [activeRoulette.id]: null }))
                      patchRoulette(activeRoulette.id, {
                        items: [],
                        spinItems: [],
                        winner: null,
                      })
                    }}
                  >
                    Vaciar
                  </button>
                )}
              </div>
            )}

            <div className="roulette-items-list">
              {activeItems.length === 0 ? (
                <p className="vs-empty-note">
                  {activeRoulette.mode === 'participantes'
                    ? 'No hay participantes activas disponibles en esta sala.'
                    : 'Agrega opciones arriba o carga una plantilla para girar.'}
                </p>
              ) : (
                activeItems.map((item, idx) => (
                  <span key={`${item}-${idx}`} className="roulette-item-chip">
                    <i
                      style={{
                        background: activeTheme.colors[idx % activeTheme.colors.length],
                      }}
                    />
                    <span>{item}</span>
                    {activeRoulette.mode !== 'participantes' && (
                      <button
                        type="button"
                        onClick={() => {
                          setRevealedWinners((prev) => ({ ...prev, [activeRoulette.id]: null }))
                          patchRoulette(activeRoulette.id, {
                            items: activeRoulette.items.filter((_, i) => i !== idx),
                            spinItems: [],
                            winner: null,
                          })
                        }}
                        aria-label={`Quitar ${item}`}
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))
              )}
            </div>

            {activeRoulette.history.length > 0 && (
              <div className="roulette-history">
                <div className="roulette-history-head">
                  <small>Últimos resultados:</small>
                  <button
                    type="button"
                    onClick={() => patchRoulette(activeRoulette.id, { history: [] })}
                  >
                    Limpiar
                  </button>
                </div>
                <div>
                  {activeRoulette.history.slice(0, 8).map((h, i) => (
                    <em key={`${h}-${i}`}>{h}</em>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Cuadros de Ruletas Personalizadas */}
      <section className="panel extras-card">
        <div className="panel-head">
          <div>
            <h2>Mis ruletas personalizadas ({roulettes.length})</h2>
            <p>
              Crea ruletas diferentes para premios, castigos, retos o participantes. Cada cuadro tiene su propio estilo y enlace directo para OBS o TikTok LIVE Studio.
            </p>
          </div>
          <Button
            tone="primary"
            icon={showCreator ? 'x' : 'plus'}
            onClick={() => setShowCreator((v) => !v)}
          >
            {showCreator ? 'Cerrar' : 'Nueva ruleta'}
          </Button>
        </div>

        {showCreator && (
          <div className="roulette-creator-box">
            <div className="roulette-creator-fields">
              <label className="extras-field">
                <span>Nombre del cuadro</span>
                <input
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCreateRoulette()
                  }}
                  placeholder="Ej. Castigos Extremos, Ruleta VIP…"
                />
              </label>

              <label className="extras-field">
                <span>Plantilla inicial</span>
                <select
                  value={draftTemplate}
                  onChange={(e) => setDraftTemplate(e.target.value as TemplateId)}
                >
                  <option value="premios">Premios sorpresa</option>
                  <option value="retos">Retos del live</option>
                  <option value="castigos">Castigos rápidos</option>
                  <option value="participantes">Participantes activas</option>
                  <option value="vacia">Vacía (personalizada)</option>
                </select>
              </label>
            </div>

            <div className="roulette-creator-styles">
              <span className="roulette-block-label">Elige el estilo visual</span>
              <div className="roulette-creator-style-pills">
                {ROULETTE_STYLE_LIST.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    className={`roulette-creator-pill ${draftStyle === st.id ? 'active' : ''}`}
                    onClick={() => setDraftStyle(st.id)}
                  >
                    <span
                      style={{
                        background: `conic-gradient(${st.colors.slice(0, 5).join(', ')})`,
                        borderColor: st.ringColor,
                      }}
                    />
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="roulette-creator-actions">
              <Button tone="primary" icon="plus" onClick={handleCreateRoulette}>
                Crear ruleta
              </Button>
              <Button onClick={() => setShowCreator(false)}>Cancelar</Button>
            </div>
          </div>
        )}

        <div className="roulette-cards-grid">
          {roulettes.map((r) => {
            const isActive = r.id === activeRoulette.id
            const isSpinningCard = Boolean(spinningIds[r.id])
            const theme = getRouletteTheme(r.styleId)
            const count = resolveRouletteItems(r, participants).length
            const angle = miniAngles[r.id] ?? angleByIdRef.current[r.id] ?? r.targetAngle ?? 0

            return (
              <article
                key={r.id}
                className={`roulette-deck-card ${isActive ? 'is-active' : ''}`}
              >
                <div className="roulette-deck-top">
                  <div
                    className="roulette-deck-preview"
                    style={{ background: theme.overlayBg }}
                    onClick={() => commitRoulettes(roulettes, r.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') commitRoulettes(roulettes, r.id)
                    }}
                    title="Abrir y activar en el escenario principal"
                  >
                    <span
                      className="roulette-mini-pointer"
                      aria-hidden="true"
                      style={{ color: theme.pointerColor }}
                    >
                      ▼
                    </span>
                    <RouletteMiniCanvas
                      roulette={r}
                      participants={participants}
                      rotation={angle}
                    />
                  </div>

                  <div className="roulette-deck-meta">
                    <div className="roulette-deck-badges">
                      <span
                        className="roulette-style-badge"
                        style={{
                          borderColor: theme.ringColor,
                          color: theme.id === 'candy' ? '#be185d' : theme.pointerColor,
                        }}
                      >
                        {theme.label}
                      </span>
                      {isActive && <em className="roulette-live-badge">EN LIVE</em>}
                    </div>
                    <h3>{r.name}</h3>
                    <small>
                      {r.mode === 'participantes'
                        ? `Participantes (${count})`
                        : `${count} ${count === 1 ? 'opción' : 'opciones'}`}
                      {r.removeWinner ? ' · Sin repetir' : ''}
                    </small>
                    {r.winner && !isSpinningCard && (
                      <div className="roulette-deck-last">
                        <Icon name="trophy" size={11} />
                        <span>{r.winner}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="roulette-deck-actions">
                  <button
                    type="button"
                    className={`roulette-deck-btn ${isActive ? 'is-current' : 'is-primary'}`}
                    onClick={() => commitRoulettes(roulettes, r.id)}
                  >
                    {isActive ? 'Editando' : 'Usar en LIVE'}
                  </button>
                  <button
                    type="button"
                    className="roulette-deck-btn"
                    disabled={isSpinningCard || count === 0}
                    onClick={() => handleSpinRoulette(r.id)}
                  >
                    {isSpinningCard ? 'Girando…' : 'Girar'}
                  </button>
                  <button
                    type="button"
                    className="roulette-deck-btn"
                    onClick={() => {
                      void copyTextToClipboard(getRouletteShareUrl(r.id)).then((ok) => {
                        if (!ok) return
                        setCopiedId(r.id)
                        window.setTimeout(
                          () => setCopiedId((curr) => (curr === r.id ? null : curr)),
                          1600,
                        )
                      })
                    }}
                    title={`Copiar enlace directo /obs/${EXTRA_OBS_SLUGS.ruleta}?r=${r.id}`}
                  >
                    {copiedId === r.id ? 'Copiado' : 'Link'}
                  </button>
                  <button
                    type="button"
                    className="roulette-deck-icon"
                    onClick={() => handleDuplicateRoulette(r)}
                    title="Duplicar ruleta"
                    aria-label={`Duplicar ${r.name}`}
                  >
                    <Icon name="copy" size={14} />
                  </button>
                  {roulettes.length > 1 && (
                    <button
                      type="button"
                      className="roulette-deck-icon is-del"
                      onClick={() => handleDeleteRoulette(r.id)}
                      title="Eliminar ruleta"
                      aria-label={`Eliminar ${r.name}`}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      </section>
    </div>
  )
}

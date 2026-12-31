'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  EXTRA_OBS_SLUGS,
  createInitialExtrasState,
  formatClock,
} from '@/lib/wowmedia-defaults'
import type { ExtrasState, Participant, WowmediaLiveState } from '@/types/wowmedia'
import { PollStudio } from './PollStudio'
import { RouletteStudio } from './RouletteStudio'
import { TapTapsStudio } from './TapTapsStudio'
import { Avatar, Button, Icon, ObsUrl, copyTextToClipboard, type IconName } from './ui'

type ExtrasSection = 'ruleta' | 'tap-taps' | 'encuestas' | 'cronometro' | 'sorteo' | 'sonidos' | 'notas'
type SoundPreset = 'victoria' | 'campana' | 'ding' | 'sniper' | 'redoble' | 'bomba'

const EXTRAS_MENU: Array<{
  id: ExtrasSection
  label: string
  hint: string
  icon: IconName
  hasLiveOverlay?: boolean
}> = [
  { id: 'ruleta', label: 'Ruleta', hint: 'Múltiples estilos', icon: 'sparkles', hasLiveOverlay: true },
  { id: 'tap-taps', label: 'Tap-Taps', hint: 'Meta de likes en vivo', icon: 'heart', hasLiveOverlay: true },
  { id: 'encuestas', label: 'Encuestas', hint: 'Votos SÍ / NO del chat', icon: 'users', hasLiveOverlay: true },
  { id: 'cronometro', label: 'Cronómetro', hint: 'Alarma express', icon: 'clock', hasLiveOverlay: true },
  { id: 'sorteo', label: 'Sorteo y Dado', hint: 'Azar, dado y moneda', icon: 'trophy', hasLiveOverlay: true },
  { id: 'sonidos', label: 'Sonidos', hint: 'Efectos locales', icon: 'zap' },
  { id: 'notas', label: 'Notas', hint: 'Guión y avisos', icon: 'edit' },
]

function playSynthSound(preset: SoundPreset, volume: number) {
  if (typeof window === 'undefined') return
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) return
  try {
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    const master = ctx.createGain()
    master.gain.setValueAtTime(Math.max(0, Math.min(1, volume)) * 0.35, now)
    master.connect(ctx.destination)

    const tone = (
      freq: number,
      start: number,
      dur: number,
      type: OscillatorType = 'triangle',
      endFreq?: number,
    ) => {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(freq, now + start)
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + start + dur)
      g.gain.setValueAtTime(0.001, now + start)
      g.gain.linearRampToValueAtTime(1, now + start + 0.015)
      g.gain.exponentialRampToValueAtTime(0.001, now + start + dur)
      osc.connect(g)
      g.connect(master)
      osc.start(now + start)
      osc.stop(now + start + dur + 0.02)
    }

    if (preset === 'victoria') {
      tone(523.25, 0, 0.16, 'triangle')
      tone(659.25, 0.12, 0.16, 'triangle')
      tone(783.99, 0.24, 0.18, 'triangle')
      tone(1046.5, 0.36, 0.42, 'triangle')
    } else if (preset === 'campana') {
      tone(880, 0, 0.55, 'sine')
      tone(1760, 0, 0.35, 'sine')
    } else if (preset === 'ding') {
      tone(1318.5, 0, 0.28, 'sine')
      tone(1975.5, 0.04, 0.22, 'sine')
    } else if (preset === 'sniper') {
      tone(740, 0, 0.1, 'sawtooth', 520)
      tone(740, 0.14, 0.1, 'sawtooth', 520)
      tone(980, 0.28, 0.18, 'square', 440)
    } else if (preset === 'redoble') {
      for (let i = 0; i < 8; i += 1) {
        tone(170 + (i % 2) * 28, i * 0.085, 0.07, 'square', 95)
      }
      tone(523.25, 0.72, 0.32, 'triangle')
    } else {
      tone(210, 0, 0.45, 'sawtooth', 48)
      tone(120, 0.04, 0.4, 'square', 38)
    }

    window.setTimeout(() => void ctx.close().catch(() => {}), 1400)
  } catch {
    // Ignorar restricciones de autoplay del navegador
  }
}

/**
 * Apartado organizado de utilidades interactivas para la transmisión en vivo.
 * Presenta un menú de opciones (Ruleta, Tap-Taps, Cronómetro, Sorteo y Dado, Sonidos y Notas)
 * y expone enlaces independientes de overlay transparente para OBS / TikTok LIVE Studio.
 */
export function ExtrasView({
  state,
  onUpdateExtras,
}: {
  state: WowmediaLiveState
  onUpdateExtras: (patch: Partial<ExtrasState>) => void
}) {
  const extras = state.extras ?? createInitialExtrasState()
  const activeParticipants = useMemo(
    () => state.participants.filter((p) => p.active),
    [state.participants],
  )
  const [section, setSection] = useState<ExtrasSection>('ruleta')

  // --- Sonidos / Soundboard ---
  const [volume, setVolume] = useState(0.7)
  const [muted, setMuted] = useState(false)

  // --- Cronómetro express sincronizado con /obs/cronometro-d73c ---
  const expressDuration = extras.expressDuration ?? 60
  const expressStatus = extras.expressStatus ?? 'idle'
  const expressEndsAt = extras.expressEndsAt
  const [expressRemaining, setExpressRemaining] = useState(() => {
    if (expressStatus === 'running' && expressEndsAt) {
      return Math.max(0, Math.ceil((expressEndsAt - Date.now()) / 1000))
    }
    return extras.expressRemaining ?? expressDuration
  })
  const completedEndAtRef = useRef<number | null>(null)

  useEffect(() => {
    if (expressStatus === 'running' && expressEndsAt) {
      const updateTick = () => {
        const rem = Math.max(0, Math.ceil((expressEndsAt - Date.now()) / 1000))
        setExpressRemaining(rem)
        if (rem <= 0 && completedEndAtRef.current !== expressEndsAt) {
          completedEndAtRef.current = expressEndsAt
          if (!muted) playSynthSound('campana', volume)
          onUpdateExtras({
            expressRemaining: 0,
            expressStatus: 'done',
            expressEndsAt: undefined,
          })
        }
      }
      updateTick()
      const id = window.setInterval(updateTick, 250)
      return () => window.clearInterval(id)
    }

    setExpressRemaining(extras.expressRemaining ?? expressDuration)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expressStatus, expressEndsAt, extras.expressRemaining, expressDuration])

  // --- Sorteo rápido, dado y moneda sincronizados con /obs/sorteo-f94d ---
  const [excludeEliminated, setExcludeEliminated] = useState(true)
  const [onlyWithScore, setOnlyWithScore] = useState(false)
  const [diceRolling, setDiceRolling] = useState(false)
  const [dicePreview, setDicePreview] = useState<number>(extras.diceValue ?? 6)
  const [coinFlipping, setCoinFlipping] = useState(false)
  const [coinPreview, setCoinPreview] = useState<'Cara' | 'Sello'>(extras.coinSide ?? 'Cara')

  useEffect(() => {
    if (!diceRolling) setDicePreview(extras.diceValue ?? 6)
  }, [extras.diceValue, diceRolling])

  useEffect(() => {
    if (!coinFlipping) setCoinPreview(extras.coinSide ?? 'Cara')
  }, [extras.coinSide, coinFlipping])

  const raffleWinner: Participant | null = extras.raffleWinnerId
    ? state.participants.find((p) => p.id === extras.raffleWinnerId) ?? null
    : null

  // --- Notas rápidas ---
  const [newNote, setNewNote] = useState('')
  const [copiedNoteId, setCopiedNoteId] = useState<string | null>(null)

  function handleRunRaffle() {
    const pool = activeParticipants.filter((p) => {
      if (excludeEliminated && p.eliminatedFromGoals) return false
      if (onlyWithScore && p.score <= 0) return false
      return true
    })
    if (pool.length === 0) {
      onUpdateExtras({
        raffleWinnerId: null,
        lastQuickAction: 'raffle',
        lastQuickActionAt: Date.now(),
      })
      return
    }
    const picked = pool[Math.floor(Math.random() * pool.length)]
    onUpdateExtras({
      raffleWinnerId: picked.id,
      lastQuickAction: 'raffle',
      lastQuickActionAt: Date.now(),
    })
    if (!muted) playSynthSound('ding', volume)
  }

  function handleRollDice() {
    if (diceRolling) return
    setDiceRolling(true)
    const finalValue = 1 + Math.floor(Math.random() * 6)
    let ticks = 0
    const id = window.setInterval(() => {
      setDicePreview(1 + Math.floor(Math.random() * 6))
      ticks += 1
      if (ticks >= 8) {
        window.clearInterval(id)
        setDicePreview(finalValue)
        setDiceRolling(false)
        onUpdateExtras({
          diceValue: finalValue,
          lastQuickAction: 'dice',
          lastQuickActionAt: Date.now(),
        })
        if (!muted) playSynthSound('ding', volume)
      }
    }, 65)
  }

  function handleFlipCoin() {
    if (coinFlipping) return
    setCoinFlipping(true)
    const finalSide: 'Cara' | 'Sello' = Math.random() < 0.5 ? 'Cara' : 'Sello'
    let ticks = 0
    const id = window.setInterval(() => {
      setCoinPreview(Math.random() < 0.5 ? 'Cara' : 'Sello')
      ticks += 1
      if (ticks >= 7) {
        window.clearInterval(id)
        setCoinPreview(finalSide)
        setCoinFlipping(false)
        onUpdateExtras({
          coinSide: finalSide,
          lastQuickAction: 'coin',
          lastQuickActionAt: Date.now(),
        })
        if (!muted) playSynthSound('ding', volume)
      }
    }, 70)
  }

  return (
    <>
      <div className="page-heading compact">
        <div>
          <p className="eyebrow">Herramientas del directo</p>
          <h1>Extras</h1>
          <p>
            Elige una herramienta en el menú para configurarla y copia su enlace independiente para mostrarla en OBS o TikTok LIVE Studio.
          </p>
        </div>
      </div>

      {/* Menú organizado de opciones */}
      <nav className="extras-subnav" aria-label="Menú de herramientas extras">
        {EXTRAS_MENU.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`extras-subnav-btn ${section === item.id ? 'active' : ''}`}
            onClick={() => setSection(item.id)}
            aria-current={section === item.id ? 'page' : undefined}
          >
            <span className="extras-subnav-icon">
              <Icon name={item.icon} size={16} />
            </span>
            <span className="extras-subnav-text">
              <strong>
                {item.label}
                {item.hasLiveOverlay && <em className="extras-live-dot">LIVE</em>}
              </strong>
              <small>{item.hint}</small>
            </span>
          </button>
        ))}
      </nav>

      {/* 1. Ruletas personalizadas y estilos */}
      {section === 'ruleta' && (
        <RouletteStudio
          room={state.room}
          extras={extras}
          participants={state.participants}
          onUpdateExtras={onUpdateExtras}
          onPlaySound={(preset) => {
            if (!muted) playSynthSound(preset, volume)
          }}
        />
      )}

      {/* 2. Tap-Taps con ranking de usuarios */}
      {section === 'tap-taps' && (
        <TapTapsStudio extras={extras} onUpdateExtras={onUpdateExtras} />
      )}

      {/* 3. Encuestas en vivo por comentarios del chat */}
      {section === 'encuestas' && <PollStudio />}

      {/* 3. Cronómetro Express */}
      {section === 'cronometro' && (
        <div className="extras-section-stack">
          <ObsUrl slug={EXTRA_OBS_SLUGS.cronometro} label="Cronómetro Express" />

          <section className={`panel extras-card ${expressStatus === 'done' ? 'express-done' : ''}`}>
            <div className="panel-head">
              <div>
                <h2>Cronómetro Express</h2>
                <p>Alarma rápida independiente sincronizada con el enlace en vivo</p>
              </div>
              <span
                className={`goal-status-chip ${expressStatus === 'done' ? 'is-danger' : expressStatus === 'running' ? 'is-collecting' : 'is-waiting'}`}
              >
                {expressStatus === 'done'
                  ? '¡Tiempo!'
                  : expressStatus === 'running'
                    ? 'En curso'
                    : expressStatus === 'paused'
                      ? 'En pausa'
                      : 'Listo'}
              </span>
            </div>

            <div className="express-clock">{formatClock(expressRemaining)}</div>

            <div className="taptap-presets">
              {[30, 60, 120, 180, 300].map((sec) => (
                <button
                  type="button"
                  key={sec}
                  className={expressDuration === sec ? 'active' : ''}
                  onClick={() => {
                    completedEndAtRef.current = null
                    setExpressRemaining(sec)
                    onUpdateExtras({
                      expressDuration: sec,
                      expressRemaining: sec,
                      expressStatus: 'idle',
                      expressEndsAt: undefined,
                    })
                  }}
                >
                  {sec < 60 ? `${sec}s` : `${sec / 60}m`}
                </button>
              ))}
            </div>

            <div className="express-actions">
              <Button
                tone="primary"
                icon={expressStatus === 'running' ? 'pause' : 'play'}
                onClick={() => {
                  if (expressStatus === 'running') {
                    const rem = expressEndsAt
                      ? Math.max(0, Math.ceil((expressEndsAt - Date.now()) / 1000))
                      : expressRemaining
                    completedEndAtRef.current = null
                    setExpressRemaining(rem)
                    onUpdateExtras({
                      expressRemaining: rem,
                      expressStatus: 'paused',
                      expressEndsAt: undefined,
                    })
                  } else {
                    const start = expressRemaining > 0 ? expressRemaining : expressDuration
                    const endsAt = Date.now() + start * 1000
                    completedEndAtRef.current = null
                    setExpressRemaining(start)
                    onUpdateExtras({
                      expressDuration,
                      expressRemaining: start,
                      expressStatus: 'running',
                      expressEndsAt: endsAt,
                    })
                  }
                }}
              >
                {expressStatus === 'running' ? 'Pausar' : 'Iniciar'}
              </Button>
              <Button
                icon="rotate"
                onClick={() => {
                  completedEndAtRef.current = null
                  setExpressRemaining(expressDuration)
                  onUpdateExtras({
                    expressRemaining: expressDuration,
                    expressStatus: 'idle',
                    expressEndsAt: undefined,
                  })
                }}
              >
                Reiniciar
              </Button>
            </div>
          </section>
        </div>
      )}

      {/* 4. Sorteo, Dado y Moneda */}
      {section === 'sorteo' && (
        <div className="extras-section-stack">
          <ObsUrl slug={EXTRA_OBS_SLUGS.sorteo} label="Sorteo / Dado / Moneda" />

          <section className="panel extras-card">
            <div className="panel-head">
              <div>
                <h2>Sorteo, Dado y Moneda</h2>
                <p>Para desempates, turnos sorpresa y dinámicas rápidas (se muestra la última acción en vivo)</p>
              </div>
            </div>

            <div className="extras-raffle-box">
              <div className="extras-raffle-filters">
                <label className="extras-checkbox">
                  <input
                    type="checkbox"
                    checked={excludeEliminated}
                    onChange={(e) => setExcludeEliminated(e.target.checked)}
                  />
                  <span>Excluir eliminadas en Metas</span>
                </label>
                <label className="extras-checkbox">
                  <input
                    type="checkbox"
                    checked={onlyWithScore}
                    onChange={(e) => setOnlyWithScore(e.target.checked)}
                  />
                  <span>Solo con puntos &gt; 0</span>
                </label>
              </div>

              <Button tone="primary" icon="trophy" onClick={handleRunRaffle}>
                Elegir participante al azar
              </Button>

              {raffleWinner && (
                <div className="raffle-winner-card">
                  <Avatar person={raffleWinner} size={40} />
                  <div>
                    <strong>{raffleWinner.name}</strong>
                    <small>
                      {raffleWinner.user} · {raffleWinner.score.toLocaleString('es-CO')} pts
                    </small>
                  </div>
                </div>
              )}
            </div>

            <div className="dice-coin-grid">
              <button type="button" className="dice-coin-btn" onClick={handleRollDice}>
                <span>DADO (1–6)</span>
                <strong>{diceRolling ? '…' : dicePreview}</strong>
                <small>Clic para lanzar</small>
              </button>
              <button type="button" className="dice-coin-btn" onClick={handleFlipCoin}>
                <span>MONEDA</span>
                <strong>{coinFlipping ? '…' : coinPreview}</strong>
                <small>Clic para girar</small>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* 5. Botonera de sonidos */}
      {section === 'sonidos' && (
        <section className="panel extras-card">
          <div className="panel-head">
            <div>
              <h2>Botonera de sonidos</h2>
              <p>Efectos instantáneos locales con Web Audio API (no requiere archivos externos)</p>
            </div>
            <button
              type="button"
              className={`extras-mute-btn ${muted ? 'is-muted' : ''}`}
              onClick={() => setMuted((m) => !m)}
            >
              {muted ? 'Silenciado' : 'Audio activo'}
            </button>
          </div>

          <div className="soundboard-grid">
            {(
              [
                { id: 'victoria', label: '🏆 Victoria' },
                { id: 'campana', label: '🔔 Campana' },
                { id: 'ding', label: '✨ Ding' },
                { id: 'sniper', label: '⚡ Sniper' },
                { id: 'redoble', label: '🥁 Redoble' },
                { id: 'bomba', label: '💥 Bomba' },
              ] as Array<{ id: SoundPreset; label: string }>
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                className="soundboard-btn"
                disabled={muted}
                onClick={() => playSynthSound(btn.id, volume)}
              >
                {btn.label}
              </button>
            ))}
          </div>

          <label className="extras-volume-row">
            <span>Volumen ({Math.round(volume * 100)}%)</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
            />
          </label>
        </section>
      )}

      {/* 6. Notas y anuncios rápidos */}
      {section === 'notas' && (
        <section className="panel extras-card">
          <div className="panel-head">
            <div>
              <h2>Notas y anuncios rápidos</h2>
              <p>Guión de retos, menciones o avisos para copiar rápido durante el live</p>
            </div>
          </div>

          <div className="roulette-add-row">
            <input
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newNote.trim()) {
                  onUpdateExtras({
                    quickNotes: [
                      { id: `note-${Date.now()}`, text: newNote.trim(), done: false },
                      ...extras.quickNotes,
                    ],
                  })
                  setNewNote('')
                }
              }}
              placeholder="Escribe un recordatorio o mensaje del directo…"
            />
            <Button
              icon="plus"
              onClick={() => {
                if (!newNote.trim()) return
                onUpdateExtras({
                  quickNotes: [
                    { id: `note-${Date.now()}`, text: newNote.trim(), done: false },
                    ...extras.quickNotes,
                  ],
                })
                setNewNote('')
              }}
            >
              Agregar
            </Button>
          </div>

          <div className="extras-notes-list">
            {extras.quickNotes.length === 0 ? (
              <p className="vs-empty-note">Sin notas todavía.</p>
            ) : (
              extras.quickNotes.map((note) => (
                <div key={note.id} className={`extras-note-row ${note.done ? 'is-done' : ''}`}>
                  <label>
                    <input
                      type="checkbox"
                      checked={note.done}
                      onChange={() =>
                        onUpdateExtras({
                          quickNotes: extras.quickNotes.map((n) =>
                            n.id === note.id ? { ...n, done: !n.done } : n,
                          ),
                        })
                      }
                    />
                    <span>{note.text}</span>
                  </label>
                  <div>
                    <button
                      type="button"
                      className="extras-note-action"
                      onClick={() => {
                        void copyTextToClipboard(note.text).then((ok) => {
                          if (!ok) return
                          setCopiedNoteId(note.id)
                          window.setTimeout(
                            () => setCopiedNoteId((curr) => (curr === note.id ? null : curr)),
                            1500,
                          )
                        })
                      }}
                    >
                      {copiedNoteId === note.id ? 'Copiado' : 'Copiar'}
                    </button>
                    <button
                      type="button"
                      className="extras-note-action is-del"
                      onClick={() =>
                        onUpdateExtras({
                          quickNotes: extras.quickNotes.filter((n) => n.id !== note.id),
                        })
                      }
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </>
  )
}

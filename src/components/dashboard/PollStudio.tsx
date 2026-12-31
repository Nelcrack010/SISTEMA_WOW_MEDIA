'use client'

import { useCallback, useEffect, useState } from 'react'
import { EXTRA_OBS_SLUGS, formatClock } from '@/lib/wowmedia-defaults'
import type { LivePollState } from '@/types/wowmedia'
import type { ConnectorStatus } from './TikTokConnector'
import { Button, Icon, ObsUrl } from './ui'

type DraftOption = { label: string; keyword: string; color: string }

const OPTION_COLORS = ['#10b981', '#ef4444', '#3b82f6', '#a855f7']

const POLL_PRESETS: Array<{
  id: string
  label: string
  question: string
  options: DraftOption[]
}> = [
  {
    id: 'si-no',
    label: 'SÍ / NO',
    question: '¿Hacemos reto especial ahora?',
    options: [
      { label: 'SÍ', keyword: 'SI', color: OPTION_COLORS[0] },
      { label: 'NO', keyword: 'NO', color: OPTION_COLORS[1] },
    ],
  },
  {
    id: 'a-b',
    label: 'Opción A / B',
    question: '¿Cuál eligen en el chat?',
    options: [
      { label: 'Opción A', keyword: 'A', color: '#3b82f6' },
      { label: 'Opción B', keyword: 'B', color: '#ec4899' },
    ],
  },
  {
    id: '1-2-3',
    label: '1 / 2 / 3',
    question: '¿Qué dinámica sigue?',
    options: [
      { label: 'Reto 1', keyword: '1', color: '#10b981' },
      { label: 'Reto 2', keyword: '2', color: '#f59e0b' },
      { label: 'Reto 3', keyword: '3', color: '#8b5cf6' },
    ],
  },
]

/**
 * Estudio de encuestas en vivo conectadas a los comentarios de TikTok Live.
 * Permite crear encuestas tipo SÍ/NO (o 2–4 opciones), contabiliza 1 voto por usuario
 * en tiempo real y cierra automáticamente cuando se acaba el tiempo.
 */
export function PollStudio() {
  const [poll, setPoll] = useState<LivePollState | null>(null)
  const [question, setQuestion] = useState(POLL_PRESETS[0].question)
  const [options, setOptions] = useState<DraftOption[]>(POLL_PRESETS[0].options)
  const [durationSeconds, setDurationSeconds] = useState(60)
  const [allowVoteChange, setAllowVoteChange] = useState(true)
  const [busy, setBusy] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())

  const [liveConnected, setLiveConnected] = useState(false)
  const [connectedUser, setConnectedUser] = useState('')
  const [connectedRoomId, setConnectedRoomId] = useState('')
  const [listenerVersion, setListenerVersion] = useState(0)
  const [reconnecting, setReconnecting] = useState(false)

  const fetchPoll = useCallback(async () => {
    try {
      const [pollRes, tkRes] = await Promise.all([
        fetch('/api/wowmedia/poll', { cache: 'no-store' }),
        fetch('/api/wowmedia/tiktok', { cache: 'no-store' }),
      ])
      if (pollRes.ok) {
        const data = (await pollRes.json()) as { poll?: LivePollState }
        if (data.poll) setPoll(data.poll)
      }
      if (tkRes.ok) {
        const data = (await tkRes.json()) as { tiktok?: ConnectorStatus }
        const tk = data.tiktok
        if (tk) {
          setLiveConnected(tk.status === 'connected')
          setConnectedUser(tk.username || '')
          setConnectedRoomId(tk.roomId || '')
          setListenerVersion(Number(tk.listenerVersion ?? 0) || 0)
        }
      }
    } catch {
      // Ignorar errores momentáneos de red local
    }
  }, [])

  useEffect(() => {
    void fetchPoll()
    const id = window.setInterval(fetchPoll, 1200)
    return () => window.clearInterval(id)
  }, [fetchPoll])

  useEffect(() => {
    if (poll?.status !== 'running') return
    const id = window.setInterval(() => setNowMs(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [poll?.status])

  const liveRemaining =
    poll?.status === 'running' && poll.endsAt
      ? Math.max(0, Math.ceil((poll.endsAt - nowMs) / 1000))
      : (poll?.remainingSeconds ?? durationSeconds)
  const isRunning = poll?.status === 'running' && liveRemaining > 0
  const isFinished =
    poll?.status === 'finished' || (poll?.status === 'running' && liveRemaining <= 0)
  const totalVotes = poll?.totalVotes ?? 0
  const maxVotes = Math.max(0, ...(poll?.options.map((o) => o.votes) ?? [0]))
  const winners =
    maxVotes > 0 ? (poll?.options.filter((o) => o.votes === maxVotes) ?? []) : []
  const needsChatUpgrade = liveConnected && Boolean(connectedUser) && listenerVersion < 4

  async function handleReconnectForChat() {
    if (!connectedUser || reconnecting) return
    setReconnecting(true)
    try {
      await fetch('/api/wowmedia/tiktok', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'connect',
          username: connectedUser,
          ...(connectedRoomId ? { roomId: connectedRoomId } : {}),
        }),
      })
      window.setTimeout(() => void fetchPoll(), 1800)
    } finally {
      window.setTimeout(() => setReconnecting(false), 2500)
    }
  }

  async function callPollAction(payload: Record<string, unknown>) {
    setBusy(true)
    try {
      const res = await fetch('/api/wowmedia/poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (res.ok) {
        const data = (await res.json()) as { poll?: LivePollState }
        if (data.poll) setPoll(data.poll)
      }
    } finally {
      setBusy(false)
    }
  }

  function handleStart() {
    const cleanOpts = options
      .map((o, idx) => ({
        label: o.label.trim() || `Opción ${idx + 1}`,
        keyword: o.keyword.trim() || o.label.trim() || String(idx + 1),
        color: o.color,
      }))
      .filter((o) => o.label)
    if (cleanOpts.length < 2) return
    void callPollAction({
      action: 'start',
      question: question.trim() || 'Encuesta en vivo',
      options: cleanOpts,
      durationSeconds,
      allowVoteChange,
    })
  }

  return (
    <div className="extras-section-stack">
      <ObsUrl slug={EXTRA_OBS_SLUGS.encuesta} label="Encuesta en vivo" />

      {needsChatUpgrade && (
        <div className="taptap-warning-bar is-upgrade" role="alert">
          <Icon name="warning" size={16} />
          <span>
            La conexión actual con <strong>@{connectedUser}</strong> se abrió antes de habilitar la
            lectura de comentarios para encuestas. Actualízala una sola vez para contar votos del
            chat.
          </span>
          <Button
            tone="primary"
            icon="rotate"
            disabled={reconnecting}
            onClick={() => void handleReconnectForChat()}
          >
            {reconnecting ? 'Actualizando…' : 'Actualizar conexión'}
          </Button>
        </div>
      )}

      <div className="poll-studio-grid">
        {/* Panel 1: Configurar y lanzar encuesta */}
        <section className="panel extras-card">
          <div className="panel-head">
            <div>
              <h2>Configurar encuesta</h2>
              <p>Los espectadores votan escribiendo la palabra clave en los comentarios</p>
            </div>
            <div className="extras-mode-pills">
              {POLL_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setQuestion(preset.question)
                    setOptions(preset.options.map((o) => ({ ...o })))
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <label className="extras-field">
            <span>Pregunta de la encuesta</span>
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ej. ¿Hacemos reto doble?"
            />
          </label>

          <div className="poll-options-editor">
            <div className="poll-options-head">
              <span className="roulette-block-label">Opciones (2 a 4)</span>
              {options.length < 4 && (
                <button
                  type="button"
                  className="poll-add-opt-btn"
                  onClick={() =>
                    setOptions((prev) => [
                      ...prev,
                      {
                        label: `Opción ${prev.length + 1}`,
                        keyword: String(prev.length + 1),
                        color: OPTION_COLORS[prev.length % OPTION_COLORS.length],
                      },
                    ])
                  }
                >
                  + Añadir opción
                </button>
              )}
            </div>

            {options.map((opt, idx) => (
              <div key={idx} className="poll-option-input-row">
                <span className="poll-color-dot" style={{ background: opt.color }} />
                <input
                  value={opt.label}
                  onChange={(e) =>
                    setOptions((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item)),
                    )
                  }
                  placeholder={`Texto opción ${idx + 1}`}
                  aria-label={`Texto de la opción ${idx + 1}`}
                />
                <input
                  className="poll-keyword-input"
                  value={opt.keyword}
                  onChange={(e) =>
                    setOptions((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, keyword: e.target.value } : item,
                      ),
                    )
                  }
                  placeholder="Palabra"
                  aria-label={`Palabra clave en comentarios para opción ${idx + 1}`}
                  title="Palabra que debe escribir el usuario en el chat (sin importar acentos ni mayúsculas)"
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    className="extras-note-action is-del"
                    onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label={`Quitar opción ${idx + 1}`}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="taptap-source-bar">
            <span className="roulette-block-label">Duración de la encuesta</span>
            <div className="taptap-presets">
              {[30, 60, 120, 180, 300].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  className={durationSeconds === sec ? 'active' : ''}
                  onClick={() => setDurationSeconds(sec)}
                >
                  {sec < 60 ? `${sec}s` : `${sec / 60}m`}
                </button>
              ))}
            </div>
          </div>

          <label className="extras-checkbox">
            <input
              type="checkbox"
              checked={allowVoteChange}
              onChange={(e) => setAllowVoteChange(e.target.checked)}
            />
            <span>Permitir que un usuario cambie su voto (siempre cuenta 1 por persona)</span>
          </label>

          <div className="poll-actions-row">
            <Button
              tone="primary"
              icon="play"
              disabled={busy}
              onClick={handleStart}
            >
              {isRunning ? 'Reiniciar con estos datos' : 'Iniciar encuesta'}
            </Button>
            {isRunning && (
              <Button
                tone="danger"
                icon="pause"
                disabled={busy}
                onClick={() => void callPollAction({ action: 'stop' })}
              >
                Detener ahora
              </Button>
            )}
            <Button
              icon="rotate"
              disabled={busy || (!poll || (poll.status === 'idle' && totalVotes === 0))}
              onClick={() => void callPollAction({ action: 'reset' })}
            >
              Reiniciar
            </Button>
          </div>
        </section>

        {/* Panel 2: Resultados en vivo y votos recientes */}
        <section className={`panel extras-card ${isFinished ? 'poll-finished-panel' : ''}`}>
          <div className="panel-head">
            <div>
              <h2>{poll?.question || 'Resultados en vivo'}</h2>
              <p>
                {liveConnected
                  ? `Escuchando chat de @${connectedUser}`
                  : 'Conecta el LIVE para contar votos reales (también puedes probar con +1)'}
              </p>
            </div>
            <span
              className={`goal-status-chip ${
                isRunning ? 'is-collecting' : isFinished ? 'is-won' : 'is-waiting'
              }`}
            >
              {isRunning ? 'En curso' : isFinished ? 'Finalizada' : 'Lista'}
            </span>
          </div>

          <div className="poll-live-summary">
            <div className={`poll-live-clock ${isRunning && liveRemaining <= 10 ? 'is-danger' : ''}`}>
              {formatClock(liveRemaining)}
            </div>
            <div className="poll-live-total">
              <strong>{totalVotes.toLocaleString('es-CO')}</strong>
              <span>{totalVotes === 1 ? 'voto contado' : 'votos contados'}</span>
            </div>
          </div>

          <div className="poll-results-list">
            {(poll?.options ?? []).map((opt) => {
              const pct = totalVotes > 0 ? Math.round((opt.votes / totalVotes) * 100) : 0
              const isWinner = isFinished && maxVotes > 0 && opt.votes === maxVotes
              return (
                <div
                  key={opt.id}
                  className={`poll-result-row ${isWinner ? 'is-winner' : ''}`}
                >
                  <div className="poll-result-top">
                    <span className="poll-result-label">
                      <i style={{ background: opt.color }} />
                      <strong>{opt.label}</strong>
                      <small>comenta &quot;{opt.keyword}&quot;</small>
                      {isWinner && (
                        <em className="poll-winner-tag">
                          {winners.length > 1 ? 'Empate' : 'Ganadora'}
                        </em>
                      )}
                    </span>
                    <span className="poll-result-nums">
                      <b>{pct}%</b>
                      <small>({opt.votes.toLocaleString('es-CO')})</small>
                    </span>
                  </div>
                  <div className="poll-result-track">
                    <span style={{ width: `${pct}%`, background: opt.color }} />
                  </div>
                  <div className="poll-manual-btns">
                    <button
                      type="button"
                      onClick={() =>
                        void callPollAction({ action: 'manualVote', optionId: opt.id, delta: -1 })
                      }
                    >
                      −1
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void callPollAction({ action: 'manualVote', optionId: opt.id, delta: 1 })
                      }
                    >
                      +1
                    </button>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="poll-recent-votes">
            <span className="roulette-block-label">Últimos votos del chat</span>
            {(poll?.recentVotes ?? []).length === 0 ? (
              <p className="vs-empty-note">
                Aún no entran votos. Cuando inicies la encuesta y escriban en el chat aparecerán aquí.
              </p>
            ) : (
              <ul>
                {(poll?.recentVotes ?? []).slice(0, 8).map((v, idx) => (
                  <li key={`${v.username}-${v.at}-${idx}`}>
                    <strong>{v.displayName}</strong>
                    <small>@{v.username}</small>
                    <em>{v.optionLabel}</em>
                    <span>{v.at}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

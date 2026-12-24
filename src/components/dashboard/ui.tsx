'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { OBS_SLUGS, formatClock } from '@/lib/wowmedia-defaults'
import type { EventName, EventTimerState, GiftCatalogItem, Participant } from '@/types/wowmedia'

export type IconName =
  | 'live'
  | 'trophy'
  | 'settings'
  | 'monitor'
  | 'report'
  | 'search'
  | 'play'
  | 'plus'
  | 'more'
  | 'gift'
  | 'copy'
  | 'download'
  | 'calendar'
  | 'users'
  | 'clock'
  | 'diamond'
  | 'link'
  | 'chevron'
  | 'edit'
  | 'fog'
  | 'snow'
  | 'check'
  | 'trash'
  | 'warning'
  | 'zap'
  | 'pause'
  | 'rotate'
  | 'external'
  | 'x'
  | 'minus'
  | 'logout'
  | 'sparkles'
  | 'history'

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    live: (
      <>
        <path d="M8 15a5 5 0 0 1 0-6M5 18a9 9 0 0 1 0-12M16 9a5 5 0 0 1 0 6M19 6a9 9 0 0 1 0 12" />
        <circle cx="12" cy="12" r="2" />
      </>
    ),
    trophy: (
      <>
        <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z" />
        <path d="M7 6H4v2a4 4 0 0 0 4 4M17 6h3v2a4 4 0 0 1-4 4" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.4-2.4 1A8 8 0 0 0 15 6l-.3-2.6h-4L10.4 6A8 8 0 0 0 9 7L6.6 6 4.5 9.5 6.6 11a7 7 0 0 0 0 2l-2 1.5 2 3.4 2.4-1A8 8 0 0 0 10.5 18l.3 2.6h4L15 18a8 8 0 0 0 1.5-1l2.4 1 2-3.5-2-1.5a7 7 0 0 0 .1-1Z" />
      </>
    ),
    monitor: (
      <>
        <rect x="3" y="4" width="18" height="13" rx="2" />
        <path d="M8 21h8M12 17v4" />
      </>
    ),
    report: <path d="M4 19V9M10 19V5M16 19v-7M22 19H2" />,
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </>
    ),
    play: <path d="m9 7 8 5-8 5V7Z" />,
    plus: <path d="M12 5v14M5 12h14" />,
    more: (
      <>
        <circle cx="5" cy="12" r="1" />
        <circle cx="12" cy="12" r="1" />
        <circle cx="19" cy="12" r="1" />
      </>
    ),
    gift: (
      <>
        <rect x="3" y="8" width="18" height="13" rx="2" />
        <path d="M12 8v13M3 12h18M7.5 8C5 8 4 6.8 4 5.5S5 3 6.5 3C9 3 12 8 12 8M16.5 8C19 8 20 6.8 20 5.5S19 3 17.5 3C15 3 12 8 12 8" />
      </>
    ),
    copy: (
      <>
        <rect x="8" y="8" width="12" height="12" rx="2" />
        <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
      </>
    ),
    download: (
      <>
        <path d="M12 3v12M7 10l5 5 5-5" />
        <path d="M5 21h14" />
      </>
    ),
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M16 3v4M8 3v4M3 10h18" />
      </>
    ),
    users: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    diamond: <path d="m12 21 9-10-4-6H7l-4 6 9 10ZM3 11h18" />,
    link: (
      <>
        <path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.2 1.2" />
        <path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.2-1.2" />
      </>
    ),
    chevron: <path d="m9 18 6-6-6-6" />,
    edit: (
      <>
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />
      </>
    ),
    fog: <path d="M4 8h11M2 12h18M7 16h13" />,
    snow: (
      <>
        <path d="M12 2v20M4 7l16 10M20 7 4 17M8 4l4 3 4-3M8 20l4-3 4 3" />
      </>
    ),
    check: <path d="m5 12 5 5L20 7" />,
    trash: (
      <>
        <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
      </>
    ),
    warning: (
      <>
        <path d="M12 9v4M12 17h.01" />
        <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
      </>
    ),
    zap: <path d="M13 2 3 14h7l-1 8 10-12h-7l1-8Z" />,
    pause: (
      <>
        <rect x="6" y="4" width="4" height="16" rx="1" />
        <rect x="14" y="4" width="4" height="16" rx="1" />
      </>
    ),
    rotate: (
      <>
        <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
        <path d="M3 3v5h5" />
      </>
    ),
    external: (
      <>
        <path d="M15 3h6v6M10 14 21 3" />
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      </>
    ),
    x: <path d="M18 6 6 18M6 6l12 12" />,
    minus: <path d="M5 12h14" />,
    logout: (
      <>
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
        <path d="m16 17 5-5-5-5M21 12H9" />
      </>
    ),
    sparkles: (
      <>
        <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z" />
      </>
    ),
    history: (
      <>
        <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
        <path d="M3 3v5h5" />
        <path d="M12 7v5l3 2" />
      </>
    ),
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  )
}

/**
 * Logo compacto de TikTok para identificar cuentas y regalos vinculados.
 */
export function TikTokLogo({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#25F4EE"
        d="M16.6 5.8A4.28 4.28 0 0 1 15.54 3h-3.1v12.4a2.59 2.59 0 1 1-1.82-2.47V9.77a5.7 5.7 0 1 0 4.92 5.65V9.13a7.34 7.34 0 0 0 4.3 1.38V7.4a4.28 4.28 0 0 1-3.24-1.6Z"
        transform="translate(-0.7 -0.4)"
      />
      <path
        fill="#FE2C55"
        d="M16.6 5.8A4.28 4.28 0 0 1 15.54 3h-3.1v12.4a2.59 2.59 0 1 1-1.82-2.47V9.77a5.7 5.7 0 1 0 4.92 5.65V9.13a7.34 7.34 0 0 0 4.3 1.38V7.4a4.28 4.28 0 0 1-3.24-1.6Z"
        transform="translate(0.6 0.4)"
      />
      <path
        fill="#101528"
        d="M16.6 5.8A4.28 4.28 0 0 1 15.54 3h-3.1v12.4a2.59 2.59 0 1 1-1.82-2.47V9.77a5.7 5.7 0 1 0 4.92 5.65V9.13a7.34 7.34 0 0 0 4.3 1.38V7.4a4.28 4.28 0 0 1-3.24-1.6Z"
      />
    </svg>
  )
}

const GIFT_FALLBACK_SYMBOLS: Record<string, string> = {
  rosa: '🌹',
  'rosa x10': '💐',
  corazon: '💖',
  tiktok: '🎵',
  helado: '🍦',
  microfono: '🎤',
  confeti: '🎉',
  perfume: '🧴',
  gafas: '🕶️',
  corona: '👑',
  'fuego artificial': '🎆',
  diamante: '💎',
  galaxia: '🌌',
  cohete: '🚀',
  leon: '🦁',
  castillo: '🏰',
  dragon: '🐉',
  'universo tiktok': '🪐',
}

export function normalizeGiftKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

export function resolveGiftIconUrl(
  giftName: string,
  catalog?: GiftCatalogItem[],
  explicitUrl?: string,
): string | undefined {
  if (explicitUrl) return explicitUrl
  if (!catalog) return undefined
  const key = normalizeGiftKey(giftName)
  return (
    catalog.find((g) => normalizeGiftKey(g.name) === key)?.iconUrl ??
    catalog.find(
      (g) =>
        normalizeGiftKey(g.name).includes(key) || key.includes(normalizeGiftKey(g.name)),
    )?.iconUrl
  )
}

/**
 * Icono visual de un regalo de TikTok: prioriza la imagen real extraída de TikTok CDN.
 */
export function GiftBadgeIcon({
  name,
  iconUrl,
  size = 24,
  className = '',
}: {
  name: string
  iconUrl?: string
  size?: number
  className?: string
}) {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [iconUrl])

  if (iconUrl && !failed) {
    return (
      <img
        src={iconUrl}
        alt={name}
        title={name}
        width={size}
        height={size}
        className={`tiktok-gift-img ${className}`.trim()}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    )
  }

  const key = normalizeGiftKey(name)
  const fallback =
    GIFT_FALLBACK_SYMBOLS[key] ??
    Object.entries(GIFT_FALLBACK_SYMBOLS).find(([k]) => key.includes(k))?.[1] ??
    '🎁'

  return (
    <span
      className={`tiktok-gift-fallback ${className}`.trim()}
      style={{ width: size, height: size, fontSize: Math.max(12, Math.round(size * 0.72)) }}
      title={name}
      aria-label={name}
    >
      {fallback}
    </span>
  )
}

export function Avatar({
  person,
  size = 40,
}: {
  person: Pick<Participant, 'name' | 'id' | 'avatarUrl'>
  size?: number
}) {
  const [imgFailed, setImgFailed] = useState(false)
  const colors = ['#EDE9FE', '#DBEAFE', '#FCE7F3', '#D1FAE5', '#FEF3C7', '#FFE4E6']
  const showImage = Boolean(person.avatarUrl && !imgFailed)

  useEffect(() => {
    setImgFailed(false)
  }, [person.avatarUrl])

  return (
    <div
      className={`avatar ${showImage ? 'has-photo' : ''}`}
      style={{
        width: size,
        height: size,
        background: colors[(Math.max(1, person.id) - 1) % colors.length],
      }}
    >
      {showImage ? (
        <img
          src={person.avatarUrl}
          alt={person.name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
        />
      ) : (
        person.name.slice(0, 2).toUpperCase()
      )}
    </div>
  )
}

export function Button({
  children,
  tone = 'default',
  icon,
  onClick,
  disabled = false,
  type = 'button',
  className = '',
}: {
  children: ReactNode
  tone?: 'default' | 'primary' | 'danger'
  icon?: IconName
  onClick?: () => void
  disabled?: boolean
  type?: 'button' | 'submit'
  className?: string
}) {
  return (
    <button
      type={type}
      className={`btn btn-${tone} ${className}`.trim()}
      onClick={onClick}
      disabled={disabled}
    >
      {icon && <Icon name={icon} size={15} />} {children}
    </button>
  )
}

/**
 * Muestra la URL real de OBS Browser Source con copia rápida y apertura directa.
 */
export function ObsUrl({ event }: { event: EventName }) {
  const [copied, setCopied] = useState(false)
  const [origin, setOrigin] = useState('')

  useEffect(() => {
    setOrigin(window.location.origin)
  }, [])

  const path = `/obs/${OBS_SLUGS[event]}`
  const url = origin ? `${origin}${path}` : path

  function handleCopy() {
    void navigator.clipboard?.writeText(url)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div className="event-obs">
      <span>
        <span className="event-obs-icon">
          <Icon name="link" size={15} />
        </span>
        <span>
          <small>URL OBS independiente</small>
          <strong>{url}</strong>
        </span>
      </span>
      <div className="event-obs-actions">
        <a className="btn btn-default" href={path} target="_blank" rel="noreferrer">
          <Icon name="external" size={14} /> Abrir OBS
        </a>
        <Button tone={copied ? 'primary' : 'default'} icon={copied ? 'check' : 'copy'} onClick={handleCopy}>
          {copied ? 'Copiada' : 'Copiar URL'}
        </Button>
      </div>
    </div>
  )
}

export function WidgetPerson({
  person,
  rank,
  muted = false,
  hideScore = false,
  hideName = false,
  displayScore,
  giftCatalog,
}: {
  person: Participant
  rank?: number
  muted?: boolean
  hideScore?: boolean
  hideName?: boolean
  displayScore?: number
  giftCatalog?: GiftCatalogItem[]
}) {
  const score = displayScore ?? person.score
  const giftUrl = resolveGiftIconUrl(person.gift, giftCatalog, person.giftIconUrl)
  return (
    <div className={`widget-person ${muted ? 'muted' : ''}`}>
      {rank && (
        <span className="widget-rank">
          <Icon name="trophy" size={10} />
          {rank}
        </span>
      )}
      <Avatar person={person} size={48} />
      <strong>{hideName ? 'Participante' : person.name}</strong>
      <small>{hideName ? '@oculto' : person.user}</small>
      <span className="widget-gift-chip" title={person.gift}>
        <GiftBadgeIcon name={person.gift} iconUrl={giftUrl} size={20} />
      </span>
      <b>{hideScore ? '??? pts' : `${score.toLocaleString('es-CO')} pts`}</b>
    </div>
  )
}

/**
 * Temporizador en vivo con edición directa de minutos/segundos y ajustes rápidos en todas las dinámicas.
 */
export function EditableTimer({
  label,
  timer,
  variant = 'center',
  onUpdateSeconds,
  onSaveDefaultDuration,
}: {
  label: string
  timer: EventTimerState
  variant?: 'center' | 'small' | 'horizontal' | 'inline'
  onUpdateSeconds: (nextRemaining: number, alsoUpdateDefault?: boolean) => void
  onSaveDefaultDuration?: (nextDuration: number) => void
}) {
  const [editing, setEditing] = useState(false)
  const [minutes, setMinutes] = useState(String(Math.floor(timer.remainingSeconds / 60)))
  const [seconds, setSeconds] = useState(String(timer.remainingSeconds % 60).padStart(2, '0'))
  const [saveAsDefault, setSaveAsDefault] = useState(true)

  useEffect(() => {
    if (!editing) {
      setMinutes(String(Math.floor(timer.remainingSeconds / 60)))
      setSeconds(String(timer.remainingSeconds % 60).padStart(2, '0'))
    }
  }, [timer.remainingSeconds, editing])

  function applyCustomTime() {
    const mins = Math.max(0, Math.min(599, Number.parseInt(minutes || '0', 10) || 0))
    const secs = Math.max(0, Math.min(59, Number.parseInt(seconds || '0', 10) || 0))
    const total = Math.max(5, mins * 60 + secs)
    onUpdateSeconds(total, saveAsDefault)
    if (saveAsDefault && onSaveDefaultDuration) {
      onSaveDefaultDuration(total)
    }
    setEditing(false)
  }

  function adjustDelta(delta: number) {
    const next = Math.max(0, timer.remainingSeconds + delta)
    onUpdateSeconds(next, false)
  }

  const statusText =
    timer.status === 'running'
      ? 'EN CURSO'
      : timer.status === 'paused'
        ? 'PAUSADO'
        : timer.status === 'finished'
          ? 'FINALIZADO'
          : 'LISTO'

  return (
    <div className={`editable-timer variant-${variant} status-${timer.status}`}>
      <div className={`game-timer ${variant === 'small' ? 'small' : variant === 'horizontal' ? 'horizontal' : ''}`}>
        <span>
          {label} · <em>{statusText}</em>
        </span>
        <div className="timer-clock-row">
          <strong>{formatClock(timer.remainingSeconds)}</strong>
          <button
            type="button"
            className={`timer-edit-btn ${editing ? 'active' : ''}`}
            onClick={() => setEditing((prev) => !prev)}
            title="Editar tiempo de esta dinámica"
          >
            <Icon name={editing ? 'x' : 'edit'} size={12} />
            <span>{editing ? 'Cerrar' : 'Editar tiempo'}</span>
          </button>
        </div>
      </div>

      {editing && (
        <div className="timer-editor-popover" role="dialog" aria-label="Editor de tiempo">
          <div className="timer-inputs-row">
            <label>
              <span>Min</span>
              <input
                type="number"
                min={0}
                max={599}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </label>
            <b>:</b>
            <label>
              <span>Seg</span>
              <input
                type="number"
                min={0}
                max={59}
                value={seconds}
                onChange={(e) => setSeconds(e.target.value)}
              />
            </label>
            <Button tone="primary" icon="check" onClick={applyCustomTime}>
              Aplicar
            </Button>
          </div>

          <div className="timer-quick-adjust">
            {[-60, -30, -10, 10, 30, 60].map((delta) => (
              <button key={delta} type="button" onClick={() => adjustDelta(delta)}>
                {delta > 0 ? `+${delta === 60 ? '1m' : `${delta}s`}` : delta === -60 ? '-1m' : `${delta}s`}
              </button>
            ))}
          </div>

          <div className="timer-presets-row">
            {[
              ['00:30', 30],
              ['01:30', 90],
              ['03:00', 180],
              ['05:00', 300],
              ['10:00', 600],
            ].map(([lbl, sec]) => (
              <button
                key={String(lbl)}
                type="button"
                onClick={() => {
                  const val = Number(sec)
                  setMinutes(String(Math.floor(val / 60)))
                  setSeconds(String(val % 60).padStart(2, '0'))
                  onUpdateSeconds(val, saveAsDefault)
                  if (saveAsDefault && onSaveDefaultDuration) onSaveDefaultDuration(val)
                }}
              >
                {lbl}
              </button>
            ))}
          </div>

          <label className="timer-default-check">
            <input
              type="checkbox"
              checked={saveAsDefault}
              onChange={(e) => setSaveAsDefault(e.target.checked)}
            />
            <span>Guardar también como duración base de la dinámica</span>
          </label>
        </div>
      )}
    </div>
  )
}

'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from './ui'

export type TikTokLikerEntry = {
  username: string
  displayName: string
  avatarUrl?: string
  likes: number
  lastAt: string
}

export type ConnectorStatus = {
  status: 'disconnected' | 'connecting' | 'connected' | 'error'
  username: string
  roomId?: string
  roomDisplayName?: string
  roomAvatarUrl?: string
  viewerCount?: number
  error?: string
  connectedAt?: string
  giftsReceived: number
  membersJoined: number
  likesReceived: number
  roomTotalLikes?: number
  topLikers?: TikTokLikerEntry[]
  uniqueLikersCount?: number
  listenerVersion?: number
}

export type TikTokProfilePreview = {
  found: boolean
  username: string
  displayName: string
  avatarUrl?: string
  verified?: boolean
  followers?: number
  isLive: boolean
  roomId?: string
  viewerCount?: number
  profileUrl: string
  source: 'live' | 'page' | 'oembed' | 'none'
  error?: string
}

const POLL_INTERVAL_MS = 2800

export function TikTokConnector({
  room,
  onRoomLinked,
}: {
  room: string
  onRoomLinked?: (handle: string, profile?: TikTokProfilePreview) => void
}) {
  const [input, setInput] = useState(room.replace(/^@/, ''))
  const [roomIdInput, setRoomIdInput] = useState('')
  const [status, setStatus] = useState<ConnectorStatus>({
    status: 'disconnected',
    username: '',
    giftsReceived: 0,
    membersJoined: 0,
    likesReceived: 0,
  })
  const [preview, setPreview] = useState<TikTokProfilePreview | null>(null)
  const [lookingUp, setLookingUp] = useState(false)
  const [avatarFailed, setAvatarFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const lookupAbortRef = useRef<AbortController | null>(null)
  const lastRoomPropRef = useRef(room)

  // Sincronizar el campo cuando cambia la sala desde fuera
  useEffect(() => {
    if (room !== lastRoomPropRef.current) {
      lastRoomPropRef.current = room
      setInput(room.replace(/^@/, ''))
    }
  }, [room])

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/wowmedia/tiktok', { cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as { tiktok: ConnectorStatus }
      setStatus(data.tiktok)
    } catch {
      // Ignorar errores momentáneos de red local
    }
  }, [])

  useEffect(() => {
    void fetchStatus()
    pollRef.current = setInterval(fetchStatus, POLL_INTERVAL_MS)
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [fetchStatus])

  // Búsqueda y vinculación automática al escribir el usuario de TikTok
  useEffect(() => {
    const clean = input.trim().replace(/^@+/, '')
    if (clean.length < 2 || status.status === 'connected' || status.status === 'connecting') {
      setPreview(null)
      setLookingUp(false)
      return
    }

    const timer = window.setTimeout(async () => {
      lookupAbortRef.current?.abort()
      const controller = new AbortController()
      lookupAbortRef.current = controller
      setLookingUp(true)
      setAvatarFailed(false)

      try {
        const res = await fetch(
          `/api/wowmedia/tiktok-profile?username=${encodeURIComponent(clean)}`,
          { cache: 'no-store', signal: controller.signal },
        )
        if (!res.ok) {
          setPreview(null)
          return
        }
        const data = (await res.json()) as { profile?: TikTokProfilePreview }
        if (data.profile) {
          setPreview(data.profile)
        }
      } catch {
        // Ignorar abortos
      } finally {
        if (!controller.signal.aborted) {
          setLookingUp(false)
        }
      }
    }, 650)

    return () => {
      window.clearTimeout(timer)
    }
  }, [input, status.status])

  async function handleConnect() {
    const username = input.trim().replace(/^@+/, '')
    if (!username) return
    const manualRoomId = roomIdInput.trim().replace(/\D/g, '')
    const previewRoomId =
      preview?.username.toLowerCase() === username.toLowerCase() &&
      preview.isLive &&
      preview.roomId &&
      /^\d{10,24}$/.test(preview.roomId)
        ? preview.roomId
        : ''
    const resolvedRoomId = manualRoomId.length >= 10 ? manualRoomId : previewRoomId
    setBusy(true)
    try {
      const res = await fetch('/api/wowmedia/tiktok', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'connect',
          username,
          ...(resolvedRoomId ? { roomId: resolvedRoomId } : {}),
        }),
      })
      if (res.ok) {
        onRoomLinked?.(`@${username}`, preview ?? undefined)
      } else {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        setStatus((prev) => ({
          ...prev,
          status: 'error',
          username,
          error:
            data?.error ??
            (res.status === 401
              ? 'Tu sesión expiró. Vuelve a iniciar sesión para conectar el LIVE.'
              : `No se pudo iniciar la conexión (HTTP ${res.status}).`),
        }))
        return
      }
      await fetchStatus()
    } catch {
      setStatus((prev) => ({
        ...prev,
        status: 'error',
        username,
        error: 'No se pudo contactar con el servidor local.',
      }))
    } finally {
      setBusy(false)
    }
  }

  async function handleDisconnect() {
    setBusy(true)
    try {
      await fetch('/api/wowmedia/tiktok', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'disconnect' }),
      })
      await fetchStatus()
    } finally {
      setBusy(false)
    }
  }

  const isConnected = status.status === 'connected'
  const isConnecting = status.status === 'connecting'
  const hasError = status.status === 'error'
  const displayAvatar = status.roomAvatarUrl || preview?.avatarUrl

  return (
    <div className="tiktok-connector-panel">
      <div className="tiktok-connector-header">
        <span
          className={`tiktok-status-pill ${
            isConnected
              ? 'connected'
              : isConnecting
                ? 'connecting'
                : hasError
                  ? 'error'
                  : 'disconnected'
          }`}
        >
          <i className="tiktok-dot" />
          {isConnected
            ? `Live · @${status.username}`
            : isConnecting
              ? 'Conectando…'
              : hasError
                ? 'Sin Live'
                : 'TikTok'}
        </span>
      </div>

      {!isConnected && !isConnecting && (
        <div className="tiktok-connector-form">
          {preview?.found && (
            <a
              className="tiktok-mini-preview"
              href={preview.profileUrl}
              target="_blank"
              rel="noreferrer"
              title={`Abrir perfil real de @${preview.username} en TikTok`}
            >
              {preview.avatarUrl && !avatarFailed ? (
                <img
                  src={preview.avatarUrl}
                  alt={preview.displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <span className="tiktok-mini-fallback">
                  {preview.displayName.slice(0, 1).toUpperCase()}
                </span>
              )}
              <span className="tiktok-mini-copy">
                <strong>
                  {preview.displayName}
                  {preview.verified && <em className="verified-badge">✓</em>}
                </strong>
                <small className={preview.isLive ? 'is-live-text' : ''}>
                  {preview.isLive ? '● En vivo ahora' : 'Cuenta encontrada'}
                </small>
              </span>
            </a>
          )}

          {lookingUp && !preview?.found && (
            <span className="tiktok-looking-hint">Buscando…</span>
          )}

          <input
            type="text"
            aria-label="Usuario real de TikTok"
            placeholder="usuario de TikTok"
            value={input}
            onChange={(e) => setInput(e.target.value.replace(/^@+/, ''))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleConnect()
            }}
            disabled={busy}
          />
          <button
            type="button"
            className="btn btn-live btn-compact"
            onClick={handleConnect}
            disabled={busy || !input.trim()}
          >
            <Icon name="zap" size={13} />
            {busy ? '…' : 'Conectar'}
          </button>
        </div>
      )}

      {isConnecting && (
        <span className="tiktok-connecting-hint">
          Vinculando sala @{status.username || input}…
        </span>
      )}

      {hasError && status.error && (
        <div className="tiktok-error-box" title={status.error}>
          <Icon name="warning" size={13} />
          <span>{status.error}</span>
          {/403|Room ID|SIGI_STATE/i.test(status.error) && (
            <input
              type="text"
              aria-label="Room ID opcional de TikTok"
              placeholder="Room ID opcional"
              value={roomIdInput}
              onChange={(e) => setRoomIdInput(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleConnect()
              }}
              style={{
                width: 145,
                padding: '3px 7px',
                borderRadius: 6,
                border: '1px solid rgba(220,38,38,0.45)',
                background: '#fff',
                color: '#0f172a',
                fontSize: 11,
                marginLeft: 6,
              }}
            />
          )}
        </div>
      )}

      {isConnected && (
        <div className="tiktok-connected-group">
          {displayAvatar && !avatarFailed && (
            <img
              className="tiktok-connected-avatar"
              src={displayAvatar}
              alt={status.roomDisplayName || status.username}
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
            />
          )}
          <div className="tiktok-stats-row">
            {typeof status.viewerCount === 'number' && (
              <span title="Espectadores en vivo">
                <Icon name="live" size={13} /> {status.viewerCount.toLocaleString('es-CO')}
              </span>
            )}
            <span title="Regalos recibidos">
              <Icon name="gift" size={13} /> {status.giftsReceived}
            </span>
            <span title="Nuevos miembros">
              <Icon name="users" size={13} /> {status.membersJoined}
            </span>
            <span title="Me gusta recibidos">
              <Icon name="sparkles" size={13} /> {status.likesReceived.toLocaleString('es-CO')}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-danger btn-compact"
            onClick={handleDisconnect}
            disabled={busy}
          >
            Desconectar
          </button>
        </div>
      )}
    </div>
  )
}

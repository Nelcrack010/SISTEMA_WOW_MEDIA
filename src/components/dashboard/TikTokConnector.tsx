'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from './ui'

export type ConnectorStatus = {
  status: 'disconnected' | 'connecting' | 'connected' | 'error'
  username: string
  roomId?: string
  error?: string
  connectedAt?: string
  giftsReceived: number
  membersJoined: number
  likesReceived: number
}

const POLL_INTERVAL_MS = 3000

export function TikTokConnector({ room }: { room: string }) {
  const [input, setInput] = useState(room.replace(/^@/, ''))
  const [status, setStatus] = useState<ConnectorStatus>({
    status: 'disconnected',
    username: '',
    giftsReceived: 0,
    membersJoined: 0,
    likesReceived: 0,
  })
  const [busy, setBusy] = useState(false)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/wowmedia/tiktok', { cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as { tiktok: ConnectorStatus }
      setStatus(data.tiktok)
    } catch { /* ignorar errores momentáneos */ }
  }, [])

  useEffect(() => {
    void fetchStatus()
    pollRef.current = setInterval(fetchStatus, POLL_INTERVAL_MS)
    return () => { if (pollRef.current) clearInterval(pollRef.current) }
  }, [fetchStatus])

  async function handleConnect() {
    const username = input.trim().replace(/^@/, '')
    if (!username) return
    setBusy(true)
    try {
      await fetch('/api/wowmedia/tiktok', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'connect', username }),
      })
      await fetchStatus()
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

  return (
    <div className="tiktok-connector-panel">
      <div className="tiktok-connector-header">
        <Icon name="live" size={16} />
        <strong>TikTok Live</strong>
        <span
          className={`tiktok-status-pill ${
            isConnected ? 'connected' : isConnecting ? 'connecting' : hasError ? 'error' : 'disconnected'
          }`}
        >
          {isConnected
            ? `Conectado · @${status.username}`
            : isConnecting
              ? 'Conectando…'
              : hasError
                ? 'Error'
                : 'Desconectado'}
        </span>
      </div>

      {!isConnected && !isConnecting && (
        <div className="tiktok-connector-form">
          <input
            type="text"
            placeholder="@usuario de TikTok"
            value={input}
            onChange={(e) => setInput(e.target.value.replace(/^@+/, ''))}
            onKeyDown={(e) => { if (e.key === 'Enter') void handleConnect() }}
            disabled={busy}
          />
          <button
            type="button"
            className="btn-primary"
            onClick={handleConnect}
            disabled={busy || !input.trim()}
          >
            {busy ? 'Conectando…' : 'Conectar'}
          </button>
        </div>
      )}

      {isConnecting && (
        <p className="tiktok-connecting-hint">
          Resolviendo sala de @{status.username || input}…
        </p>
      )}

      {hasError && status.error && (
        <div className="tiktok-error-box">
          <Icon name="warning" size={14} />
          <span>{status.error}</span>
        </div>
      )}

      {isConnected && (
        <>
          <div className="tiktok-stats-row">
            <span><Icon name="gift" size={13} /> {status.giftsReceived} regalos</span>
            <span><Icon name="users" size={13} /> {status.membersJoined} nuevos</span>
            <span><Icon name="live" size={13} /> {status.likesReceived.toLocaleString('es-CO')} likes</span>
            {status.roomId && <span className="tiktok-room-id">Room {status.roomId}</span>}
          </div>
          <button
            type="button"
            className="btn-danger-outline"
            onClick={handleDisconnect}
            disabled={busy}
          >
            Desconectar
          </button>
        </>
      )}
    </div>
  )
}

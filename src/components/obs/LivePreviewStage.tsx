'use client'

import { useState, type ReactNode } from 'react'
import { Icon } from '@/components/dashboard/ui'

/**
 * Simulador visual de pantalla TikTok LIVE / OBS en formato compacto 16:9 (barrita)
 * o 9:16 (vertical) para previsualizar el overlay sin ocupar toda la pantalla.
 */
export function LivePreviewStage({
  room,
  children,
  defaultAspect = '9:16',
}: {
  room: string
  children: ReactNode
  defaultAspect?: '16:9' | '9:16'
  defaultPhoneFrame?: boolean
}) {
  const [viewMode, setViewMode] = useState<'16:9' | '9:16' | 'solo'>(defaultAspect)

  return (
    <div className="tt-preview-shell">
      <div className="tt-preview-mode-bar">
        <span className="tt-preview-scale-hint">
          <Icon name={viewMode === '16:9' ? 'monitor' : 'smartphone'} size={13} />
          {viewMode === '16:9'
            ? 'Vista previa compacta 16:9 (estilo barrita)'
            : viewMode === '9:16'
              ? 'Proporción real sobre pantalla TikTok LIVE (9:16)'
              : 'Vista aislada del widget (100%)'}
        </span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`tt-preview-frame-toggle ${viewMode === '16:9' ? 'active' : ''}`}
            onClick={() => setViewMode('16:9')}
          >
            <Icon name="monitor" size={12} /> 16:9 Barra
          </button>
          <button
            type="button"
            className={`tt-preview-frame-toggle ${viewMode === '9:16' ? 'active' : ''}`}
            onClick={() => setViewMode('9:16')}
          >
            <Icon name="smartphone" size={12} /> 9:16
          </button>
          <button
            type="button"
            className={`tt-preview-frame-toggle ${viewMode === 'solo' ? 'active' : ''}`}
            onClick={() => setViewMode('solo')}
          >
            Solo
          </button>
        </div>
      </div>

      {viewMode === '16:9' ? (
        <div className="tt-live-landscape-frame" aria-label="Marco compacto 16:9 estilo barrita">
          <div className="tt-phone-topbar">
            <span className="tt-phone-host">
              <i />
              <strong>{room}</strong>
            </span>
            <span className="tt-phone-live-tag">LIVE · 16:9</span>
          </div>

          <div className="tt-landscape-overlay-slot">
            <div className="tt-landscape-overlay-scaler">{children}</div>
          </div>

          <div className="tt-landscape-guide" aria-hidden="true">
            <span>Área libre de cámara y participantes</span>
          </div>
        </div>
      ) : viewMode === '9:16' ? (
        <div className="tt-live-phone-frame" aria-label="Marco de proporción TikTok LIVE 9:16">
          <div className="tt-phone-topbar">
            <span className="tt-phone-host">
              <i />
              <strong>{room}</strong>
            </span>
            <span className="tt-phone-live-tag">LIVE · 9:16</span>
          </div>

          <div className="tt-phone-overlay-slot">
            <div className="tt-phone-overlay-scaler">{children}</div>
          </div>

          <div className="tt-phone-camera-guide" aria-hidden="true">
            <Icon name="users" size={20} />
            <span>Zona libre de cámara</span>
          </div>

          <div className="tt-phone-bottom-mock" aria-hidden="true">
            <span>Chat del live</span>
            <span>Regalos · Tap-Tap</span>
          </div>
        </div>
      ) : (
        <div className="tt-preview-isolated">{children}</div>
      )}
    </div>
  )
}

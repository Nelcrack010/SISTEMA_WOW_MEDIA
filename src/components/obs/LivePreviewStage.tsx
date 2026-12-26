'use client'

import { useState, type ReactNode } from 'react'
import { Icon } from '@/components/dashboard/ui'

/**
 * Simulador visual 9:16 de pantalla TikTok LIVE para previsualizar el tamaño real
 * que ocupará el overlay sobre la cámara del creador durante la transmisión.
 */
export function LivePreviewStage({
  room,
  children,
  defaultPhoneFrame = true,
}: {
  room: string
  children: ReactNode
  defaultPhoneFrame?: boolean
}) {
  const [phoneFrame, setPhoneFrame] = useState(defaultPhoneFrame)

  return (
    <div className="tt-preview-shell">
      <div className="tt-preview-mode-bar">
        <span className="tt-preview-scale-hint">
          <Icon name="smartphone" size={13} />
          {phoneFrame
            ? 'Proporción real sobre pantalla TikTok LIVE (9:16)'
            : 'Vista aislada del widget (100%)'}
        </span>
        <button
          type="button"
          className={`tt-preview-frame-toggle ${phoneFrame ? 'active' : ''}`}
          onClick={() => setPhoneFrame((v) => !v)}
        >
          <Icon name={phoneFrame ? 'monitor' : 'smartphone'} size={12} />
          {phoneFrame ? 'Ver widget solo' : 'Ver en marco 9:16'}
        </button>
      </div>

      {phoneFrame ? (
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

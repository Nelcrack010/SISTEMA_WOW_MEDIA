'use client'

import { useEffect, useState } from 'react'
import { LivePreviewStage } from '@/components/obs/LivePreviewStage'
import { EVENT_NAMES } from '@/lib/wowmedia-defaults'
import type { EventName, ObsWidgetConfig, WidgetStyle, WowmediaLiveState } from '@/types/wowmedia'
import { ObsWidgetRenderer } from './ObsWidgetRenderer'
import { Button, Icon, ObsUrl, type IconName } from './ui'

const WIDGET_EVENT_ICONS: Record<EventName, IconName> = {
  Activaciones: 'sparkles',
  VS: 'swords',
  'Multi PK': 'users',
  Equipos: 'shield',
  Metas: 'target',
  'Papa Quemada': 'flame',
}

/**
 * Vista de Widgets OBS con vista previa interactiva en tiempo real y ajustes persistentes por dinámica.
 */
export function WidgetsView({
  state,
  onUpdateObsWidget,
  onResetObsWidget,
}: {
  state: WowmediaLiveState
  onUpdateObsWidget: (event: EventName, patch: Partial<ObsWidgetConfig>) => void
  onResetObsWidget: (event: EventName) => void
}) {
  const [widget, setWidget] = useState<EventName>(state.activeEvent)
  const [draft, setDraft] = useState<ObsWidgetConfig>(state.obsWidgets[widget])
  const [savedToast, setSavedToast] = useState(false)
  const [lightBackdrop, setLightBackdrop] = useState(false)

  useEffect(() => {
    setDraft(state.obsWidgets[widget])
  }, [widget, state.obsWidgets])

  function applyChanges() {
    onUpdateObsWidget(widget, draft)
    setSavedToast(true)
    window.setTimeout(() => setSavedToast(false), 2000)
  }

  function resetWidget() {
    onResetObsWidget(widget)
  }

  // Vista previa refleja los cambios del formulario de manera instantánea
  const previewState: WowmediaLiveState = {
    ...state,
    obsWidgets: {
      ...state.obsWidgets,
      [widget]: draft,
    },
  }

  return (
    <>
      <div className="page-heading compact">
        <div>
          <p className="eyebrow">Herramientas de transmisión</p>
          <h1>Widgets OBS</h1>
          <p>Seis URLs independientes y vistas previas fieles a la operación.</p>
        </div>
        <div className="obs-state">
          <i />
          Sincronizado con OBS
        </div>
      </div>

      <div className="widgets-grid">
        <aside className="panel widget-menu">
          <div className="panel-head">
            <div>
              <h2>Dinámicas</h2>
              <p>Selecciona un widget</p>
            </div>
          </div>
          {EVENT_NAMES.map((name) => (
            <button
              type="button"
              key={name}
              className={widget === name ? 'widget-active' : ''}
              onClick={() => setWidget(name)}
            >
              <span>
                <Icon name={WIDGET_EVENT_ICONS[name]} />
              </span>
              {name}
              <Icon name="chevron" size={14} />
            </button>
          ))}
        </aside>

        <section className="panel preview-panel">
          <div className="preview-toolbar">
            <div>
              <strong>Vista previa · {widget}</strong>
              <span>1920 × 1080 · fondo transparente · {draft.style} · {draft.scale}%</span>
            </div>
            <div className="preview-toolbar-right">
              <button
                type="button"
                className="btn btn-default preview-bg-toggle"
                onClick={() => setLightBackdrop((v) => !v)}
              >
                {lightBackdrop ? 'Fondo oscuro' : 'Fondo claro'}
              </button>
              <span className="preview-live">
                <i />
                {state.activeEvent === widget ? 'ACTIVO EN SALA' : 'LISTO PARA OBS'}
              </span>
            </div>
          </div>
          <div className={`checker ${lightBackdrop ? 'is-light' : 'is-dark'}`}>
            <LivePreviewStage room={state.room}>
              <ObsWidgetRenderer event={widget} state={previewState} />
            </LivePreviewStage>
          </div>
          <ObsUrl event={widget} />
        </section>

        <aside className="panel widget-settings">
          <div className="panel-head">
            <div>
              <h2>Ajustes</h2>
              <p>{widget}</p>
            </div>
          </div>

          <label>
            Escala del widget
            <select
              value={draft.scale}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, scale: Number(e.target.value) as 85 | 100 | 115 }))
              }
            >
              <option value={85}>85%</option>
              <option value={100}>100%</option>
              <option value={115}>115%</option>
            </select>
          </label>

          <label>
            Estilo visual
            <select
              value={draft.style}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, style: e.target.value as WidgetStyle }))
              }
            >
              <option value="Coronas">Coronas</option>
              <option value="Minimalista">Minimalista</option>
              <option value="Cristal">Cristal</option>
            </select>
          </label>

          <div className="toggles compact-toggles">
            <label>
              <span>
                <strong>Mostrar nombres</strong>
              </span>
              <input
                type="checkbox"
                checked={draft.showNames}
                onChange={(e) => setDraft((prev) => ({ ...prev, showNames: e.target.checked }))}
              />
              <i />
            </label>
            <label>
              <span>
                <strong>Mostrar Wins / MVP</strong>
              </span>
              <input
                type="checkbox"
                checked={draft.showWinsMvp}
                onChange={(e) => setDraft((prev) => ({ ...prev, showWinsMvp: e.target.checked }))}
              />
              <i />
            </label>
            <label>
              <span>
                <strong>Niebla y Congelados</strong>
              </span>
              <input
                type="checkbox"
                checked={draft.enableFogFreeze}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, enableFogFreeze: e.target.checked }))
                }
              />
              <i />
            </label>
          </div>

          <div className="settings-actions">
            <Button onClick={resetWidget}>Restablecer</Button>
            <Button tone="primary" onClick={applyChanges}>
              {savedToast ? 'Aplicado ✓' : 'Aplicar cambios'}
            </Button>
          </div>
        </aside>
      </div>
    </>
  )
}

'use client'

import { useEffect, useMemo, useState } from 'react'
import type { GiftCatalogItem, Participant, TikTokRemoteGift } from '@/types/wowmedia'
import { Button, GiftBadgeIcon, Icon, TikTokLogo, normalizeGiftKey } from './ui'

type PriceFilter = 'todos' | '1' | '2-10' | '11-99' | '100-999' | '1000+'

export type BrowserGiftEntry = {
  key: string
  name: string
  diamonds: number
  iconUrl?: string
  tiktokGiftId?: number
  source: 'tiktok' | 'catalog'
}

/**
 * Modal completo con todos los iconos oficiales de TikTok (y catálogo local),
 * barra de búsqueda, filtro por valor en monedas y asignación directa a cualquier participante.
 */
export function TikTokGiftBrowserModal({
  participants,
  initialParticipantId,
  giftCatalog,
  remoteGifts,
  loadingRemote,
  onRefreshRemote,
  onAssign,
  onOpenManualCatalog,
  onClose,
}: {
  participants: Participant[]
  initialParticipantId?: number | null
  giftCatalog: GiftCatalogItem[]
  remoteGifts: TikTokRemoteGift[]
  loadingRemote: boolean
  onRefreshRemote: () => void
  onAssign: (
    participantId: number,
    gift: { name: string; iconUrl?: string; tiktokGiftId?: number; diamonds: number },
  ) => void
  onOpenManualCatalog?: () => void
  onClose: () => void
}) {
  const activeParticipants = useMemo(
    () => participants.filter((p) => p.active),
    [participants],
  )
  const [targetParticipantId, setTargetParticipantId] = useState<number>(
    initialParticipantId && activeParticipants.some((p) => p.id === initialParticipantId)
      ? initialParticipantId
      : (activeParticipants[0]?.id ?? 0),
  )
  const [search, setSearch] = useState('')
  const [priceFilter, setPriceFilter] = useState<PriceFilter>('todos')
  const [exactPrice, setExactPrice] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Unificar todos los iconos reales de TikTok + regalos locales que no estén duplicados
  const allEntries = useMemo<BrowserGiftEntry[]>(() => {
    const list: BrowserGiftEntry[] = []
    const seenIds = new Set<number>()
    const seenNames = new Set<string>()

    for (const rg of remoteGifts) {
      const nameKey = normalizeGiftKey(rg.name)
      seenIds.add(rg.id)
      if (nameKey) seenNames.add(nameKey)
      list.push({
        key: `tk-${rg.id}`,
        name: rg.name,
        diamonds: Math.max(0, rg.diamonds || 0),
        iconUrl: rg.iconUrl,
        tiktokGiftId: rg.id,
        source: 'tiktok',
      })
    }

    for (const cat of giftCatalog) {
      const nameKey = normalizeGiftKey(cat.name)
      if (cat.tiktokGiftId && seenIds.has(cat.tiktokGiftId)) continue
      if (nameKey && seenNames.has(nameKey)) continue
      // Solo incluir entradas locales si tienen icono o fueron agregadas manualmente
      const price = cat.diamonds && cat.diamonds > 0 ? cat.diamonds : cat.points
      list.push({
        key: `cat-${cat.id}`,
        name: cat.name,
        diamonds: Math.max(0, price || 0),
        iconUrl: cat.iconUrl,
        tiktokGiftId: cat.tiktokGiftId,
        source: 'catalog',
      })
    }

    return list.sort((a, b) => a.diamonds - b.diamonds || a.name.localeCompare(b.name))
  }, [remoteGifts, giftCatalog])

  const priceCounts = useMemo(() => {
    const counts: Record<PriceFilter, number> = {
      todos: allEntries.length,
      '1': 0,
      '2-10': 0,
      '11-99': 0,
      '100-999': 0,
      '1000+': 0,
    }
    for (const g of allEntries) {
      if (g.diamonds === 1) counts['1'] += 1
      else if (g.diamonds >= 2 && g.diamonds <= 10) counts['2-10'] += 1
      else if (g.diamonds >= 11 && g.diamonds <= 99) counts['11-99'] += 1
      else if (g.diamonds >= 100 && g.diamonds <= 999) counts['100-999'] += 1
      else if (g.diamonds >= 1000) counts['1000+'] += 1
    }
    return counts
  }, [allEntries])

  const filtered = useMemo(() => {
    const q = normalizeGiftKey(search)
    const exactNum = exactPrice.trim() ? Number(exactPrice.trim()) : null
    const hasExact = exactNum !== null && Number.isFinite(exactNum) && exactNum >= 0

    return allEntries.filter((g) => {
      if (hasExact && g.diamonds !== exactNum) return false

      if (!hasExact && priceFilter !== 'todos') {
        if (priceFilter === '1' && g.diamonds !== 1) return false
        if (priceFilter === '2-10' && (g.diamonds < 2 || g.diamonds > 10)) return false
        if (priceFilter === '11-99' && (g.diamonds < 11 || g.diamonds > 99)) return false
        if (priceFilter === '100-999' && (g.diamonds < 100 || g.diamonds > 999)) return false
        if (priceFilter === '1000+' && g.diamonds < 1000) return false
      }

      if (!q) return true
      return (
        normalizeGiftKey(g.name).includes(q) ||
        String(g.diamonds).includes(q) ||
        (g.tiktokGiftId ? String(g.tiktokGiftId).includes(q) : false)
      )
    })
  }, [allEntries, search, priceFilter, exactPrice])

  const targetPerson = activeParticipants.find((p) => p.id === targetParticipantId) ?? null

  const PRICE_OPTIONS: Array<{ id: PriceFilter; label: string }> = [
    { id: 'todos', label: 'Todos' },
    { id: '1', label: '1 moneda' },
    { id: '2-10', label: '2–10' },
    { id: '11-99', label: '11–99' },
    { id: '100-999', label: '100–999' },
    { id: '1000+', label: '1,000+' },
  ]

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="gift-browser-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Catálogo completo de iconos oficiales de TikTok"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="gift-picker-modal-head">
          <div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <TikTokLogo size={12} /> TODOS LOS ICONOS OFICIALES DE TIKTOK
            </span>
            <h3>
              {targetPerson
                ? `Asignar icono a ${targetPerson.name}`
                : 'Explorar todos los regalos de TikTok'}
            </h3>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Button icon="rotate" onClick={onRefreshRemote} disabled={loadingRemote}>
              {loadingRemote ? 'Actualizando…' : 'Actualizar'}
            </Button>
            {onOpenManualCatalog && (
              <Button
                icon="edit"
                onClick={() => {
                  onClose()
                  onOpenManualCatalog()
                }}
              >
                Catálogo manual
              </Button>
            )}
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar">
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        {/* Barra de asignación, búsqueda y valor exacto */}
        <div className="gift-browser-toolbar">
          <label className="gift-browser-target">
            <span>Asignar a:</span>
            <select
              className="participant-select"
              value={targetParticipantId}
              onChange={(e) => setTargetParticipantId(Number(e.target.value))}
              disabled={activeParticipants.length === 0}
            >
              {activeParticipants.length === 0 ? (
                <option value={0}>Sin participantes activos</option>
              ) : (
                activeParticipants.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.name} ({p.gift})
                  </option>
                ))
              )}
            </select>
          </label>

          <div className="search compact gift-browser-search">
            <Icon name="search" size={14} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar regalo (cat, rose, heart, lion, 3000...)"
              autoFocus
            />
            {search && (
              <button
                type="button"
                className="icon-clear-btn"
                onClick={() => setSearch('')}
                aria-label="Limpiar búsqueda"
              >
                ×
              </button>
            )}
          </div>

          <label className="gift-browser-exact">
            <span>Valor exacto:</span>
            <input
              type="number"
              min={0}
              placeholder="Ej. 5"
              value={exactPrice}
              onChange={(e) => setExactPrice(e.target.value)}
            />
          </label>
        </div>

        {/* Filtros de rango por monedas */}
        <div className="gift-browser-filters">
          <div className="quick-filters compact" style={{ padding: 0, flexWrap: 'wrap' }}>
            {PRICE_OPTIONS.map((opt) => (
              <button
                type="button"
                key={opt.id}
                className={!exactPrice.trim() && priceFilter === opt.id ? 'active' : ''}
                onClick={() => {
                  setExactPrice('')
                  setPriceFilter(opt.id)
                }}
              >
                {opt.label} ({priceCounts[opt.id]})
              </button>
            ))}
          </div>
          <small className="gift-browser-count">
            Mostrando <strong>{filtered.length}</strong> de {allEntries.length} iconos
          </small>
        </div>

        {/* Cuadrícula de iconos oficiales */}
        <div className="gift-browser-grid">
          {filtered.length === 0 ? (
            <div className="empty-state" style={{ gridColumn: '1 / -1', padding: 36 }}>
              <Icon name="gift" size={24} />
              <strong>
                {loadingRemote && remoteGifts.length === 0
                  ? 'Cargando iconos oficiales desde TikTok…'
                  : 'No se encontraron regalos con este filtro'}
              </strong>
              <span>
                Prueba otro nombre en inglés o español, o cambia el filtro de monedas.
              </span>
            </div>
          ) : (
            filtered.map((g) => {
              const isSelected =
                Boolean(targetPerson) &&
                normalizeGiftKey(targetPerson!.gift) === normalizeGiftKey(g.name)
              const inUseBy = targetPerson
                ? activeParticipants.find(
                    (other) =>
                      other.id !== targetPerson.id &&
                      normalizeGiftKey(other.gift) === normalizeGiftKey(g.name),
                  )
                : undefined

              return (
                <button
                  type="button"
                  key={g.key}
                  className={`gift-picker-tile gift-browser-tile ${isSelected ? 'selected' : ''} ${inUseBy ? 'is-in-use' : ''}`}
                  disabled={!targetPerson}
                  onClick={() => {
                    if (!targetPerson) return
                    onAssign(targetPerson.id, {
                      name: g.name,
                      iconUrl: g.iconUrl,
                      tiktokGiftId: g.tiktokGiftId,
                      diamonds: g.diamonds,
                    })
                    onClose()
                  }}
                  title={`${g.name} · ${g.diamonds.toLocaleString('es-CO')} ${g.diamonds === 1 ? 'moneda' : 'monedas'}${g.tiktokGiftId ? ` · ID ${g.tiktokGiftId}` : ''}${inUseBy ? ` · En uso por ${inUseBy.name}` : ''}`}
                >
                  <GiftBadgeIcon name={g.name} iconUrl={g.iconUrl} size={40} />
                  <span className="gift-browser-tile-name">{g.name}</span>
                  <small className="gift-picker-price">
                    {g.diamonds.toLocaleString('es-CO')}{' '}
                    {g.diamonds === 1 ? 'moneda' : 'monedas'}
                  </small>
                  {inUseBy && (
                    <em className="gift-browser-inuse">En uso: {inUseBy.name}</em>
                  )}
                </button>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}

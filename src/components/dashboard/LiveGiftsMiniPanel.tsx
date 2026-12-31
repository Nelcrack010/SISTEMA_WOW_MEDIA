'use client'

import { useMemo, useState } from 'react'
import { filterRoomGiftEvents } from '@/lib/wowmedia-defaults'
import type { Participant, TikTokRemoteGift, WowmediaLiveState } from '@/types/wowmedia'
import { GiftBadgeIcon, Icon, TikTokLogo, resolveGiftIconUrl } from './ui'

type MiniFilter = 'todos' | 'sin_asignar' | 'asignados'

/**
 * Celda compacta de apoyos/regalos para VS y Multi PK:
 * lista individualmente quién apoya y qué envió, con pestaña dedicada de "Sin asignar"
 * y selector rápido para acreditar a cualquier competidora sin salir de la dinámica.
 */
export function LiveGiftsMiniPanel({
  state,
  modeLabel,
  isActive,
  priorityParticipantIds = [],
  remoteGifts = [],
  onAssignGift,
  onAutoAssignRoomGifts,
  onLinkAllFromDonor,
  onRemoveDonorRule,
}: {
  state: WowmediaLiveState
  modeLabel: string
  isActive: boolean
  priorityParticipantIds?: number[]
  remoteGifts?: TikTokRemoteGift[]
  onAssignGift: (eventId: number, participantId: number) => void
  onAutoAssignRoomGifts: () => void
  onLinkAllFromDonor: (donorHandle: string, participantId: number) => void
  onRemoveDonorRule: (donorKey: string) => void
}) {
  const [filter, setFilter] = useState<MiniFilter>('todos')
  const [query, setQuery] = useState('')

  const activeParticipants = useMemo<Participant[]>(
    () => state.participants.filter((p) => p.active),
    [state.participants],
  )

  // Ordenar el desplegable poniendo primero a quienes compiten en la dinámica actual
  const orderedParticipants = useMemo(() => {
    const prioritySet = new Set(priorityParticipantIds)
    const prioritized = activeParticipants.filter((p) => prioritySet.has(p.id))
    const others = activeParticipants.filter((p) => !prioritySet.has(p.id))
    return [...prioritized, ...others]
  }, [activeParticipants, priorityParticipantIds])

  const roomEvents = useMemo(
    () => filterRoomGiftEvents(state.giftEvents, state.room),
    [state.giftEvents, state.room],
  )

  const unassignedCount = useMemo(
    () => roomEvents.filter((e) => e.participantId === 0).length,
    [roomEvents],
  )
  const assignedCount = roomEvents.length - unassignedCount

  const pendingByDonor = useMemo(() => {
    const counts = new Map<string, number>()
    for (const ev of roomEvents) {
      if (ev.participantId !== 0) continue
      const k = ev.donor.trim().toLowerCase()
      const keyAt = k.startsWith('@') ? k : `@${k}`
      counts.set(keyAt, (counts.get(keyAt) ?? 0) + 1)
    }
    return counts
  }, [roomEvents])

  const visibleEvents = useMemo(() => {
    const q = query.trim().toLowerCase()
    return roomEvents.filter((e) => {
      if (filter === 'sin_asignar' && e.participantId !== 0) return false
      if (filter === 'asignados' && e.participantId === 0) return false
      if (!q) return true
      return (
        (e.donorName ?? '').toLowerCase().includes(q) ||
        e.donor.toLowerCase().includes(q) ||
        e.gift.toLowerCase().includes(q) ||
        (e.receiverName ?? '').toLowerCase().includes(q)
      )
    })
  }, [roomEvents, filter, query])

  return (
    <section className="live-gifts-mini-panel" aria-label={`Apoyos y sin asignar en ${modeLabel}`}>
      <div className="live-gifts-mini-head">
        <div>
          <strong>
            Apoyos en vivo · {modeLabel}
            {unassignedCount > 0 && (
              <span className="unassigned-badge" style={{ marginLeft: 8 }}>
                {unassignedCount} sin asignar
              </span>
            )}
          </strong>
          <small>
            Cada regalo entra individualmente y también se registra en Activaciones
          </small>
        </div>
        <div className="live-gifts-mini-tools">
          <div className="search compact">
            <Icon name="search" size={14} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar cuenta o regalo"
            />
          </div>
          {unassignedCount > 0 && (
            <button
              type="button"
              className="mini-auto-assign-btn"
              disabled={!isActive}
              onClick={onAutoAssignRoomGifts}
            >
              Auto-asignar
            </button>
          )}
        </div>
      </div>

      <div className="quick-filters compact live-gifts-mini-tabs">
        <button
          type="button"
          className={filter === 'todos' ? 'active' : ''}
          onClick={() => setFilter('todos')}
        >
          Todos ({roomEvents.length})
        </button>
        <button
          type="button"
          className={filter === 'sin_asignar' ? 'active' : ''}
          onClick={() => setFilter('sin_asignar')}
        >
          Sin asignar ({unassignedCount})
        </button>
        <button
          type="button"
          className={filter === 'asignados' ? 'active' : ''}
          onClick={() => setFilter('asignados')}
        >
          Asignados ({assignedCount})
        </button>
      </div>

      <div className="live-gifts-mini-scroll">
        {visibleEvents.length === 0 ? (
          <div className="empty-state" style={{ padding: 18 }}>
            <Icon name="gift" size={18} />
            <strong>
              {filter === 'sin_asignar'
                ? 'No hay regalos sin asignar'
                : 'Sin regalos registrados con este filtro'}
            </strong>
            <span>Los regalos que lleguen del live aparecerán aquí al instante.</span>
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Quien apoya</th>
                <th>Regalo</th>
                <th>Puntos</th>
                <th>Hora</th>
                <th>Asignar a</th>
              </tr>
            </thead>
            <tbody>
              {visibleEvents.map((e) => {
                const donorLabel = e.donorName?.trim() || e.donor
                const handleRaw = e.donor.startsWith('@') ? e.donor : `@${e.donor}`
                const donorRuleKey = handleRaw.trim().toLowerCase()
                const isPinnedToThis =
                  e.participantId > 0 &&
                  state.donorAutoAssignRules?.[donorRuleKey] === e.participantId
                const pendingForDonor = pendingByDonor.get(donorRuleKey) ?? 0
                const assignedPerson =
                  e.participantId > 0
                    ? activeParticipants.find((p) => p.id === e.participantId)
                    : undefined

                return (
                  <tr key={e.id} className={e.participantId === 0 ? 'row-unassigned' : ''}>
                    <td>
                      <a
                        className="tiktok-account-link donor-link"
                        href={`https://www.tiktok.com/${encodeURIComponent(handleRaw).replace('%40', '@')}`}
                        target="_blank"
                        rel="noreferrer"
                        title={`Ver perfil de ${donorLabel} (${handleRaw}) en TikTok`}
                      >
                        <TikTokLogo size={11} />
                        <strong>{donorLabel}</strong>
                      </a>
                      {e.receiverName && (
                        <small className="mini-receiver-note">Para: {e.receiverName}</small>
                      )}
                    </td>
                    <td>
                      <div className="mini-gift-cell" title={e.gift}>
                        <GiftBadgeIcon
                          name={e.gift}
                          iconUrl={resolveGiftIconUrl(
                            e.gift,
                            state.giftCatalog,
                            e.giftIconUrl,
                            e.tiktokGiftId,
                            remoteGifts,
                          )}
                          size={22}
                        />
                        <span>{e.gift}</span>
                        {e.isTriggerIcon && (
                          <span className="gift-routing-badge is-trigger" title="Icono activador: habilitó regalos más grandes para este donador">
                            ⚡ Activador
                          </span>
                        )}
                        {!e.isTriggerIcon && e.activationSource === 'icon_activation' && (
                          <span className="gift-routing-badge is-linked" title="Asignado automáticamente por el icono activador enviado antes">
                            Por icono
                          </span>
                        )}
                        {e.activationSource === 'metas_all_gifts' && (
                          <span className="gift-routing-badge is-metas" title="Acumulado automáticamente en Metas (todos los regalos)">
                            En Meta
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="points">+{e.points.toLocaleString('es-CO')}</td>
                    <td className="time">{e.time}</td>
                    <td>
                      <div className="mini-assign-cell">
                        <select
                          className={`participant-select ${e.participantId === 0 ? 'is-unassigned' : ''}`}
                          value={e.participantId}
                          onChange={(ev) => onAssignGift(e.id, Number(ev.target.value))}
                          disabled={!isActive}
                        >
                          <option value={0}>Sin asignar</option>
                          {orderedParticipants.map((p) => (
                            <option value={p.id} key={p.id}>
                              {priorityParticipantIds.includes(p.id) ? `★ ${p.name}` : p.name}
                            </option>
                          ))}
                        </select>
                        {e.participantId > 0 && assignedPerson && (
                          <button
                            type="button"
                            disabled={!isActive}
                            className={`mini-donor-pin-btn ${isPinnedToThis ? 'is-pinned' : ''}`}
                            onClick={() => {
                              if (isPinnedToThis && pendingForDonor === 0) {
                                onRemoveDonorRule(donorRuleKey)
                              } else {
                                onLinkAllFromDonor(handleRaw, e.participantId)
                              }
                            }}
                          >
                            {isPinnedToThis && pendingForDonor === 0
                              ? '✓ Fijo'
                              : pendingForDonor > 0
                                ? `Todos (+${pendingForDonor})`
                                : 'Todos'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}

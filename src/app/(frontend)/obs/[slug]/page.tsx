import { notFound } from 'next/navigation'
import { ExtrasLiveOverlay } from '@/components/obs/ExtrasLiveOverlay'
import { ObsLiveWidget } from '@/components/obs/ObsLiveWidget'
import { SLUG_TO_EVENT, SLUG_TO_EXTRA } from '@/lib/wowmedia-defaults'
import { getLiveState } from '@/lib/wowmedia-store'

export const dynamic = 'force-dynamic'

export default async function ObsWidgetPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams?: Promise<{ r?: string | string[] }>
}) {
  const { slug } = await params
  const resolvedSearch = searchParams ? await searchParams : {}
  const rouletteId =
    typeof resolvedSearch.r === 'string' && resolvedSearch.r.trim()
      ? resolvedSearch.r.trim()
      : undefined

  if (Object.hasOwn(SLUG_TO_EVENT, slug)) {
    const initialState = await getLiveState()
    return <ObsLiveWidget event={SLUG_TO_EVENT[slug]} initialState={initialState} />
  }

  if (Object.hasOwn(SLUG_TO_EXTRA, slug)) {
    const initialState = await getLiveState()
    return (
      <ExtrasLiveOverlay
        kind={SLUG_TO_EXTRA[slug]}
        initialState={initialState}
        rouletteId={rouletteId}
      />
    )
  }

  notFound()
}

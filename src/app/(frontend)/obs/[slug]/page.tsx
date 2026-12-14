import { notFound } from 'next/navigation'
import { ObsLiveWidget } from '@/components/obs/ObsLiveWidget'
import { SLUG_TO_EVENT } from '@/lib/wowmedia-defaults'
import { getLiveState } from '@/lib/wowmedia-store'

export const dynamic = 'force-dynamic'

export default async function ObsWidgetPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const event = SLUG_TO_EVENT[slug]
  if (!event) notFound()

  const initialState = await getLiveState()
  return <ObsLiveWidget event={event} initialState={initialState} />
}

import { notFound } from 'next/navigation'
import { PublicRankingView } from '@/components/ranking/PublicRankingView'
import { getLiveState } from '@/lib/wowmedia-store'

export const dynamic = 'force-dynamic'

export default async function PublicRankingPage({
  params,
}: {
  params: Promise<{ code: string }>
}) {
  const { code } = await params
  const state = await getLiveState()

  if (code.toUpperCase() !== state.rankingCode.toUpperCase()) {
    notFound()
  }

  return <PublicRankingView code={state.rankingCode} initialState={state} />
}

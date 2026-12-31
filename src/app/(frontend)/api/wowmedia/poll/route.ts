import { NextResponse } from 'next/server'
import { getCurrentAppUser } from '@/lib/app-auth'
import {
  adjustManualPollVote,
  getLivePollState,
  resetLivePoll,
  startLivePoll,
  stopLivePoll,
} from '@/lib/tiktok-connector'

export const dynamic = 'force-dynamic'

/**
 * GET — devuelve el estado actual de la encuesta en vivo (público, solo lectura para OBS y panel).
 */
export async function GET() {
  return NextResponse.json({ poll: getLivePollState() })
}

/**
 * POST — controla la encuesta en vivo (requiere sesión autenticada).
 */
export async function POST(request: Request) {
  const user = await getCurrentAppUser()
  if (!user) {
    return NextResponse.json({ error: 'Sesión no autorizada.' }, { status: 401 })
  }

  let body: {
    action?: string
    question?: string
    options?: Array<{ label: string; keyword?: string; color?: string }>
    durationSeconds?: number
    allowVoteChange?: boolean
    optionId?: string
    delta?: number
  }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return NextResponse.json({ error: 'Body JSON inválido.' }, { status: 400 })
  }

  if (body.action === 'start') {
    const poll = startLivePoll({
      question: body.question ?? '',
      options: Array.isArray(body.options) ? body.options : [],
      durationSeconds: Number(body.durationSeconds ?? 60) || 60,
      allowVoteChange: body.allowVoteChange !== false,
    })
    return NextResponse.json({ ok: true, poll })
  }

  if (body.action === 'stop') {
    return NextResponse.json({ ok: true, poll: stopLivePoll() })
  }

  if (body.action === 'reset') {
    return NextResponse.json({ ok: true, poll: resetLivePoll() })
  }

  if (body.action === 'manualVote' && body.optionId) {
    return NextResponse.json({
      ok: true,
      poll: adjustManualPollVote(body.optionId, Number(body.delta ?? 1) || 1),
    })
  }

  return NextResponse.json(
    { error: 'Acción no reconocida. Usa "start", "stop", "reset" o "manualVote".' },
    { status: 400 },
  )
}

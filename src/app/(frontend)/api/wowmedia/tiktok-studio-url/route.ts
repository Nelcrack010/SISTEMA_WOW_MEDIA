import { NextResponse } from 'next/server'
import { getCurrentAppUser } from '@/lib/app-auth'
import {
  controlTikTokStudioTunnel,
  getTikTokStudioTunnelStatus,
} from '@/lib/tiktok-studio-tunnel'

export const dynamic = 'force-dynamic'

/**
 * GET — devuelve el estado y URL HTTPS pública del túnel para TikTok LIVE Studio.
 */
export async function GET() {
  const user = await getCurrentAppUser()
  if (!user) {
    return NextResponse.json({ error: 'Sesión no autorizada.' }, { status: 401 })
  }

  const tunnel = await getTikTokStudioTunnelStatus()
  return NextResponse.json({ tunnel })
}

/**
 * POST — inicia, reinicia o detiene el túnel HTTPS para TikTok LIVE Studio.
 */
export async function POST(request: Request) {
  const user = await getCurrentAppUser()
  if (!user) {
    return NextResponse.json({ error: 'Sesión no autorizada.' }, { status: 401 })
  }

  let body: { action?: string } = {}
  try {
    body = (await request.json()) as { action?: string }
  } catch {
    body = {}
  }

  const action = body.action === 'stop' ? 'stop' : 'start'
  const port = process.env.PORT || new URL(request.url).port || '3000'
  const tunnel = await controlTikTokStudioTunnel(action, port)
  return NextResponse.json({ tunnel })
}

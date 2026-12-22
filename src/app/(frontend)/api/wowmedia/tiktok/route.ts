import { NextResponse } from 'next/server'
import { getCurrentAppUser } from '@/lib/app-auth'
import { getTikTokConnectorStatus, sendTikTokConnectorCommand } from '@/lib/tiktok-connector'

export const dynamic = 'force-dynamic'

/**
 * GET — devuelve el estado actual de la conexión TikTok (público, solo lectura).
 */
export async function GET() {
  const status = getTikTokConnectorStatus()
  return NextResponse.json({ tiktok: status })
}

/**
 * POST — conecta o desconecta del live de TikTok (requiere sesión autenticada).
 * Body: { action: 'connect', username: string } | { action: 'disconnect' }
 */
export async function POST(request: Request) {
  const user = await getCurrentAppUser()
  if (!user) {
    return NextResponse.json({ error: 'Sesión no autorizada.' }, { status: 401 })
  }

  let body: { action?: string; username?: string }
  try {
    body = (await request.json()) as { action?: string; username?: string }
  } catch {
    return NextResponse.json({ error: 'Body JSON inválido.' }, { status: 400 })
  }

  if (body.action === 'connect') {
    const username = body.username?.trim().replace(/^@/, '')
    if (!username) {
      return NextResponse.json({ error: 'El campo username es requerido.' }, { status: 400 })
    }
    sendTikTokConnectorCommand({ type: 'connect', username })
    return NextResponse.json({ ok: true, action: 'connect', username })
  }

  if (body.action === 'disconnect') {
    sendTikTokConnectorCommand({ type: 'disconnect' })
    return NextResponse.json({ ok: true, action: 'disconnect' })
  }

  return NextResponse.json({ error: 'Acción no reconocida. Usa "connect" o "disconnect".' }, { status: 400 })
}

import { NextResponse } from 'next/server'
import { applyTikTokEvent, resolveElectronInternalToken } from '@/lib/tiktok-connector'
import type { TikTokWorkerEvent } from '@/lib/tiktok-connector'

export const dynamic = 'force-dynamic'

/**
 * Endpoint interno usado exclusivamente por el proceso principal de Electron para
 * reenviar eventos del worker TikTok al servidor Next.js.
 * Solo acepta peticiones desde localhost con el token secreto de Electron.
 */
export async function POST(request: Request) {
  // Verificar que viene de Electron (token interno compartido por variable de entorno o archivo local)
  const internalToken = resolveElectronInternalToken()
  const authHeader = request.headers.get('x-internal-token')
  if (!internalToken || authHeader !== internalToken) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
  }

  let event: TikTokWorkerEvent
  try {
    event = (await request.json()) as TikTokWorkerEvent
  } catch {
    return NextResponse.json({ error: 'Body JSON inválido.' }, { status: 400 })
  }

  await applyTikTokEvent(event)
  return NextResponse.json({ ok: true })
}

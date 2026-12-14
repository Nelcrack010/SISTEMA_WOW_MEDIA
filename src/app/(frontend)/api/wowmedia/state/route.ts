import { NextResponse } from 'next/server'
import { getCurrentAppUser } from '@/lib/app-auth'
import { getLiveState, saveLiveState } from '@/lib/wowmedia-store'
import type { WowmediaLiveState } from '@/types/wowmedia'

export const dynamic = 'force-dynamic'

/**
 * Expone el estado operativo en vivo para sincronizar el panel, widgets OBS y ranking público.
 */
export async function GET() {
  try {
    const state = await getLiveState()
    return NextResponse.json({ state })
  } catch (error) {
    console.error('Error leyendo estado en vivo de WOWMEDIA:', error)
    return NextResponse.json({ error: 'No se pudo cargar el estado en vivo.' }, { status: 500 })
  }
}

/**
 * Actualiza el estado operativo en SQLite (solo para usuarios autenticados en el panel).
 */
export async function PUT(request: Request) {
  try {
    const user = await getCurrentAppUser()
    if (!user) {
      return NextResponse.json({ error: 'Sesión no autorizada.' }, { status: 401 })
    }

    const body = (await request.json()) as { state?: WowmediaLiveState }
    if (!body?.state || typeof body.state !== 'object') {
      return NextResponse.json({ error: 'El estado enviado no es válido.' }, { status: 400 })
    }

    const saved = await saveLiveState(body.state)
    return NextResponse.json({ state: saved })
  } catch (error) {
    console.error('Error guardando estado en vivo de WOWMEDIA:', error)
    return NextResponse.json({ error: 'No se pudo guardar el estado en vivo.' }, { status: 500 })
  }
}

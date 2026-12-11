import type { Payload } from 'payload'

const SEED_USERS = [
  {
    name: 'Administrador Wowmedia',
    username: 'admin',
    email: 'admin@wowmedia.live',
    password: 'Wowmedia2026!',
    role: 'administrador' as const,
  },
  {
    name: 'Operador Wowmedia',
    username: 'operador',
    email: 'operador@wowmedia.live',
    password: 'Operador2026!',
    role: 'operador' as const,
  },
]

let seedPromise: Promise<void> | null = null

/**
 * Crea las cuentas iniciales de operación y administración si aún no existen.
 */
export async function ensureSeedData(payload: Payload): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed(payload).catch((error) => {
      // Permitir reintentar si falló por inicialización temprana (por ejemplo durante build)
      seedPromise = null
      throw error
    })
  }
  return seedPromise
}

async function runSeed(payload: Payload): Promise<void> {
  for (const account of SEED_USERS) {
    const existing = await payload.find({
      collection: 'users',
      where: { username: { equals: account.username } },
      limit: 1,
      overrideAccess: true,
    })

    if (existing.totalDocs === 0) {
      await payload.create({
        collection: 'users',
        data: account,
        overrideAccess: true,
      })
    }
  }

  const existingAdmins = await payload.find({
    collection: 'admins',
    limit: 1,
    overrideAccess: true,
  })

  if (existingAdmins.totalDocs === 0) {
    await payload.create({
      collection: 'admins',
      data: {
        email: 'admin@wowmedia.live',
        password: 'Wowmedia2026!',
      },
      overrideAccess: true,
    })
  }
}

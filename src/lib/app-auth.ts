import 'server-only'

import config from '@payload-config'
import { cookies, headers } from 'next/headers'
import { getPayload } from 'payload'
import { ensureSeedData } from '@/lib/seed'
import type { User } from '@/payload-types'

const APP_SESSION_COOKIE = 'app-session'

async function shouldUseSecureCookie(): Promise<boolean> {
  const headerList = await headers()
  const forwardedProto = headerList.get('x-forwarded-proto')
  if (forwardedProto) {
    return forwardedProto.split(',')[0].trim() === 'https'
  }
  const siteUrl = process.env.WOWMEDIA_SITE_URL || process.env.NEXT_PUBLIC_SITE_URL
  return siteUrl?.startsWith('https://') ?? false
}

export async function loginAppUser(username: string, password: string) {
  const payload = await getPayload({ config })
  await ensureSeedData(payload)

  const result = await payload.login({
    collection: 'users',
    data: { username, password },
    overrideAccess: false,
  })

  if (!result.token || !result.user || result.user.collection !== 'users') {
    throw new Error('No fue posible iniciar sesión.')
  }

  const tokenPayload = JSON.parse(Buffer.from(result.token.split('.')[1], 'base64url').toString()) as {
    sid?: string
  }
  if (!tokenPayload.sid) throw new Error('La sesión no pudo ser creada.')

  const cookieStore = await cookies()
  const secure = await shouldUseSecureCookie()

  cookieStore.set(APP_SESSION_COOKIE, `${result.user.id}.${tokenPayload.sid}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    ...(result.exp ? { expires: new Date(result.exp * 1000) } : { maxAge: 60 * 60 * 8 }),
  })

  return result.user
}

export async function logoutAppUser() {
  const cookieStore = await cookies()
  cookieStore.delete(APP_SESSION_COOKIE)
}

export async function getCurrentAppUser(): Promise<User | null> {
  const sessionReference = (await cookies()).get(APP_SESSION_COOKIE)?.value
  if (!sessionReference) return null
  const separator = sessionReference.indexOf('.')
  if (separator < 1) return null
  const rawUserId = sessionReference.slice(0, separator)
  const sessionId = sessionReference.slice(separator + 1)
  if (!rawUserId || !sessionId) return null

  // SQLite usa IDs numéricos por defecto, mientras que otros adaptadores pueden usar string
  const userId = /^\d+$/.test(rawUserId) ? Number(rawUserId) : rawUserId
  const payload = await getPayload({ config })

  try {
    const user = await payload.findByID({
      collection: 'users',
      id: userId,
      overrideAccess: true,
      showHiddenFields: true,
    })
    const activeSession = (user.sessions ?? []).find(
      (session) => session.id === sessionId && new Date(session.expiresAt).getTime() > Date.now(),
    )
    return activeSession ? user : null
  } catch {
    return null
  }
}

export async function listAppUsers(currentUser: User) {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'users',
    overrideAccess: false,
    user: currentUser,
    limit: 50,
    sort: 'name',
    select: { name: true, username: true, email: true, role: true },
  })
  return result.docs
}

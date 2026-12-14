'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCurrentAppUser, loginAppUser, logoutAppUser } from '@/lib/app-auth'
import { getPayloadClient } from '@/lib/payload'
import type { Role } from '@/types/wowmedia'

export type AuthErrorCode = 'campos' | 'credenciales' | 'servidor'
export type AuthActionResult = { success: boolean; error?: string; code?: AuthErrorCode }
export type UserMutationResult = { success: boolean; error?: string }

function isAuthCredentialsError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const err = error as { name?: string; status?: number; type?: string }
  return (
    err.name === 'AuthenticationError' ||
    err.name === 'LockedAuth' ||
    err.type === 'AuthenticationError' ||
    err.status === 401 ||
    err.status === 403
  )
}

export async function loginAction(formData: FormData): Promise<AuthActionResult> {
  const username = formData.get('username')
  const password = formData.get('password')

  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    return { success: false, error: 'Ingresa el usuario y la contraseña.', code: 'campos' }
  }

  if (username.length > 80 || password.length > 128 || !/^[a-zA-Z0-9._-]+$/.test(username)) {
    return { success: false, error: 'Los datos ingresados no son válidos.', code: 'credenciales' }
  }

  try {
    await loginAppUser(username.trim().toLowerCase(), password)
    return { success: true }
  } catch (error) {
    if (isAuthCredentialsError(error)) {
      return { success: false, error: 'Usuario o contraseña incorrectos.', code: 'credenciales' }
    }
    console.error('Error inesperado al iniciar sesión:', error)
    return {
      success: false,
      error: 'No se pudo iniciar sesión por un problema interno del servidor.',
      code: 'servidor',
    }
  }
}

export async function loginFormAction(formData: FormData) {
  const result = await loginAction(formData)
  if (!result.success) redirect(`/?error=${result.code ?? 'credenciales'}`)
  redirect('/')
}

export async function logoutAction(): Promise<AuthActionResult> {
  await logoutAppUser()
  return { success: true }
}

/**
 * Crea un nuevo usuario operativo (solo administradores).
 */
export async function createAppUserAction(input: {
  name: string
  username: string
  password: string
  email?: string
  role: Role
}): Promise<UserMutationResult> {
  const currentUser = await getCurrentAppUser()
  if (!currentUser || currentUser.role !== 'administrador') {
    return { success: false, error: 'No tienes permisos para crear usuarios.' }
  }

  const name = input.name.trim()
  const username = input.username.trim().toLowerCase().replace(/^@+/, '')
  const password = input.password
  const email = input.email?.trim() || undefined

  if (!name || !username || !password) {
    return { success: false, error: 'Completa nombre, usuario y contraseña.' }
  }
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
    return { success: false, error: 'El usuario debe tener entre 3 y 40 caracteres alfanuméricos.' }
  }
  if (password.length < 6) {
    return { success: false, error: 'La contraseña debe tener al menos 6 caracteres.' }
  }

  try {
    const payload = await getPayloadClient()
    const existing = await payload.find({
      collection: 'users',
      where: { username: { equals: username } },
      limit: 1,
      overrideAccess: true,
    })
    if (existing.totalDocs > 0) {
      return { success: false, error: `El usuario @${username} ya existe.` }
    }

    await payload.create({
      collection: 'users',
      data: {
        name,
        username,
        password,
        email,
        role: input.role === 'administrador' ? 'administrador' : 'operador',
      },
      overrideAccess: false,
      user: currentUser,
    })

    revalidatePath('/')
    return { success: true }
  } catch (error) {
    console.error('Error creando usuario:', error)
    return { success: false, error: 'No se pudo crear el usuario en la base de datos.' }
  }
}

/**
 * Actualiza el rol de un usuario operativo existente (solo administradores).
 */
export async function updateAppUserRoleAction(
  userId: string,
  role: Role,
): Promise<UserMutationResult> {
  const currentUser = await getCurrentAppUser()
  if (!currentUser || currentUser.role !== 'administrador') {
    return { success: false, error: 'No tienes permisos para actualizar roles.' }
  }

  if (String(currentUser.id) === userId && role !== 'administrador') {
    return { success: false, error: 'No puedes quitarte el rol de administrador a ti mismo.' }
  }

  try {
    const payload = await getPayloadClient()
    const parsedId = /^\d+$/.test(userId) ? Number(userId) : userId
    await payload.update({
      collection: 'users',
      id: parsedId,
      data: { role },
      overrideAccess: false,
      user: currentUser,
    })
    revalidatePath('/')
    return { success: true }
  } catch (error) {
    console.error('Error actualizando rol de usuario:', error)
    return { success: false, error: 'No se pudo actualizar el rol del usuario.' }
  }
}

/**
 * Elimina un usuario operativo (solo administradores, evitando eliminar la propia cuenta).
 */
export async function deleteAppUserAction(userId: string): Promise<UserMutationResult> {
  const currentUser = await getCurrentAppUser()
  if (!currentUser || currentUser.role !== 'administrador') {
    return { success: false, error: 'No tienes permisos para eliminar usuarios.' }
  }
  if (String(currentUser.id) === userId) {
    return { success: false, error: 'No puedes eliminar la cuenta con la sesión actual.' }
  }

  try {
    const payload = await getPayloadClient()
    const parsedId = /^\d+$/.test(userId) ? Number(userId) : userId
    await payload.delete({
      collection: 'users',
      id: parsedId,
      overrideAccess: false,
      user: currentUser,
    })
    revalidatePath('/')
    return { success: true }
  } catch (error) {
    console.error('Error eliminando usuario:', error)
    return { success: false, error: 'No se pudo eliminar el usuario.' }
  }
}

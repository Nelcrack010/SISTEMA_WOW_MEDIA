'use server'

import { loginAppUser, logoutAppUser } from '@/lib/app-auth'
import { redirect } from 'next/navigation'

export type AuthErrorCode = 'campos' | 'credenciales' | 'servidor'
export type AuthActionResult = { success: boolean; error?: string; code?: AuthErrorCode }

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

'use client'

import type { ImageLoaderProps } from 'next/image'

// Cargador simple compatible con rutas locales y URLs externas sin depender de Figma Make
export default function imageLoader({ src }: ImageLoaderProps): string {
  return src
}

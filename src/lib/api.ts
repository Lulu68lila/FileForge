import type { FileForgeApi } from '@shared/types'

declare global {
  interface Window {
    fileforge: FileForgeApi
  }
}

/** Typed access to the preload bridge. */
export const api: FileForgeApi = window.fileforge

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

import type { ReactNode } from 'react'
import { create } from 'zustand'

export interface ConfirmOptions {
  title: string
  description?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'default' | 'danger'
}

interface ConfirmState {
  request: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null
  open(options: ConfirmOptions): Promise<boolean>
  settle(ok: boolean): void
}

export const useConfirmStore = create<ConfirmState>((set, get) => ({
  request: null,
  open(options) {
    get().request?.resolve(false)
    return new Promise<boolean>((resolve) => set({ request: { ...options, resolve } }))
  },
  settle(ok) {
    get().request?.resolve(ok)
    set({ request: null })
  }
}))

/** Promise-based confirmation dialog: `if (await confirm({...})) …` */
export function confirm(options: ConfirmOptions): Promise<boolean> {
  return useConfirmStore.getState().open(options)
}

import { create } from 'zustand'
import type { UpdateStatus } from '@shared/types'
import { api, errorMessage } from '@/lib/api'
import { toast } from './toasts'

interface UpdatesState {
  status: UpdateStatus | null
  dismissed: string | null
  init(): Promise<void>
  check(): Promise<void>
  install(): Promise<void>
  dismiss(): void
}

export const useUpdates = create<UpdatesState>((set, get) => ({
  status: null,
  dismissed: null,
  async init() {
    set({ status: await api.updates.status() })
    api.updates.onChange((status) => set({ status }))
  },
  async check() {
    set({ status: await api.updates.check() })
  },
  async install() {
    try {
      await api.updates.install()
    } catch (error) {
      toast.error('Update could not be downloaded', errorMessage(error))
    }
  },
  dismiss() {
    set({ dismissed: get().status?.version ?? null })
  }
}))

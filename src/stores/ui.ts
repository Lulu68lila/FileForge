import { create } from 'zustand'
import type { HistoryEntry } from '@shared/types'
import { api } from '@/lib/api'

interface UiState {
  paletteOpen: boolean
  shortcutsOpen: boolean
  setPaletteOpen(open: boolean): void
  setShortcutsOpen(open: boolean): void
}

export const useUi = create<UiState>((set) => ({
  paletteOpen: false,
  shortcutsOpen: false,
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen })
}))

interface HistoryState {
  entries: HistoryEntry[]
  loaded: boolean
  init(): Promise<void>
  refresh(): Promise<void>
}

export const useHistory = create<HistoryState>((set, get) => ({
  entries: [],
  loaded: false,
  async init() {
    await get().refresh()
    api.history.onChange(() => void get().refresh())
  },
  async refresh() {
    set({ entries: await api.history.list(), loaded: true })
  }
}))

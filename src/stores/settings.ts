import { create } from 'zustand'
import type { AppInfo, Settings, SettingsPatch } from '@shared/types'
import { api } from '@/lib/api'

interface SettingsState {
  settings: Settings | null
  appInfo: AppInfo | null
  resolvedTheme: 'dark' | 'light'
  init(): Promise<void>
  update(patch: SettingsPatch): Promise<void>
  reset(): Promise<void>
}

const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

function resolveTheme(settings: Settings): 'dark' | 'light' {
  if (settings.theme === 'system') return systemDark.matches ? 'dark' : 'light'
  return settings.theme
}

function applyToDocument(settings: Settings, appInfo: AppInfo | null): 'dark' | 'light' {
  const theme = resolveTheme(settings)
  const material = settings.windowMaterial === 'mica' && appInfo?.supportsMica ? 'mica' : 'solid'
  const root = document.documentElement
  root.dataset.theme = theme
  root.dataset.material = material
  root.dataset.reduceMotion = String(settings.reduceMotion)
  try {
    localStorage.setItem('fileforge.theme', settings.theme)
    localStorage.setItem('fileforge.material', material)
  } catch {
    /* ignore */
  }
  return theme
}

export const useSettings = create<SettingsState>((set, get) => ({
  settings: null,
  appInfo: null,
  resolvedTheme: 'dark',

  async init() {
    const [settings, appInfo] = await Promise.all([api.settings.get(), api.app.info()])
    set({ settings, appInfo, resolvedTheme: applyToDocument(settings, appInfo) })
    api.settings.onChange((next) => set({ settings: next, resolvedTheme: applyToDocument(next, get().appInfo) }))
    systemDark.addEventListener('change', () => {
      const current = get().settings
      if (current) {
        const theme = applyToDocument(current, get().appInfo)
        set({ resolvedTheme: theme })
        void api.window.setTitleBarTheme(theme)
      }
    })
  },

  async update(patch) {
    const next = await api.settings.update(patch)
    set({ settings: next, resolvedTheme: applyToDocument(next, get().appInfo) })
  },

  async reset() {
    const next = await api.settings.reset()
    set({ settings: next, resolvedTheme: applyToDocument(next, get().appInfo) })
  }
}))

/** Convenience hook that asserts settings are loaded (App renders only after init). */
export function useAppSettings(): Settings {
  const settings = useSettings((s) => s.settings)
  if (!settings) throw new Error('Settings not loaded')
  return settings
}

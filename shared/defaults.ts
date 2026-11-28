import type { Settings } from './schemas'

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  theme: 'dark',
  windowMaterial: 'solid',
  reduceMotion: false,
  language: 'en',
  defaultOutputDir: null,
  rememberLastFolders: true,
  lastFolders: {},
  notifications: { inApp: true, system: true },
  processing: {
    concurrency: 3,
    conflictPolicy: 'rename',
    defaultQuality: 82,
    keepMetadata: false,
    openOutputWhenDone: false
  },
  history: { enabled: true, maxEntries: 500 },
  favorites: ['converter', 'pdf', 'images'],
  onboardingCompleted: false,
  updates: { checkOnStartup: true }
}

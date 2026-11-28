import { join } from 'node:path'
import { settingsSchema, type Settings, type SettingsPatch } from '@shared/schemas'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { quarantine, readJson, writeJson } from './jsonFile'

export function mergeSettings(current: Settings, patch: SettingsPatch): Settings {
  const merged: Settings = {
    ...current,
    ...patch,
    notifications: { ...current.notifications, ...patch.notifications },
    processing: { ...current.processing, ...patch.processing },
    history: { ...current.history, ...patch.history },
    updates: { ...current.updates, ...patch.updates },
    lastFolders: patch.lastFolders ?? current.lastFolders,
    favorites: patch.favorites ? [...new Set(patch.favorites)] : current.favorites
  }
  return settingsSchema.parse(merged)
}

/**
 * Settings persisted as JSON in the user data folder. Unknown or invalid content is
 * never trusted: it is quarantined and defaults are used, field by field where possible.
 */
export class SettingsStore {
  private settings: Settings = structuredClone(DEFAULT_SETTINGS)
  private readonly file: string
  private listeners = new Set<(s: Settings) => void>()

  constructor(directory: string) {
    this.file = join(directory, 'settings.json')
  }

  async load(): Promise<Settings> {
    const result = await readJson(this.file, (raw) => raw)
    if (result.status === 'ok') {
      const parsed = settingsSchema.safeParse(result.value)
      if (parsed.success) {
        this.settings = parsed.data
      } else {
        // Salvage what we can: apply valid top-level keys over defaults. A file that is
        // only missing keys added by a newer version is upgraded in place, not quarantined.
        const { settings, rejected } = salvage(result.value)
        this.settings = settings
        if (rejected) await quarantine(this.file)
        await this.persist()
      }
    } else if (result.status === 'corrupt') {
      await quarantine(this.file)
      this.settings = structuredClone(DEFAULT_SETTINGS)
      await this.persist()
    }
    return this.get()
  }

  get(): Settings {
    return structuredClone(this.settings)
  }

  async update(patch: SettingsPatch): Promise<Settings> {
    this.settings = mergeSettings(this.settings, patch)
    await this.persist()
    this.emit()
    return this.get()
  }

  async reset(): Promise<Settings> {
    // Keep onboarding state so a reset doesn't replay the welcome flow.
    this.settings = { ...structuredClone(DEFAULT_SETTINGS), onboardingCompleted: this.settings.onboardingCompleted }
    await this.persist()
    this.emit()
    return this.get()
  }

  onChange(listener: (s: Settings) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    const snapshot = this.get()
    for (const listener of this.listeners) listener(snapshot)
  }

  private persist(): Promise<void> {
    return writeJson(this.file, this.settings)
  }
}

function salvage(raw: unknown): { settings: Settings; rejected: boolean } {
  let settings = structuredClone(DEFAULT_SETTINGS)
  let rejected = !raw || typeof raw !== 'object'
  if (!rejected) {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (key === 'version') continue
      try {
        settings = mergeSettings(settings, { [key]: value } as SettingsPatch)
      } catch {
        rejected = true
      }
    }
  }
  return { settings, rejected }
}

/** Pure destination resolution for the File Organizer. */
import type { OrganizerConfig, OrganizerCustomRule } from './schemas'
import { categoryForExtension, extensionOf } from './fileTypes'
import { formatDateToken } from './format'
import { validateRelativeFolder } from './fileName'

export interface OrganizerFile {
  name: string
  modified: number
  created: number
}

export const OTHER_FOLDER = 'Other'

function matchesCustom(rule: OrganizerCustomRule, file: OrganizerFile): boolean {
  const name = file.name.toLowerCase()
  const value = rule.value.toLowerCase().trim()
  switch (rule.match) {
    case 'extension': {
      const ext = extensionOf(file.name)
      return value
        .split(/[,\s]+/)
        .map((v) => v.replace(/^\./, ''))
        .filter(Boolean)
        .includes(ext)
    }
    case 'nameContains':
      return name.includes(value)
    case 'nameStartsWith':
      return name.startsWith(value)
  }
}

/**
 * Returns the relative destination folder ('/'-separated) for a file, or null when the
 * file should stay where it is.
 */
export function resolveDestination(file: OrganizerFile, config: OrganizerConfig): string | null {
  for (const rule of config.customRules) {
    if (rule.enabled && matchesCustom(rule, file)) {
      const folder = rule.folder.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
      return validateRelativeFolder(folder) ? null : folder
    }
  }

  const fallback = config.unmatched === 'other' ? OTHER_FOLDER : null
  switch (config.mode) {
    case 'category': {
      const ext = extensionOf(file.name)
      return categoryForExtension(ext) ?? fallback
    }
    case 'extension': {
      const ext = extensionOf(file.name)
      return ext ? ext.toUpperCase() : fallback
    }
    case 'modified':
    case 'created': {
      const ts = config.mode === 'modified' ? file.modified : file.created
      if (!Number.isFinite(ts) || ts <= 0) return fallback
      return formatDateToken(ts, config.dateFormat)
    }
  }
}

export function customRuleProblem(rule: OrganizerCustomRule): string | null {
  if (!rule.value.trim()) return 'Enter a value to match'
  return validateRelativeFolder(rule.folder.trim().replace(/\\/g, '/'))
}

export const defaultOrganizerConfig: OrganizerConfig = {
  mode: 'category',
  dateFormat: 'YYYY-MM',
  customRules: [],
  unmatched: 'other',
  includeHidden: false
}

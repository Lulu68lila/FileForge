/**
 * Pure batch-rename engine. Runs in the renderer for the live preview and in the
 * main process to re-validate before anything touches the disk.
 */
import type { RenameRule } from './schemas'
import { formatDateToken, pad } from './format'
import { splitName, validateFileName } from './fileName'

export interface RenameSource {
  path: string
  /** Directory containing the file (as given by the OS). */
  dir: string
  name: string
  modified: number
  created: number
}

export type RenameItemStatus = 'ok' | 'unchanged' | 'conflict' | 'invalid'

export interface RenamePreviewItem {
  path: string
  dir: string
  oldName: string
  newName: string
  status: RenameItemStatus
  message: string | null
}

export interface RenamePreview {
  items: RenamePreviewItem[]
  changed: number
  conflicts: number
  invalid: number
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function words(text: string): string[] {
  return text
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .split(/[\s_\-.]+/)
    .filter(Boolean)
}

function applyCase(text: string, mode: Extract<RenameRule, { type: 'case' }>['mode']): string {
  switch (mode) {
    case 'lower':
      return text.toLowerCase()
    case 'upper':
      return text.toUpperCase()
    case 'title':
      return text.toLowerCase().replace(/(^|[\s_\-(])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase())
    case 'sentence': {
      const lower = text.toLowerCase()
      return lower.replace(/\p{L}/u, (ch) => ch.toUpperCase())
    }
    case 'kebab':
      return words(text).join('-').toLowerCase()
    case 'snake':
      return words(text).join('_').toLowerCase()
  }
}

function place(base: string, token: string, position: 'prefix' | 'suffix', separator: string): string {
  return position === 'prefix' ? `${token}${separator}${base}` : `${base}${separator}${token}`
}

function applyPattern(pattern: string, ctx: { base: string; original: string; ext: string; index: number; modified: number }): string {
  return pattern.replace(/\{(name|original|ext|n|date)(?::([^}]{1,20}))?\}/g, (whole, token: string, arg?: string) => {
    switch (token) {
      case 'name':
        return ctx.base
      case 'original':
        return ctx.original
      case 'ext':
        return ctx.ext.replace(/^\./, '')
      case 'n': {
        const width = arg ? Number.parseInt(arg, 10) : 0
        return Number.isFinite(width) && width > 0 ? pad(ctx.index + 1, Math.min(width, 12)) : String(ctx.index + 1)
      }
      case 'date':
        return formatDateToken(ctx.modified, arg ?? 'YYYY-MM-DD')
      default:
        return whole
    }
  })
}

/** Applies the enabled rules, in order, to one file. Throws on an invalid regular expression. */
export function applyRenameRules(source: RenameSource, index: number, rules: RenameRule[], now: number): string {
  const original = splitName(source.name)
  let base = original.base
  let ext = original.ext

  for (const rule of rules) {
    if (!rule.enabled) continue
    switch (rule.type) {
      case 'prefix':
        base = rule.text + base
        break
      case 'suffix':
        base = base + rule.text
        break
      case 'replace': {
        if (!rule.find) break
        const flags = rule.matchCase ? 'gu' : 'giu'
        const pattern = rule.useRegex ? rule.find : escapeRegExp(rule.find)
        let re: RegExp
        try {
          re = new RegExp(pattern, flags)
        } catch {
          throw new Error(`Invalid regular expression: ${rule.find}`)
        }
        base = base.replace(re, rule.replace)
        break
      }
      case 'remove':
        switch (rule.mode) {
          case 'text':
            if (rule.text) base = base.split(rule.text).join('')
            break
          case 'first':
            base = base.slice(rule.count)
            break
          case 'last':
            base = rule.count > 0 ? base.slice(0, Math.max(0, base.length - rule.count)) : base
            break
          case 'range': {
            const from = Math.min(rule.from, rule.to)
            const to = Math.max(rule.from, rule.to)
            base = base.slice(0, from - 1) + base.slice(to)
            break
          }
          case 'digits':
            base = base.replace(/\d+/g, '')
            break
          case 'symbols':
            base = base.replace(/[^\p{L}\p{N}\s]/gu, '')
            break
          case 'spaces':
            base = base.replace(/\s+/g, '')
            break
        }
        break
      case 'numbering': {
        const n = rule.start + index * rule.step
        base = place(base, pad(n, rule.padding), rule.position, rule.separator)
        break
      }
      case 'date': {
        const ts = rule.source === 'today' ? now : rule.source === 'created' ? source.created : source.modified
        base = place(base, formatDateToken(ts, rule.format), rule.position, rule.separator)
        break
      }
      case 'case':
        base = applyCase(base, rule.mode)
        break
      case 'pattern':
        base = applyPattern(rule.pattern, { base, original: original.base, ext, index, modified: source.modified })
        break
      case 'extension':
        if (rule.mode === 'lower') ext = ext.toLowerCase()
        else if (rule.mode === 'upper') ext = ext.toUpperCase()
        else {
          const value = rule.value.trim().replace(/^\.+/, '')
          ext = value ? `.${value}` : ''
        }
        break
    }
  }
  return base + ext
}

const key = (dir: string, name: string) => `${dir.toLowerCase()}\u0000${name.toLowerCase()}`

/**
 * Builds the full preview, detecting invalid names, duplicates inside the batch and
 * collisions with files that already exist on disk (case-insensitive, like NTFS).
 *
 * @param existing names currently present in each directory (from the main process)
 */
export function buildRenamePreview(
  sources: RenameSource[],
  rules: RenameRule[],
  existing: Map<string, Set<string>>,
  now = Date.now()
): RenamePreview {
  const items: RenamePreviewItem[] = sources.map((source, index) => {
    try {
      const newName = applyRenameRules(source, index, rules, now)
      return { path: source.path, dir: source.dir, oldName: source.name, newName, status: 'ok', message: null }
    } catch (error) {
      return {
        path: source.path,
        dir: source.dir,
        oldName: source.name,
        newName: source.name,
        status: 'invalid',
        message: error instanceof Error ? error.message : String(error)
      }
    }
  })

  // Names that will be vacated because their file is part of the batch and gets a new name.
  const vacated = new Set<string>()
  for (const item of items) {
    if (item.status === 'ok' && item.newName !== item.oldName) vacated.add(key(item.dir, item.oldName))
  }

  const targetCounts = new Map<string, number>()
  for (const item of items) {
    if (item.status === 'invalid') continue
    const k = key(item.dir, item.newName)
    targetCounts.set(k, (targetCounts.get(k) ?? 0) + 1)
  }

  for (const item of items) {
    if (item.status === 'invalid') continue
    if (item.newName === item.oldName) {
      item.status = 'unchanged'
      continue
    }
    const problem = validateFileName(item.newName)
    if (problem) {
      item.status = 'invalid'
      item.message = problem
      continue
    }
    const k = key(item.dir, item.newName)
    if ((targetCounts.get(k) ?? 0) > 1) {
      item.status = 'conflict'
      item.message = 'Another file in this batch gets the same name'
      continue
    }
    const isCaseOnly = item.newName.toLowerCase() === item.oldName.toLowerCase()
    const onDisk = existing.get(item.dir.toLowerCase())?.has(item.newName.toLowerCase()) ?? false
    if (!isCaseOnly && onDisk && !vacated.has(k)) {
      item.status = 'conflict'
      item.message = 'A file with this name already exists in the folder'
    }
  }

  return {
    items,
    changed: items.filter((i) => i.status === 'ok').length,
    conflicts: items.filter((i) => i.status === 'conflict').length,
    invalid: items.filter((i) => i.status === 'invalid').length
  }
}

let ruleCounter = 0
export function newRuleId(): string {
  ruleCounter += 1
  return `r${Date.now().toString(36)}${ruleCounter}`
}

export function createRule(type: RenameRule['type']): RenameRule {
  const id = newRuleId()
  switch (type) {
    case 'prefix':
      return { id, enabled: true, type, text: '' }
    case 'suffix':
      return { id, enabled: true, type, text: '' }
    case 'replace':
      return { id, enabled: true, type, find: '', replace: '', matchCase: false, useRegex: false }
    case 'remove':
      return { id, enabled: true, type, mode: 'text', text: '', count: 1, from: 1, to: 1 }
    case 'numbering':
      return { id, enabled: true, type, start: 1, step: 1, padding: 3, position: 'suffix', separator: '_' }
    case 'date':
      return { id, enabled: true, type, source: 'modified', format: 'YYYY-MM-DD', position: 'prefix', separator: '_' }
    case 'case':
      return { id, enabled: true, type, mode: 'lower' }
    case 'pattern':
      return { id, enabled: true, type, pattern: '{name}_{n:3}' }
    case 'extension':
      return { id, enabled: true, type, mode: 'lower', value: '' }
  }
}

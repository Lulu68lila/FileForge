/**
 * Applies batch renames safely.
 *
 * Renames run in two phases (original -> unique temp name -> final name) so chains and
 * swaps (a->b, b->a) and case-only changes work on case-insensitive NTFS. Before
 * touching anything, the whole batch is re-validated against the current disk state;
 * any item that would overwrite an existing file is refused.
 */
import { randomBytes } from 'node:crypto'
import { readdir, rename, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { ItemResult } from '@shared/types'
import { validateFileName } from '@shared/fileName'
import { describeFsError, pathExists, throwIfCancelled, type ServiceContext } from './fsUtils'

export interface RenameRequestItem {
  path: string
  newName: string
}

export interface RenamePair {
  from: string
  to: string
}

export interface RenameOutcome {
  results: ItemResult[]
  pairs: RenamePair[]
}

export async function listNames(dir: string): Promise<string[]> {
  try {
    return await readdir(dir)
  } catch {
    return []
  }
}

/** Validates a batch against the disk; returns per-item error messages (null = OK). */
export async function validateRenameBatch(items: RenameRequestItem[]): Promise<(string | null)[]> {
  const byDir = new Map<string, Set<string>>()
  for (const item of items) {
    const dir = dirname(item.path).toLowerCase()
    if (!byDir.has(dir)) byDir.set(dir, new Set((await listNames(dirname(item.path))).map((n) => n.toLowerCase())))
  }
  const sourcesLower = new Set(items.map((i) => i.path.toLowerCase()))
  const targets = new Map<string, number>()
  for (const item of items) {
    const k = join(dirname(item.path), item.newName).toLowerCase()
    targets.set(k, (targets.get(k) ?? 0) + 1)
  }

  return Promise.all(
    items.map(async (item) => {
      const problem = validateFileName(item.newName)
      if (problem) return problem
      if (!(await pathExists(item.path))) return 'The file no longer exists'
      const target = join(dirname(item.path), item.newName)
      const targetLower = target.toLowerCase()
      if ((targets.get(targetLower) ?? 0) > 1) return 'Another file in this batch gets the same name'
      const caseOnly = targetLower === item.path.toLowerCase()
      const exists = byDir.get(dirname(item.path).toLowerCase())?.has(item.newName.toLowerCase()) ?? false
      if (exists && !caseOnly && !sourcesLower.has(targetLower)) return 'A file with this name already exists'
      return null
    })
  )
}

export async function applyRenames(items: RenameRequestItem[], context: ServiceContext = {}): Promise<RenameOutcome> {
  const work = items.filter((i) => basename(i.path) !== i.newName)
  const problems = await validateRenameBatch(work)
  const results: ItemResult[] = []
  const valid: { item: RenameRequestItem; temp: string; target: string }[] = []

  work.forEach((item, idx) => {
    const problem = problems[idx]
    if (problem) {
      results.push({ input: item.path, status: 'failed', error: problem })
    } else {
      const dir = dirname(item.path)
      valid.push({
        item,
        temp: join(dir, `.ffren-${randomBytes(6).toString('hex')}`),
        target: join(dir, item.newName)
      })
    }
  })

  // Phase 1: move every source to a unique temporary name.
  const staged: typeof valid = []
  for (const entry of valid) {
    try {
      throwIfCancelled(context.signal)
      await rename(entry.item.path, entry.temp)
      staged.push(entry)
    } catch (error) {
      if (context.signal?.aborted) {
        // Roll back what was staged so the folder is unchanged.
        for (const s of staged.reverse()) await rename(s.temp, s.item.path).catch(() => undefined)
        throw error
      }
      results.push({ input: entry.item.path, status: 'failed', error: describeFsError(error) })
    }
  }

  // Phase 2: temp -> final, refusing to overwrite anything that appeared meanwhile.
  const pairs: RenamePair[] = []
  let done = 0
  for (const entry of staged) {
    try {
      const caseOnly = entry.target.toLowerCase() === entry.item.path.toLowerCase()
      if (!caseOnly && (await pathExists(entry.target))) throw Object.assign(new Error('exists'), { code: 'EEXIST' })
      await rename(entry.temp, entry.target)
      pairs.push({ from: entry.item.path, to: entry.target })
      const size = (await stat(entry.target)).size
      results.push({ input: entry.item.path, output: entry.target, status: 'success', inputSize: size, outputSize: size })
    } catch (error) {
      await rename(entry.temp, entry.item.path).catch(() => undefined)
      results.push({ input: entry.item.path, status: 'failed', error: describeFsError(error) })
    }
    done++
    context.onProgress?.({ completed: done, total: staged.length })
  }

  for (const item of items) {
    if (basename(item.path) === item.newName) results.push({ input: item.path, status: 'skipped', note: 'Name unchanged' })
  }
  return { results, pairs }
}

/** Reverses previously applied pairs (rename or organize moves). */
export async function undoPairs(pairs: RenamePair[], context: ServiceContext = {}): Promise<ItemResult[]> {
  const reversed = pairs.map((p) => ({ path: p.to, original: p.from }))
  const results: ItemResult[] = []
  // Use the same two-phase approach so swapped names can be restored.
  const staged: { temp: string; current: string; original: string }[] = []
  for (const r of reversed) {
    try {
      if (!(await pathExists(r.path))) throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      const temp = join(dirname(r.path), `.ffren-${randomBytes(6).toString('hex')}`)
      await rename(r.path, temp)
      staged.push({ temp, current: r.path, original: r.original })
    } catch (error) {
      results.push({ input: r.path, status: 'failed', error: describeFsError(error) })
    }
  }
  let done = 0
  for (const s of staged) {
    try {
      const caseOnly = s.current.toLowerCase() === s.original.toLowerCase()
      if (!caseOnly && (await pathExists(s.original))) throw Object.assign(new Error('exists'), { code: 'EEXIST' })
      const { mkdir } = await import('node:fs/promises')
      await mkdir(dirname(s.original), { recursive: true })
      await rename(s.temp, s.original)
      results.push({ input: s.current, output: s.original, status: 'success' })
    } catch (error) {
      await rename(s.temp, s.current).catch(() => undefined)
      results.push({ input: s.current, status: 'failed', error: describeFsError(error) })
    }
    done++
    context.onProgress?.({ completed: done, total: staged.length })
  }
  return results
}

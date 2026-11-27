/**
 * File Organizer: analyses the top level of a folder and moves files into
 * sub-folders. The apply step recomputes the plan from the same rules instead of
 * trusting a list of moves from the renderer, and never overwrites.
 */
import { mkdir, opendir, rename, rmdir, stat } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import type { OrganizerConfig } from '@shared/schemas'
import type { ItemResult, OrganizeMove, OrganizePlan } from '@shared/types'
import { numberedName } from '@shared/fileName'
import { resolveDestination } from '@shared/organizerRules'
import { assertRealWithin, describeFsError, isHiddenOrSystem, pathExists, throwIfCancelled, type ServiceContext } from './fsUtils'
import { undoPairs, type RenamePair } from './renameService'

const MAX_FILES = 50_000

export async function analyzeFolder(folder: string, config: OrganizerConfig): Promise<OrganizePlan> {
  const root = resolve(folder)
  const moves: OrganizeMove[] = []
  let untouched = 0
  const taken = new Map<string, Set<string>>() // target dir (lower) -> names (lower)

  const dir = await opendir(root)
  const entries: { name: string; path: string }[] = []
  for await (const entry of dir) {
    if (!entry.isFile()) continue
    if (!config.includeHidden && isHiddenOrSystem(entry.name)) continue
    if (entry.name.endsWith('.ffpart')) continue
    entries.push({ name: entry.name, path: join(root, entry.name) })
    if (entries.length >= MAX_FILES) break
  }
  entries.sort((a, b) => a.name.localeCompare(b.name))

  for (const entry of entries) {
    let info
    try {
      info = await stat(entry.path)
    } catch {
      untouched++
      continue
    }
    const destination = resolveDestination(
      { name: entry.name, modified: info.mtimeMs, created: info.birthtimeMs || info.ctimeMs },
      config
    )
    if (!destination) {
      untouched++
      continue
    }
    const targetDir = resolve(root, ...destination.split('/'))
    // Defence in depth: the destination must stay inside the organised folder.
    const rel = relative(root, targetDir)
    if (!rel || rel.startsWith('..')) {
      untouched++
      continue
    }
    const key = targetDir.toLowerCase()
    if (!taken.has(key)) taken.set(key, await existingNames(targetDir))
    const names = taken.get(key) as Set<string>
    let finalName = entry.name
    for (let n = 2; names.has(finalName.toLowerCase()); n++) finalName = numberedName(entry.name, n)
    names.add(finalName.toLowerCase())
    moves.push({ from: entry.path, name: entry.name, size: info.size, targetFolder: destination, finalName })
  }

  const folderStats = new Map<string, { name: string; count: number; size: number }>()
  for (const move of moves) {
    const stats = folderStats.get(move.targetFolder) ?? { name: move.targetFolder, count: 0, size: 0 }
    stats.count++
    stats.size += move.size
    folderStats.set(move.targetFolder, stats)
  }

  return {
    folder: root,
    moves,
    untouched,
    folders: [...folderStats.values()].sort((a, b) => b.count - a.count)
  }
}

async function existingNames(dir: string): Promise<Set<string>> {
  const names = new Set<string>()
  try {
    const handle = await opendir(dir)
    for await (const entry of handle) names.add(entry.name.toLowerCase())
  } catch {
    /* folder does not exist yet */
  }
  return names
}

export interface OrganizeOutcome {
  results: ItemResult[]
  pairs: RenamePair[]
}

export async function applyOrganize(
  folder: string,
  config: OrganizerConfig,
  exclude: string[],
  context: ServiceContext = {}
): Promise<OrganizeOutcome> {
  const plan = await analyzeFolder(folder, config)
  const excluded = new Set(exclude.map((p) => resolve(p).toLowerCase()))
  const moves = plan.moves.filter((m) => !excluded.has(m.from.toLowerCase()))
  const results: ItemResult[] = []
  const pairs: RenamePair[] = []

  for (let i = 0; i < moves.length; i++) {
    const move = moves[i]
    try {
      throwIfCancelled(context.signal)
      const targetDir = resolve(plan.folder, ...move.targetFolder.split('/'))
      await mkdir(targetDir, { recursive: true })
      await assertRealWithin(plan.folder, targetDir)
      let target = join(targetDir, move.finalName)
      for (let n = 2; await pathExists(target); n++) target = join(targetDir, numberedName(move.name, n))
      await rename(move.from, target)
      pairs.push({ from: move.from, to: target })
      results.push({ input: move.from, output: target, status: 'success', inputSize: move.size, outputSize: move.size })
    } catch (error) {
      if (context.signal?.aborted) break
      results.push({ input: move.from, status: 'failed', error: describeFsError(error) })
    }
    context.onProgress?.({ completed: i + 1, total: moves.length })
  }
  return { results, pairs }
}

/** Moves files back and removes destination folders that became empty. */
export async function undoOrganize(pairs: RenamePair[], context: ServiceContext = {}): Promise<ItemResult[]> {
  const results = await undoPairs(pairs, context)
  const dirs = [...new Set(pairs.map((p) => dirname(p.to)))].sort((a, b) => b.length - a.length)
  for (const dir of dirs) {
    let current = dir
    // Walk up the created hierarchy (e.g. 2024/05) while folders are empty.
    for (let depth = 0; depth < 8; depth++) {
      try {
        await rmdir(current) // fails harmlessly when not empty
      } catch {
        break
      }
      const parent = dirname(current)
      if (pairs.some((p) => dirname(p.from).toLowerCase() === parent.toLowerCase())) break
      current = parent
    }
  }
  return results
}

/**
 * Filesystem primitives used by every processing service.
 *
 * Invariants:
 * - Outputs never overwrite an existing file: the final name is reserved with an
 *   exclusive create ('wx') and the real data is written to a temporary sibling,
 *   then renamed over the placeholder we own.
 * - Partial outputs are removed when an operation fails or is cancelled.
 */
import { randomBytes } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import { mkdir, open, opendir, realpath, rename, rm, stat, unlink } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import type { ConflictPolicy } from '@shared/schemas'
import { numberedName, sanitizeFileName } from '@shared/fileName'

export class CancelledError extends Error {
  constructor() {
    super('Operation cancelled')
    this.name = 'CancelledError'
  }
}

export class SkippedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SkippedError'
  }
}

export interface ProgressInfo {
  completed?: number
  total?: number
  fraction?: number | null
  message?: string
}

export interface ServiceContext {
  signal?: AbortSignal
  onProgress?: (info: ProgressInfo) => void
}

export function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new CancelledError()
}

/**
 * Throws unless the existing directory `dir` really lies inside `root` once junctions and
 * symbolic links are resolved. Used before writing nested paths (archive entries,
 * organizer sub-folders) so a pre-existing link cannot redirect writes elsewhere.
 */
export async function assertRealWithin(root: string, dir: string): Promise<void> {
  const [realRoot, realDir] = await Promise.all([realpath(root), realpath(dir)])
  const rel = relative(realRoot.toLowerCase(), realDir.toLowerCase())
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error('A folder inside the destination is a link to another location; FileForge will not write through it')
  }
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

export async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

/** Friendly message for common errno codes so users see something actionable. */
export function describeFsError(error: unknown): string {
  if (error instanceof CancelledError) return error.message
  const err = error as NodeJS.ErrnoException
  switch (err?.code) {
    case 'ENOENT':
      return 'File or folder not found'
    case 'EACCES':
    case 'EPERM':
      return 'Permission denied — the file may be read-only or in use'
    case 'EBUSY':
      return 'The file is in use by another program'
    case 'ENOSPC':
      return 'Not enough disk space'
    case 'EEXIST':
      return 'A file with this name already exists'
    case 'ENAMETOOLONG':
      return 'Path is too long'
    case 'EISDIR':
      return 'Expected a file but found a folder'
    case 'EXDEV':
      return 'Cannot move across drives'
    default:
      return err?.message ? String(err.message) : String(error)
  }
}

export interface ReservedOutput {
  /** Final path (placeholder currently exists, owned by us). */
  path: string
  /** Temporary sibling to write data into before commit. */
  tempPath: string
}

/**
 * Reserves a unique output file name inside `dir` without ever overwriting.
 * Returns null when the name is taken and the policy is 'skip'.
 */
export async function reserveOutput(dir: string, fileName: string, policy: ConflictPolicy): Promise<ReservedOutput | null> {
  await mkdir(dir, { recursive: true })
  const safeName = sanitizeFileName(fileName)
  for (let n = 1; n < 10_000; n++) {
    const candidate = join(dir, n === 1 ? safeName : numberedName(safeName, n))
    try {
      const handle = await open(candidate, fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY)
      await handle.close()
      return { path: candidate, tempPath: tempSibling(candidate) }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      if (policy === 'skip') return null
    }
  }
  throw new Error('Could not find a free output name')
}

export function tempSibling(finalPath: string): string {
  return join(dirname(finalPath), `.${basename(finalPath)}.${randomBytes(4).toString('hex')}.ffpart`)
}

/** Moves the finished temp file over the reserved placeholder. */
export async function commitOutput(reserved: ReservedOutput): Promise<void> {
  await rename(reserved.tempPath, reserved.path)
}

/** Removes the temp file and the placeholder after a failure. */
export async function abandonOutput(reserved: ReservedOutput): Promise<void> {
  await safeUnlink(reserved.tempPath)
  await safeUnlink(reserved.path)
}

/**
 * Reserve -> write -> commit, cleaning up on any failure. Returns null when skipped.
 */
export async function writeOutput(
  dir: string,
  fileName: string,
  policy: ConflictPolicy,
  write: (tempPath: string) => Promise<void>
): Promise<string | null> {
  const reserved = await reserveOutput(dir, fileName, policy)
  if (!reserved) return null
  try {
    await write(reserved.tempPath)
    await commitOutput(reserved)
    return reserved.path
  } catch (error) {
    await abandonOutput(reserved)
    throw error
  }
}

export async function safeUnlink(path: string): Promise<void> {
  try {
    await unlink(path)
  } catch {
    /* already gone */
  }
}

export async function safeRemoveDir(path: string): Promise<void> {
  try {
    await rm(path, { recursive: true, force: true })
  } catch {
    /* best effort */
  }
}

const SYSTEM_NAMES = new Set(['desktop.ini', 'thumbs.db', '$recycle.bin', 'system volume information', '.ds_store'])

export function isHiddenOrSystem(name: string): boolean {
  return name.startsWith('.') || SYSTEM_NAMES.has(name.toLowerCase())
}

export interface WalkEntry {
  path: string
  name: string
}

export interface WalkOptions {
  recursive: boolean
  includeHidden: boolean
  signal?: AbortSignal
  onError?: (path: string, error: unknown) => void
}

/**
 * Iterative directory walk. Never follows symlinks/junctions (avoids cycles and
 * escaping the selected folder) and reports unreadable folders instead of failing.
 */
export async function* walkFiles(root: string, options: WalkOptions): AsyncGenerator<WalkEntry> {
  const stack = [root]
  while (stack.length > 0) {
    throwIfCancelled(options.signal)
    const dir = stack.pop() as string
    let handle
    try {
      handle = await opendir(dir)
    } catch (error) {
      options.onError?.(dir, error)
      continue
    }
    try {
      for await (const entry of handle) {
        if (!options.includeHidden && isHiddenOrSystem(entry.name)) continue
        if (entry.name.endsWith('.ffpart')) continue
        const full = join(dir, entry.name)
        if (entry.isSymbolicLink()) continue
        if (entry.isDirectory()) {
          if (options.recursive) stack.push(full)
        } else if (entry.isFile()) {
          yield { path: full, name: entry.name }
        }
      }
    } catch (error) {
      options.onError?.(dir, error)
    }
  }
}

/** Runs `worker` over `items` with bounded concurrency, stopping early on cancellation. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      throwIfCancelled(signal)
      const index = next++
      results[index] = await worker(items[index], index)
    }
  })
  await Promise.all(runners)
  return results
}

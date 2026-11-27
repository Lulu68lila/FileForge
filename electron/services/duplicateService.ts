/**
 * Duplicate detection: group by size (free), then by a SHA-256 of the first 64 KiB
 * (cheap filter), then by a full streamed SHA-256. Only files whose full hashes match
 * are reported, so results are exact, not heuristic.
 */
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import type { DuplicateGroup, DuplicateScanResult } from '@shared/types'
import { extensionOf } from '@shared/fileTypes'
import { CancelledError, type ServiceContext, throwIfCancelled, walkFiles } from './fsUtils'

const PARTIAL_BYTES = 64 * 1024

export interface DuplicateScanOptions extends ServiceContext {
  minSize: number
  includeHidden: boolean
  /** Lower-case extensions without dots; empty = all files. */
  extensions: string[]
}

interface Candidate {
  path: string
  size: number
  modified: number
}

export async function hashFile(path: string, signal?: AbortSignal, onBytes?: (n: number) => void): Promise<string> {
  const hash = createHash('sha256')
  const stream = createReadStream(path, { highWaterMark: 1024 * 1024 })
  const onAbort = () => stream.destroy(new CancelledError())
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    for await (const chunk of stream) {
      hash.update(chunk as Buffer)
      onBytes?.((chunk as Buffer).length)
    }
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
  return hash.digest('hex')
}

async function hashHead(path: string): Promise<string> {
  const handle = await open(path, 'r')
  try {
    const buffer = Buffer.alloc(PARTIAL_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, PARTIAL_BYTES, 0)
    return createHash('sha256').update(buffer.subarray(0, bytesRead)).digest('hex')
  } finally {
    await handle.close()
  }
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const item of items) {
    const k = key(item)
    const list = map.get(k)
    if (list) list.push(item)
    else map.set(k, [item])
  }
  return map
}

export async function findDuplicates(folders: string[], options: DuplicateScanOptions): Promise<DuplicateScanResult> {
  const { signal } = options
  const extensions = new Set(options.extensions.map((e) => e.toLowerCase().replace(/^\./, '')).filter(Boolean))
  const seen = new Set<string>()
  const files: Candidate[] = []
  let unreadable = 0
  let bytesScanned = 0

  // Phase 1: enumerate.
  for (const folder of folders) {
    for await (const entry of walkFiles(folder, {
      recursive: true,
      includeHidden: options.includeHidden,
      signal,
      onError: () => {
        unreadable++
      }
    })) {
      const key = entry.path.toLowerCase()
      if (seen.has(key)) continue // overlapping folders (parent + child) selected
      seen.add(key)
      if (extensions.size > 0 && !extensions.has(extensionOf(entry.name))) continue
      try {
        const info = await stat(entry.path)
        if (info.size < Math.max(1, options.minSize)) continue
        files.push({ path: entry.path, size: info.size, modified: info.mtimeMs })
        bytesScanned += info.size
      } catch {
        unreadable++
      }
      if (files.length % 500 === 0) {
        options.onProgress?.({ fraction: null, message: `Scanning… ${files.length.toLocaleString()} files found` })
      }
    }
  }

  // Phase 2: same size.
  const bySize = [...groupBy(files, (f) => String(f.size)).values()].filter((g) => g.length > 1)

  // Phase 3: same first 64 KiB.
  const headGroups: Candidate[][] = []
  for (const group of bySize) {
    throwIfCancelled(signal)
    if (group[0].size <= PARTIAL_BYTES) {
      headGroups.push(group) // the head hash would be the full hash
      continue
    }
    const hashed: { file: Candidate; head: string }[] = []
    for (const file of group) {
      try {
        hashed.push({ file, head: await hashHead(file.path) })
      } catch {
        unreadable++
      }
    }
    for (const g of groupBy(hashed, (h) => h.head).values()) {
      if (g.length > 1) headGroups.push(g.map((h) => h.file))
    }
  }

  // Phase 4: full SHA-256.
  const candidates = headGroups.reduce((n, g) => n + g.length, 0)
  const totalBytes = headGroups.reduce((n, g) => n + g.reduce((s, f) => s + f.size, 0), 0)
  let hashedBytes = 0
  let lastReport = 0
  const groups: DuplicateGroup[] = []

  for (const group of headGroups) {
    const hashed: { file: Candidate; hash: string }[] = []
    for (const file of group) {
      throwIfCancelled(signal)
      try {
        const hash = await hashFile(file.path, signal, (n) => {
          hashedBytes += n
          if (hashedBytes - lastReport > 8 * 1024 * 1024) {
            lastReport = hashedBytes
            options.onProgress?.({
              fraction: totalBytes ? hashedBytes / totalBytes : null,
              message: `Comparing ${candidates.toLocaleString()} candidate files`
            })
          }
        })
        hashed.push({ file, hash })
      } catch (error) {
        if (error instanceof CancelledError || signal?.aborted) throw new CancelledError()
        unreadable++
      }
    }
    for (const [hash, g] of groupBy(hashed, (h) => h.hash)) {
      if (g.length > 1) {
        groups.push({
          hash,
          size: g[0].file.size,
          files: g
            .map((h) => ({ path: h.file.path, modified: h.file.modified }))
            .sort((a, b) => a.modified - b.modified)
        })
      }
    }
  }

  groups.sort((a, b) => b.size * (b.files.length - 1) - a.size * (a.files.length - 1))
  const wastedBytes = groups.reduce((n, g) => n + g.size * (g.files.length - 1), 0)

  return {
    groups,
    filesScanned: files.length,
    bytesScanned,
    candidates,
    wastedBytes,
    unreadable
  }
}

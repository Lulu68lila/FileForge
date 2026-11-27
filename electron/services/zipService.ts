/**
 * ZIP creation (yazl) and extraction/inspection (yauzl). Everything is streamed so
 * memory stays flat regardless of archive size.
 *
 * Extraction defences:
 * - entry names are validated by yauzl (no absolute paths, no "..") and re-checked
 *   after resolving against the destination ("zip slip");
 * - declared sizes are enforced by yauzl while streaming (zip-bomb lies are detected);
 * - total declared size is checked against free disk space before writing anything;
 * - symlink entries are skipped; existing files are never overwritten.
 */
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, stat, statfs } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import * as yazl from 'yazl'
import * as yauzl from 'yauzl'
import type { ConflictPolicy } from '@shared/schemas'
import type { ZipCreateResult, ZipEntryInfo, ZipExtractResult, ZipInspection } from '@shared/types'
import { splitName } from '@shared/fileName'
import {
  CancelledError,
  type ServiceContext,
  abandonOutput,
  assertRealWithin,
  commitOutput,
  reserveOutput,
  throwIfCancelled,
  walkFiles
} from './fsUtils'

export class ZipInvalidError extends Error {
  constructor(detail?: string) {
    super(`The file is not a valid ZIP archive or is damaged${detail ? ` (${detail})` : ''}`)
    this.name = 'ZipInvalidError'
  }
}

interface SourceFile {
  realPath: string
  archivePath: string
  size: number
  mtime: Date
}

/** Expands selected files and folders into archive entries (folders keep their own name as root). */
export async function collectSources(sources: string[], signal?: AbortSignal): Promise<SourceFile[]> {
  const files: SourceFile[] = []
  const seen = new Set<string>()
  const used = new Set<string>()
  const uniqueArchivePath = (p: string) => {
    let candidate = p
    let n = 2
    while (used.has(candidate.toLowerCase())) {
      const dir = candidate.includes('/') ? candidate.slice(0, candidate.lastIndexOf('/') + 1) : ''
      const { base, ext } = splitName(p.slice(dir.length))
      candidate = `${dir}${base} (${n++})${ext}`
    }
    used.add(candidate.toLowerCase())
    return candidate
  }

  for (const source of sources) {
    throwIfCancelled(signal)
    const info = await stat(source)
    if (info.isDirectory()) {
      const rootName = basename(source)
      for await (const entry of walkFiles(source, { recursive: true, includeHidden: true, signal })) {
        const key = entry.path.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        const rel = relative(source, entry.path).split(sep).join('/')
        const fileInfo = await stat(entry.path)
        files.push({
          realPath: entry.path,
          archivePath: uniqueArchivePath(`${rootName}/${rel}`),
          size: fileInfo.size,
          mtime: fileInfo.mtime
        })
      }
    } else if (info.isFile()) {
      const key = source.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      files.push({ realPath: source, archivePath: uniqueArchivePath(basename(source)), size: info.size, mtime: info.mtime })
    }
  }
  return files
}

export interface CreateZipOptions extends ServiceContext {
  outputDir: string
  outputName: string
  compressionLevel: number
  policy: ConflictPolicy
}

export async function createZip(sources: string[], options: CreateZipOptions): Promise<ZipCreateResult | null> {
  const files = await collectSources(sources, options.signal)
  if (files.length === 0) throw new Error('The selection contains no files to compress')
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0)

  const name = options.outputName.toLowerCase().endsWith('.zip') ? options.outputName : `${options.outputName}.zip`
  const reserved = await reserveOutput(options.outputDir, name, options.policy)
  if (!reserved) return null

  const zip = new yazl.ZipFile()
  let bytesRead = 0
  const reportEvery = Math.max(1, Math.floor(totalBytes / 200))
  let lastReport = 0

  try {
    for (const file of files) {
      throwIfCancelled(options.signal)
      // Count input bytes as yazl pulls them so progress reflects real work.
      zip.addReadStreamLazy(
        file.archivePath,
        {
          compress: options.compressionLevel > 0,
          compressionLevel: options.compressionLevel,
          size: file.size,
          mtime: file.mtime
        },
        (cb: (err: Error | null, stream: NodeJS.ReadableStream) => void) => {
          const counter = new Transform({
            transform(chunk: Buffer, _enc, done) {
              bytesRead += chunk.length
              if (bytesRead - lastReport >= reportEvery) {
                lastReport = bytesRead
                options.onProgress?.({ fraction: totalBytes ? bytesRead / totalBytes : null, message: file.archivePath })
              }
              done(null, chunk)
            }
          })
          const input = createReadStream(file.realPath)
          input.on('error', (err) => counter.destroy(err))
          cb(null, input.pipe(counter))
        }
      )
    }
    zip.end()

    const out = createWriteStream(reserved.tempPath, { flags: 'wx' })
    const onAbort = () => {
      zip.outputStream.unpipe(out)
      out.destroy(new CancelledError())
    }
    options.signal?.addEventListener('abort', onAbort, { once: true })
    try {
      await pipeline(zip.outputStream, out)
    } finally {
      options.signal?.removeEventListener('abort', onAbort)
    }
    throwIfCancelled(options.signal)
    await commitOutput(reserved)
  } catch (error) {
    await abandonOutput(reserved)
    if (options.signal?.aborted) throw new CancelledError()
    throw error
  }

  const compressedSize = (await stat(reserved.path)).size
  return { archive: reserved.path, files: files.length, originalSize: totalBytes, compressedSize }
}

async function openArchive(path: string): Promise<yauzl.ZipFile> {
  try {
    return await yauzl.openPromise(path, { autoClose: false, strictFileNames: false, validateEntrySizes: true })
  } catch (error) {
    throw new ZipInvalidError((error as Error)?.message?.slice(0, 120))
  }
}

function isDirectoryEntry(entry: yauzl.Entry): boolean {
  return /\/$/.test(entry.fileName)
}

function isSymlinkEntry(entry: yauzl.Entry): boolean {
  // Unix mode bits live in the high 16 bits of externalFileAttributes (S_IFLNK = 0o120000).
  const mode = (entry.externalFileAttributes >>> 16) & 0o170000
  return mode === 0o120000
}

const MAX_LISTED_ENTRIES = 5000

export async function inspectZip(path: string): Promise<ZipInspection> {
  const archiveSize = (await stat(path)).size
  const zip = await openArchive(path)
  const entries: ZipEntryInfo[] = []
  let files = 0
  let directories = 0
  let totalUncompressed = 0
  let totalCompressed = 0
  let encryptedEntries = 0
  try {
    for await (const entry of zip.eachEntry()) {
      const dir = isDirectoryEntry(entry)
      if (dir) directories++
      else files++
      totalUncompressed += entry.uncompressedSize
      totalCompressed += entry.compressedSize
      const encrypted = entry.isEncrypted()
      if (encrypted) encryptedEntries++
      if (entries.length < MAX_LISTED_ENTRIES) {
        entries.push({
          name: entry.fileName,
          isDirectory: dir,
          compressedSize: entry.compressedSize,
          uncompressedSize: entry.uncompressedSize,
          modified: entry.getLastModDate().getTime(),
          encrypted
        })
      }
    }
  } catch (error) {
    throw new ZipInvalidError((error as Error)?.message?.slice(0, 120))
  } finally {
    zip.close()
  }
  return {
    path,
    archiveSize,
    entryCount: files + directories,
    files,
    directories,
    totalUncompressed,
    totalCompressed,
    encryptedEntries,
    entries,
    truncated: files + directories > entries.length
  }
}

/** Resolves an entry path against the destination and refuses anything that escapes it. */
export function safeEntryTarget(destination: string, entryName: string): string {
  const root = resolve(destination)
  const target = resolve(root, ...entryName.split('/').filter(Boolean))
  const rel = relative(root, target)
  if (!rel || rel.startsWith('..') || resolve(root, rel) !== target || /^[a-zA-Z]:/.test(rel)) {
    throw new ZipInvalidError(`unsafe entry path "${entryName}"`)
  }
  return target
}

export interface ExtractZipOptions extends ServiceContext {
  outputDir: string
  createSubfolder: boolean
  policy: ConflictPolicy
  /** Called with the path of every file written. */
  onFile?: (path: string) => void
}

export async function extractZip(archive: string, options: ExtractZipOptions): Promise<ZipExtractResult> {
  const inspection = await inspectZip(archive)
  if (inspection.encryptedEntries > 0) {
    throw new Error('This archive contains encrypted entries. Password-protected ZIP files are not supported.')
  }

  let destination = options.outputDir
  if (options.createSubfolder) {
    const reservedDir = await reserveFolder(options.outputDir, splitName(basename(archive)).base)
    destination = reservedDir
  }
  await mkdir(destination, { recursive: true })

  try {
    const fsInfo = await statfs(destination)
    const free = Number(fsInfo.bavail) * Number(fsInfo.bsize)
    if (Number.isFinite(free) && inspection.totalUncompressed > free) {
      throw new Error('Not enough free disk space to extract this archive')
    }
  } catch (error) {
    if ((error as Error).message.startsWith('Not enough')) throw error
  }

  const zip = await openArchive(archive)
  const total = inspection.totalUncompressed
  let written = 0
  let files = 0
  let skipped = 0
  let renamed = 0

  try {
    for await (const entry of zip.eachEntry()) {
      throwIfCancelled(options.signal)
      const target = safeEntryTarget(destination, entry.fileName)
      if (isDirectoryEntry(entry)) {
        await mkdir(target, { recursive: true })
        await assertRealWithin(destination, target)
        continue
      }
      if (isSymlinkEntry(entry)) {
        skipped++
        continue
      }
      await mkdir(dirname(target), { recursive: true })
      await assertRealWithin(destination, dirname(target))
      const reserved = await reserveOutput(dirname(target), basename(target), options.policy)
      if (!reserved) {
        skipped++
        continue
      }
      if (reserved.path !== target) renamed++
      try {
        const readStream = await zip.openReadStreamPromise(entry)
        const counter = new Transform({
          transform(chunk: Buffer, _enc, done) {
            written += chunk.length
            options.onProgress?.({ fraction: total ? written / total : null, message: entry.fileName })
            done(null, chunk)
          }
        })
        const onAbort = () => readStream.destroy(new CancelledError())
        options.signal?.addEventListener('abort', onAbort, { once: true })
        try {
          await pipeline(readStream, counter, createWriteStream(reserved.tempPath, { flags: 'wx' }))
        } finally {
          options.signal?.removeEventListener('abort', onAbort)
        }
        await commitOutput(reserved)
        options.onFile?.(reserved.path)
        files++
      } catch (error) {
        await abandonOutput(reserved)
        if (options.signal?.aborted) throw new CancelledError()
        throw new ZipInvalidError(`could not extract "${entry.fileName}": ${(error as Error).message}`)
      }
    }
  } finally {
    zip.close()
  }

  return { destination, files, bytes: written, skipped, renamed }
}

/** Creates a new folder "name", "name (2)", ... and returns its path. */
async function reserveFolder(parent: string, name: string): Promise<string> {
  await mkdir(parent, { recursive: true })
  for (let n = 1; n < 10_000; n++) {
    const candidate = join(parent, n === 1 ? name : `${name} (${n})`)
    try {
      await mkdir(candidate)
      return candidate
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw new Error('Could not create a destination folder')
}

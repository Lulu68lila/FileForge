/**
 * Crash-safe JSON persistence: write to a temp file, then rename over the target.
 * Writes are serialized per file so concurrent saves can't interleave.
 */
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export type ReadResult<T> = { status: 'ok'; value: T } | { status: 'missing' } | { status: 'corrupt'; error: string }

export async function readJson<T>(path: string, parse: (raw: unknown) => T): Promise<ReadResult<T>> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { status: 'missing' }
    return { status: 'corrupt', error: String(error) }
  }
  try {
    return { status: 'ok', value: parse(JSON.parse(text)) }
  } catch (error) {
    return { status: 'corrupt', error: error instanceof Error ? error.message : String(error) }
  }
}

const queues = new Map<string, Promise<void>>()

export function writeJson(path: string, value: unknown): Promise<void> {
  const previous = queues.get(path) ?? Promise.resolve()
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      await mkdir(dirname(path), { recursive: true })
      const temp = `${path}.${randomBytes(4).toString('hex')}.tmp`
      await writeFile(temp, JSON.stringify(value, null, 2), 'utf8')
      await rename(temp, path)
    })
  queues.set(path, next)
  return next
}

/** Keeps a copy of an unreadable file for diagnosis instead of silently discarding it. */
export async function quarantine(path: string): Promise<void> {
  try {
    await rename(path, `${path}.corrupt-${Date.now()}`)
  } catch {
    /* nothing to keep */
  }
}

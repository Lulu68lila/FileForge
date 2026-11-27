import { join } from 'node:path'
import { z } from 'zod'
import type { HistoryEntry } from '@shared/types'
import { quarantine, readJson, writeJson } from './jsonFile'

const entrySchema = z.object({
  id: z.string(),
  kind: z.string(),
  title: z.string(),
  status: z.enum(['running', 'success', 'partial', 'failed', 'cancelled']),
  startedAt: z.number(),
  durationMs: z.number(),
  inputs: z.array(z.string()),
  outputs: z.array(z.string()),
  outputDir: z.string().nullable(),
  summary: z.object({
    total: z.number(),
    succeeded: z.number(),
    failed: z.number(),
    skipped: z.number(),
    bytesIn: z.number(),
    bytesOut: z.number()
  }),
  errors: z.array(z.string()),
  undo: z
    .object({
      type: z.enum(['rename', 'organize']),
      pairs: z.array(z.object({ from: z.string(), to: z.string() })),
      undone: z.boolean()
    })
    .optional()
})

const fileSchema = z.object({ version: z.literal(1), entries: z.array(z.unknown()) })

/** Caps on what a single entry may store so history.json stays small. */
const MAX_PATHS_PER_ENTRY = 1000
const MAX_ERRORS_PER_ENTRY = 50

export class HistoryStore {
  private entries: HistoryEntry[] = []
  private readonly file: string
  private maxEntries = 500
  private listeners = new Set<() => void>()

  constructor(directory: string) {
    this.file = join(directory, 'history.json')
  }

  async load(maxEntries: number): Promise<void> {
    this.maxEntries = maxEntries
    const result = await readJson(this.file, (raw) => fileSchema.parse(raw))
    if (result.status === 'ok') {
      // Drop individual malformed entries rather than the whole history.
      this.entries = result.value.entries.flatMap((raw) => {
        const parsed = entrySchema.safeParse(raw)
        return parsed.success ? [parsed.data as HistoryEntry] : []
      })
    } else if (result.status === 'corrupt') {
      await quarantine(this.file)
      this.entries = []
    }
  }

  setMaxEntries(max: number): Promise<void> {
    this.maxEntries = max
    if (this.entries.length > max) {
      this.entries = this.entries.slice(0, max)
      return this.persist()
    }
    return Promise.resolve()
  }

  list(): HistoryEntry[] {
    return structuredClone(this.entries)
  }

  /** True when `path` is an output FileForge itself recorded in history. */
  hasOutput(path: string): boolean {
    const key = path.toLowerCase()
    return this.entries.some((e) => e.outputs.some((o) => o.toLowerCase() === key))
  }

  get(id: string): HistoryEntry | undefined {
    return this.entries.find((e) => e.id === id)
  }

  async add(entry: HistoryEntry): Promise<void> {
    const trimmed: HistoryEntry = {
      ...entry,
      inputs: entry.inputs.slice(0, MAX_PATHS_PER_ENTRY),
      outputs: entry.outputs.slice(0, MAX_PATHS_PER_ENTRY),
      errors: entry.errors.slice(0, MAX_ERRORS_PER_ENTRY)
    }
    this.entries.unshift(trimmed)
    if (this.entries.length > this.maxEntries) this.entries.length = this.maxEntries
    await this.persist()
  }

  async update(id: string, change: (entry: HistoryEntry) => void): Promise<void> {
    const entry = this.entries.find((e) => e.id === id)
    if (!entry) return
    change(entry)
    await this.persist()
  }

  async remove(id: string): Promise<void> {
    this.entries = this.entries.filter((e) => e.id !== id)
    await this.persist()
  }

  async clear(): Promise<void> {
    this.entries = []
    await this.persist()
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private async persist(): Promise<void> {
    await writeJson(this.file, { version: 1, entries: this.entries })
    for (const listener of this.listeners) listener()
  }
}

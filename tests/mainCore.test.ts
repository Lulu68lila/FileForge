/**
 * Main-process core: security (path guard, access registry, IPC validation),
 * persistence (settings, history) and the job pipeline with real services.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises'
import { AccessRegistry } from '../electron/main/security/accessRegistry'
import { isWithin, normalizeUserPath } from '../electron/main/security/pathGuard'
import { SettingsStore } from '../electron/main/stores/settingsStore'
import { HistoryStore } from '../electron/main/stores/historyStore'
import { JobManager, decideStatus, type FinishedJob } from '../electron/main/jobs/jobManager'
import { prepareJob, type RunnerDeps } from '../electron/main/jobs/runners'
import { runPdfTaskInProcess } from '../electron/main/workers/pdfTasks'
import { toErrorEnvelope } from '../electron/main/ipc/handle'
import { toHistoryEntry } from '../electron/main/historyRecorder'
import { jobRequestSchema, settingsPatchSchema } from '@shared/schemas'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import type { JobUpdate } from '@shared/types'
import { makeImage, makePdf, makeTempDir, writeText } from './helpers'

let dir: string
let cleanup: () => Promise<void>

beforeEach(async () => {
  ;({ dir, cleanup } = await makeTempDir())
})
afterEach(async () => cleanup())

describe('path guard', () => {
  it('accepts absolute paths and normalizes traversal segments', () => {
    expect(normalizeUserPath('C:\\a\\b\\..\\c')).toBe('C:\\a\\c')
  })

  it('rejects relative, NUL, device-namespace and non-string paths', () => {
    expect(() => normalizeUserPath('relative\\x')).toThrow(/absolute/)
    expect(() => normalizeUserPath('C:\\a\0b')).toThrow(/NUL/)
    expect(() => normalizeUserPath('\\\\?\\C:\\x')).toThrow(/Device/)
    expect(() => normalizeUserPath('\\\\.\\PhysicalDrive0')).toThrow(/Device/)
    expect(() => normalizeUserPath(42)).toThrow()
    expect(() => normalizeUserPath('')).toThrow()
  })

  it('checks containment case-insensitively', () => {
    expect(isWithin('C:\\Data', 'c:\\data\\x\\y.txt')).toBe(true)
    expect(isWithin('C:\\Data', 'C:\\DataEvil\\x')).toBe(false)
    expect(isWithin('C:\\Data', 'C:\\Data\\..\\Windows')).toBe(false)
  })
})

describe('access registry', () => {
  it('only allows granted files, folders and their contents', async () => {
    const registry = new AccessRegistry()
    const file = await writeText(join(dir, 'granted.txt'), 'x')
    const other = await writeText(join(dir, 'other.txt'), 'x')
    const folder = join(dir, 'folder')
    await writeText(join(folder, 'inner.txt'), 'x')
    await registry.grantFile(file)
    await registry.grantDir(folder)

    await expect(registry.assertReadable(file)).resolves.toBe(file)
    await expect(registry.assertReadable(join(folder, 'inner.txt'))).resolves.toBeTruthy()
    await expect(registry.assertReadable(other)).rejects.toThrow(/not been given access/)
    await expect(registry.assertReadable(join(folder, '..', 'other.txt'))).rejects.toThrow(/not been given access/)
    await expect(registry.assertReadable('C:\\Windows\\System32\\drivers\\etc\\hosts')).rejects.toThrow()
  })

  it('allows writing next to a granted file or inside a granted folder only', async () => {
    const registry = new AccessRegistry()
    const file = await writeText(join(dir, 'sub', 'a.txt'), 'x')
    await registry.grantFile(file)
    await expect(registry.assertWritableDir(join(dir, 'sub'))).resolves.toBeTruthy()
    await expect(registry.assertWritableDir(dir)).rejects.toThrow(/output folder/)
    await registry.grantDir(join(dir, 'out'))
    await expect(registry.assertWritableDir(join(dir, 'out', 'new', 'deeper'))).resolves.toBeTruthy()
    // Next to a granted folder (e.g. "Photos.zip" beside "Photos"), but not above that.
    await expect(registry.assertWritableDir(dir)).resolves.toBeTruthy()
    await expect(registry.assertReadable(join(dir, 'sibling.txt'))).rejects.toThrow()
    await expect(registry.assertWritableDir(join(dir, '..'))).rejects.toThrow()
  })

  it('refuses junctions that point outside a granted folder', async () => {
    const registry = new AccessRegistry()
    const granted = join(dir, 'granted')
    const outside = join(dir, 'outside')
    await writeText(join(outside, 'secret.txt'), 'secret')
    await mkdir(granted, { recursive: true })
    await symlink(outside, join(granted, 'link'), 'junction')
    await registry.grantDir(granted)
    await expect(registry.assertReadable(join(granted, 'link', 'secret.txt'))).rejects.toThrow(/resolves outside/)
  })
})

describe('IPC request validation', () => {
  it('accepts well-formed job requests', () => {
    const parsed = jobRequestSchema.parse({ kind: 'pdf.merge', files: ['C:\\a.pdf', 'C:\\b.pdf'], outputDir: null, outputName: 'merged' })
    expect(parsed.kind).toBe('pdf.merge')
  })

  it('rejects unknown kinds, extra keys and out-of-range values', () => {
    expect(jobRequestSchema.safeParse({ kind: 'shell.exec', command: 'calc' }).success).toBe(false)
    expect(jobRequestSchema.safeParse({ kind: 'pdf.merge', files: ['a'], outputDir: null, outputName: 'm', extra: 1 }).success).toBe(false)
    expect(
      jobRequestSchema.safeParse({ kind: 'convert.images', files: ['a'], format: 'bmp', quality: 80, lossless: false, keepMetadata: false, outputDir: null }).success
    ).toBe(false)
    expect(
      jobRequestSchema.safeParse({ kind: 'convert.images', files: ['a'], format: 'png', quality: 500, lossless: false, keepMetadata: false, outputDir: null }).success
    ).toBe(false)
    expect(jobRequestSchema.safeParse({ kind: 'duplicates.trash', paths: ['C:\\a'], confirmed: false }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ theme: 'neon' }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ unknownKey: true }).success).toBe(false)
  })

  it('converts errors into safe envelopes', () => {
    const zod = jobRequestSchema.safeParse({ kind: 'nope' })
    expect(toErrorEnvelope(zod.error)).toMatchObject({ ok: false, error: { code: 'VALIDATION' } })
    expect(toErrorEnvelope(Object.assign(new Error('denied'), { code: 'ACCESS_DENIED' }))).toMatchObject({ error: { code: 'ACCESS_DENIED', message: 'denied' } })
    expect(toErrorEnvelope(Object.assign(new Error('x'), { code: 'EPERM' }))).toMatchObject({ error: { code: 'ERROR' } })
  })
})

describe('settings persistence', () => {
  it('persists updates across store instances', async () => {
    const store = new SettingsStore(dir)
    await store.load()
    await store.update({ theme: 'light', processing: { concurrency: 5 }, favorites: ['pdf', 'pdf', 'renamer'] })
    const reloaded = new SettingsStore(dir)
    const settings = await reloaded.load()
    expect(settings.theme).toBe('light')
    expect(settings.processing.concurrency).toBe(5)
    expect(settings.processing.defaultQuality).toBe(DEFAULT_SETTINGS.processing.defaultQuality)
    expect(settings.favorites).toEqual(['pdf', 'renamer'])
  })

  it('recovers from corrupt and partially invalid files', async () => {
    await writeFile(join(dir, 'settings.json'), '{ not json')
    const store = new SettingsStore(dir)
    expect((await store.load()).theme).toBe(DEFAULT_SETTINGS.theme)
    expect((await readdir(dir)).some((f) => f.startsWith('settings.json.corrupt-'))).toBe(true)

    await writeFile(join(dir, 'settings.json'), JSON.stringify({ ...DEFAULT_SETTINGS, theme: 'light', processing: { concurrency: 99 } }))
    const salvaged = await new SettingsStore(dir).load()
    expect(salvaged.theme).toBe('light')
    expect(salvaged.processing.concurrency).toBe(DEFAULT_SETTINGS.processing.concurrency)
  })

  it('rejects invalid updates without changing state', async () => {
    const store = new SettingsStore(dir)
    await store.load()
    await expect(store.update({ processing: { concurrency: 0 } })).rejects.toThrow()
    expect(store.get().processing.concurrency).toBe(DEFAULT_SETTINGS.processing.concurrency)
  })

  it('resets to defaults', async () => {
    const store = new SettingsStore(dir)
    await store.load()
    await store.update({ theme: 'light', onboardingCompleted: true })
    const reset = await store.reset()
    expect(reset.theme).toBe('dark')
    expect(reset.onboardingCompleted).toBe(true)
  })
})

describe('history persistence', () => {
  const finished = (id: string): FinishedJob => ({
    id,
    kind: 'convert.images',
    title: `Job ${id}`,
    status: 'partial',
    startedAt: 1000,
    finishedAt: 3500,
    outputDir: 'C:\\out',
    results: [
      { input: 'C:\\a.png', output: 'C:\\out\\a.jpg', status: 'success', inputSize: 100, outputSize: 40 },
      { input: 'C:\\b.png', status: 'failed', error: 'damaged' }
    ]
  })

  it('builds entries, persists, trims and survives reloads', async () => {
    const entry = toHistoryEntry(finished('1'))
    expect(entry).toMatchObject({ durationMs: 2500, summary: { total: 2, succeeded: 1, failed: 1, bytesIn: 100, bytesOut: 40 } })
    expect(entry.errors[0]).toContain('damaged')

    const store = new HistoryStore(dir)
    await store.load(3)
    for (const id of ['1', '2', '3', '4']) await store.add(toHistoryEntry(finished(id)))
    expect(store.list().map((e) => e.id)).toEqual(['4', '3', '2'])

    const reloaded = new HistoryStore(dir)
    await reloaded.load(10)
    expect(reloaded.list()).toHaveLength(3)
    await reloaded.remove('3')
    expect(reloaded.list().map((e) => e.id)).toEqual(['4', '2'])
    await reloaded.clear()
    expect(reloaded.list()).toEqual([])
  })

  it('drops malformed entries instead of the whole file', async () => {
    const good = toHistoryEntry(finished('ok'))
    await writeFile(join(dir, 'history.json'), JSON.stringify({ version: 1, entries: [good, { id: 5 }, 'junk'] }))
    const store = new HistoryStore(dir)
    await store.load(10)
    expect(store.list().map((e) => e.id)).toEqual(['ok'])
  })
})

describe('job pipeline', () => {
  it('decides statuses from results', () => {
    expect(decideStatus([{ input: 'a', status: 'success' }], null, false)).toBe('success')
    expect(decideStatus([{ input: 'a', status: 'success' }, { input: 'b', status: 'failed' }], null, false)).toBe('partial')
    expect(decideStatus([{ input: 'b', status: 'failed' }], null, false)).toBe('failed')
    expect(decideStatus([{ input: 'a', status: 'skipped' }], null, false)).toBe('success')
    expect(decideStatus([], new Error('x'), false)).toBe('failed')
    expect(decideStatus([], null, true)).toBe('cancelled')
  })

  function setup() {
    const registry = new AccessRegistry()
    const history = new HistoryStore(dir)
    const updates: JobUpdate[] = []
    const finishedJobs: FinishedJob[] = []
    const done = new Map<string, () => void>()
    const jobs = new JobManager(
      (u) => updates.push(u),
      (j) => {
        finishedJobs.push(j)
        done.get(j.id)?.()
      }
    )
    const deps: RunnerDeps = {
      registry,
      settings: () => DEFAULT_SETTINGS,
      history,
      runPdf: ((task: Parameters<typeof runPdfTaskInProcess>[0]) => runPdfTaskInProcess(task)) as unknown as RunnerDeps['runPdf'],
      trash: async () => undefined,
      duplicateCandidates: new Set(),
      sessionUndo: new Map(),
      renderPdf: { file: async () => Buffer.from('%PDF-1.4 stub'), html: async () => Buffer.from('%PDF-1.4 stub') },
      ffmpegPath: () => 'ffmpeg-not-used-in-tests'
    }
    const run = async (request: Parameters<typeof prepareJob>[0]) => {
      const prepared = await prepareJob(request, deps)
      let id = ''
      const finished = new Promise<void>((resolve) => {
        id = jobs.start(prepared.kind, prepared.title, prepared.total, prepared.runner)
        done.set(id, resolve)
      })
      await finished
      return finishedJobs.find((j) => j.id === id) as FinishedJob
    }
    return { registry, updates, run, deps }
  }

  it('refuses to start jobs on paths that were not granted', async () => {
    const { run } = setup()
    const img = await makeImage(join(dir, 'a.png'))
    await expect(run({ kind: 'convert.images', files: [img], format: 'jpeg', quality: 80, lossless: false, keepMetadata: false, outputDir: null })).rejects.toThrow(/not been given access/)
  })

  it('runs a batch conversion end to end with mixed results', async () => {
    const { registry, updates, run } = setup()
    const good = await makeImage(join(dir, 'a.png'))
    const bad = await writeText(join(dir, 'b.png'), 'broken')
    await registry.grantFile(good)
    await registry.grantFile(bad)
    const job = await run({ kind: 'convert.images', files: [good, bad], format: 'webp', quality: 80, lossless: false, keepMetadata: false, outputDir: null })
    expect(job.status).toBe('partial')
    expect(job.results.map((r) => r.status).sort()).toEqual(['failed', 'success'])
    const final = updates[updates.length - 1]
    expect(final.status).toBe('partial')
    expect(updates.flatMap((u) => u.newResults)).toHaveLength(2)
    // Produced outputs become previewable.
    expect(registry.isReadable(join(dir, 'a.webp'))).toBe(true)
  })

  it('merges PDFs and splits by ranges through the PDF task path', async () => {
    const { registry, run } = setup()
    const a = await makePdf(join(dir, 'a.pdf'), 2)
    const b = await makePdf(join(dir, 'b.pdf'), 3)
    await registry.grantFile(a)
    await registry.grantFile(b)
    const merged = await run({ kind: 'pdf.merge', files: [a, b], outputDir: null, outputName: 'merged' })
    expect(merged.status).toBe('success')
    expect(merged.results[0].output).toBe(join(dir, 'merged.pdf'))

    const split = await run({ kind: 'pdf.split', file: b, mode: 'ranges', everyN: 1, ranges: '1, 2-3', outputDir: null })
    expect(split.status).toBe('success')
    expect(split.results.map((r) => r.output)).toEqual([join(dir, 'b_part-01.pdf'), join(dir, 'b_part-02.pdf')])

    const badRange = await run({ kind: 'pdf.split', file: b, mode: 'ranges', everyN: 1, ranges: '9', outputDir: null })
    expect(badRange.status).toBe('failed')
    expect(badRange.error).toMatch(/outside/)
  })

  it('only trashes files reported by a duplicate scan, and records undo for renames', async () => {
    const { registry, run, deps } = setup()
    await writeText(join(dir, 'x', 'one.txt'), 'dup')
    await writeText(join(dir, 'x', 'two.txt'), 'dup')
    const lonely = await writeText(join(dir, 'x', 'lonely.txt'), 'solo')
    await registry.grantDir(join(dir, 'x'))
    await expect(run({ kind: 'duplicates.trash', paths: [lonely], confirmed: true })).rejects.toThrow(/duplicate scan/)
    const scan = await run({ kind: 'duplicates.scan', folders: [join(dir, 'x')], minSize: 1, includeHidden: false, extensions: [] })
    expect(scan.data).toMatchObject({ type: 'duplicates' })
    const trashed: string[] = []
    deps.trash = async (p) => {
      trashed.push(p)
    }
    const trash = await run({ kind: 'duplicates.trash', paths: [join(dir, 'x', 'two.txt')], confirmed: true })
    expect(trash.status).toBe('success')
    expect(trashed).toEqual([join(dir, 'x', 'two.txt')])

    const rename = await run({ kind: 'rename.apply', items: [{ path: lonely, newName: 'renamed.txt' }] })
    expect(rename.undo?.pairs).toHaveLength(1)
    deps.sessionUndo.set(rename.id, { title: rename.title, undo: rename.undo! })
    const undo = await run({ kind: 'history.undo', historyId: rename.id })
    expect(undo.status).toBe('success')
    expect(await readFile(lonely, 'utf8')).toBe('solo')
    await expect(run({ kind: 'history.undo', historyId: rename.id })).rejects.toThrow(/already undone/)
  })
})

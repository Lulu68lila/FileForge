/**
 * Regression tests for findings of the security audit. Each test reproduces an attack a
 * compromised renderer could attempt through the job API.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, stat, symlink } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import * as yazl from 'yazl'
import { AccessRegistry } from '../electron/main/security/accessRegistry'
import { hasShellNamespaceSegment, isDriveRoot } from '../electron/main/security/pathGuard'
import { JobManager, type FinishedJob } from '../electron/main/jobs/jobManager'
import { prepareJob, type RunnerDeps } from '../electron/main/jobs/runners'
import { HistoryStore } from '../electron/main/stores/historyStore'
import { extractZip } from '@services/zipService'
import { applyOrganize } from '@services/organizerService'
import { defaultOrganizerConfig } from '@shared/organizerRules'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { makeTempDir, writeText } from './helpers'

let dir: string
let cleanup: () => Promise<void>

beforeEach(async () => {
  ;({ dir, cleanup } = await makeTempDir())
})
afterEach(async () => cleanup())

async function zipOf(path: string, entries: [string, string][]): Promise<string> {
  const zip = new yazl.ZipFile()
  for (const [name, content] of entries) zip.addBuffer(Buffer.from(content), name)
  zip.end()
  await pipeline(zip.outputStream, createWriteStream(path))
  return path
}

function harness() {
  const registry = new AccessRegistry()
  const done = new Map<string, (job: FinishedJob) => void>()
  const jobs = new JobManager(
    () => undefined,
    (job) => done.get(job.id)?.(job)
  )
  const deps: RunnerDeps = {
    registry,
    settings: () => DEFAULT_SETTINGS,
    history: new HistoryStore(dir),
    runPdf: (async () => {
      throw new Error('not used')
    }) as unknown as RunnerDeps['runPdf'],
    trash: async () => undefined,
    duplicateCandidates: new Set(),
    sessionUndo: new Map(),
      renderPdf: { file: async () => Buffer.from('%PDF-1.4 stub'), html: async () => Buffer.from('%PDF-1.4 stub') },
      ffmpegPath: () => 'ffmpeg-not-used-in-tests'
  }
  const run = async (request: Parameters<typeof prepareJob>[0]) => {
    const prepared = await prepareJob(request, deps)
    return new Promise<FinishedJob>((resolve) => {
      const id = jobs.start(prepared.kind, prepared.title, prepared.total, prepared.runner)
      done.set(id, resolve)
    })
  }
  return { registry, run }
}

describe('audit finding 1: no escalation from one granted file to its folder', () => {
  it('refuses to extract loose files next to a merely-granted file', async () => {
    const { registry, run } = harness()
    const home = join(dir, 'home')
    const granted = await writeText(join(home, 'docs', 'granted.txt'), 'hi')
    await writeText(join(home, 'docs', 'private.txt'), 'secret')
    await registry.grantFile(granted)

    // Step 1 of the chain: create an archive next to the granted file (allowed: new file).
    const created = await run({ kind: 'zip.create', sources: [granted], compressionLevel: 6, outputDir: join(home, 'docs'), outputName: 'x' })
    expect(created.status).toBe('success')
    const archive = join(home, 'docs', 'x.zip')

    // Step 2: extracting loose files into that folder must be refused up front.
    await expect(
      run({ kind: 'zip.extract', archive, outputDir: join(home, 'docs'), createSubfolder: false })
    ).rejects.toThrow(/folder picker/)
    await expect(run({ kind: 'zip.extract', archive, outputDir: null, createSubfolder: false })).rejects.toThrow(/folder picker/)

    // The folder (and anything else in it) is still not readable.
    await expect(registry.assertReadable(join(home, 'docs', 'private.txt'))).rejects.toThrow()
    // ...and the parent folder never becomes writable.
    await expect(registry.assertWritableDir(home)).rejects.toThrow()
  })

  it('extracting into a new sub-folder grants only that new folder', async () => {
    const { registry, run } = harness()
    const docs = join(dir, 'docs')
    await writeText(join(docs, 'private.txt'), 'secret')
    const archive = await zipOf(join(docs, 'a.zip'), [['inner.txt', 'x']])
    await registry.grantFile(archive)

    const job = await run({ kind: 'zip.extract', archive, outputDir: null, createSubfolder: true })
    expect(job.status).toBe('success')
    await expect(registry.assertReadable(join(docs, 'a', 'inner.txt'))).resolves.toBeTruthy()
    await expect(registry.assertReadable(join(docs, 'private.txt'))).rejects.toThrow()
    await expect(registry.assertWritableDir(dir)).rejects.toThrow()
  })

  it('extracting into a user-picked folder grants only the extracted files', async () => {
    const { registry, run } = harness()
    const picked = join(dir, 'picked')
    await mkdir(picked, { recursive: true })
    const archive = await zipOf(join(dir, 'a.zip'), [['inner.txt', 'x']])
    await registry.grantFile(archive)
    await registry.grantDir(picked)

    const job = await run({ kind: 'zip.extract', archive, outputDir: picked, createSubfolder: false })
    expect(job.status).toBe('success')
    expect(await readdir(picked)).toEqual(['inner.txt'])
    expect(registry.isGrantedDirectory(picked)).toBe(true)
    expect(registry.isGrantedDirectory(dir)).toBe(false)
  })
})

describe('audit finding 2: links inside granted folders cannot redirect access', () => {
  it('rejects not-yet-existing paths whose existing ancestor is a junction to elsewhere', async () => {
    const registry = new AccessRegistry()
    const granted = join(dir, 'granted')
    const outside = join(dir, 'outside')
    await mkdir(granted, { recursive: true })
    await mkdir(outside, { recursive: true })
    await symlink(outside, join(granted, 'link'), 'junction')
    await registry.grantDir(granted)
    await expect(registry.assertWritableDir(join(granted, 'link', 'new', 'deeper'))).rejects.toThrow(/resolves outside/)
    await expect(registry.assertWritableDir(join(granted, 'fine', 'new'))).resolves.toBeTruthy()
  })

  it('archive entries are not written through a pre-existing junction', async () => {
    const dest = join(dir, 'dest')
    const outside = join(dir, 'outside')
    await mkdir(dest, { recursive: true })
    await mkdir(outside, { recursive: true })
    await symlink(outside, join(dest, 'sub'), 'junction')
    const archive = await zipOf(join(dir, 'a.zip'), [['sub/evil.txt', 'x']])
    await expect(extractZip(archive, { outputDir: dest, createSubfolder: false, policy: 'rename' })).rejects.toThrow(/link to another location/)
    expect(await readdir(outside)).toEqual([])
  })

  it('organizer does not move files through a junction named like a target folder', async () => {
    const folder = join(dir, 'messy')
    const outside = join(dir, 'outside')
    await mkdir(outside, { recursive: true })
    await writeText(join(folder, 'report.pdf'), 'pdf')
    await symlink(outside, join(folder, 'Documents'), 'junction')
    const outcome = await applyOrganize(folder, defaultOrganizerConfig, [])
    expect(outcome.results[0].status).toBe('failed')
    expect(await readdir(outside)).toEqual([])
    expect((await stat(join(folder, 'report.pdf'))).isFile()).toBe(true)
  })
})

describe('duplicate finder at scale', () => {
  it('accepts very large Recycle Bin batches (well above 20,000 files)', async () => {
    const { jobRequestSchema } = await import('@shared/schemas')
    const paths = Array.from({ length: 60_000 }, (_, i) => `C:\\scan\\copy-${i}.jpg`)
    expect(jobRequestSchema.safeParse({ kind: 'duplicates.trash', paths, confirmed: true }).success).toBe(true)
  })

  it('moves many duplicates to the Recycle Bin in parallel', async () => {
    const { registry, run } = harness()
    const folder = join(dir, 'many')
    for (let i = 0; i < 40; i++) await writeText(join(folder, `copy-${i}.txt`), 'same content')
    await registry.grantDir(folder)
    const scan = await run({ kind: 'duplicates.scan', folders: [folder], minSize: 1, includeHidden: false, extensions: [] })
    expect(scan.status).toBe('success')
    const copies = (await readdir(folder)).filter((n) => n !== 'copy-0.txt').map((n) => join(folder, n))
    const job = await run({ kind: 'duplicates.trash', paths: copies, confirmed: true })
    expect(job.status).toBe('success')
    expect(job.results).toHaveLength(39)
  })
})

describe('audit findings 4-5: path helpers', () => {
  it('detects drive roots and shell-namespace folder names', () => {
    expect(isDriveRoot('C:\\')).toBe(true)
    expect(isDriveRoot('d:')).toBe(true)
    expect(isDriveRoot('C:\\Users')).toBe(false)
    expect(hasShellNamespaceSegment('C:\\x\\Folder.{645FF040-5081-101B-9F08-00AA002F954E}')).toBe(true)
    expect(hasShellNamespaceSegment('C:\\x\\Normal folder\\a.b')).toBe(false)
  })
})

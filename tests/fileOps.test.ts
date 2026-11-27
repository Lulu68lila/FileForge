import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { readFile, stat } from 'node:fs/promises'
import { findDuplicates, hashFile } from '@services/duplicateService'
import { applyRenames, undoPairs } from '@services/renameService'
import { analyzeFolder, applyOrganize, undoOrganize } from '@services/organizerService'
import { defaultOrganizerConfig } from '@shared/organizerRules'
import { listFiles, makeTempDir, writeText } from './helpers'

let dir: string
let cleanup: () => Promise<void>

beforeEach(async () => {
  ;({ dir, cleanup } = await makeTempDir())
})
afterEach(async () => cleanup())

describe('duplicate finder', () => {
  it('finds exact duplicates across nested folders using SHA-256', async () => {
    const big = Buffer.alloc(200 * 1024, 1)
    await writeText(join(dir, 'a', 'one.bin'), big)
    await writeText(join(dir, 'a', 'deep', 'copy.bin'), big)
    await writeText(join(dir, 'b', 'copy2.bin'), big)
    // Same size, same first 64 KiB, different tail: must NOT be reported.
    const almost = Buffer.from(big)
    almost[almost.length - 1] = 2
    await writeText(join(dir, 'b', 'almost.bin'), almost)
    await writeText(join(dir, 'small1.txt'), 'same text')
    await writeText(join(dir, 'small2.txt'), 'same text')
    await writeText(join(dir, 'unique.txt'), 'unique!!!')
    await writeText(join(dir, 'empty1.txt'), '')
    await writeText(join(dir, 'empty2.txt'), '')

    const result = await findDuplicates([dir, join(dir, 'a')], { minSize: 1, includeHidden: false, extensions: [] })
    expect(result.groups).toHaveLength(2)
    expect(result.groups[0].files).toHaveLength(3) // biggest waste first
    expect(result.groups[0].size).toBe(big.length)
    expect(result.groups[1].files.map((f) => f.path).sort()).toEqual([join(dir, 'small1.txt'), join(dir, 'small2.txt')])
    expect(result.wastedBytes).toBe(big.length * 2 + 9)
    expect(result.filesScanned).toBe(7) // overlapping folder not double counted, empty files skipped
    expect(result.groups[0].hash).toBe(await hashFile(join(dir, 'a', 'one.bin')))
  })

  it('filters by extension and minimum size', async () => {
    await writeText(join(dir, 'a.jpg'), 'xx')
    await writeText(join(dir, 'b.jpg'), 'xx')
    await writeText(join(dir, 'a.txt'), 'xx')
    const onlyJpg = await findDuplicates([dir], { minSize: 1, includeHidden: false, extensions: ['.JPG'] })
    expect(onlyJpg.groups[0].files).toHaveLength(2)
    const tooSmall = await findDuplicates([dir], { minSize: 10, includeHidden: false, extensions: [] })
    expect(tooSmall.groups).toHaveLength(0)
  })

  it('can be cancelled', async () => {
    await writeText(join(dir, 'a.txt'), 'x')
    const controller = new AbortController()
    controller.abort()
    await expect(findDuplicates([dir], { minSize: 1, includeHidden: false, extensions: [], signal: controller.signal })).rejects.toThrow(/cancel/i)
  })
})

describe('batch renamer', () => {
  it('renames, handles swaps and case-only changes, and undoes', async () => {
    const a = await writeText(join(dir, 'a.txt'), 'A')
    const b = await writeText(join(dir, 'b.txt'), 'B')
    const c = await writeText(join(dir, 'c.txt'), 'C')
    const outcome = await applyRenames([
      { path: a, newName: 'b.txt' },
      { path: b, newName: 'a.txt' },
      { path: c, newName: 'C.txt' }
    ])
    expect(outcome.results.every((r) => r.status === 'success')).toBe(true)
    expect(await readFile(join(dir, 'b.txt'), 'utf8')).toBe('A')
    expect(await readFile(join(dir, 'a.txt'), 'utf8')).toBe('B')
    expect(await listFiles(dir)).toEqual(['C.txt', 'a.txt', 'b.txt'])

    const undone = await undoPairs(outcome.pairs)
    expect(undone.every((r) => r.status === 'success')).toBe(true)
    expect(await readFile(join(dir, 'a.txt'), 'utf8')).toBe('A')
    expect(await listFiles(dir)).toEqual(['a.txt', 'b.txt', 'c.txt'])
  })

  it('refuses to overwrite existing files and invalid names', async () => {
    const a = await writeText(join(dir, 'a.txt'), 'A')
    await writeText(join(dir, 'taken.txt'), 'T')
    const outcome = await applyRenames([
      { path: a, newName: 'taken.txt' },
      { path: a, newName: 'bad:name.txt' }
    ])
    expect(outcome.results.map((r) => r.status)).toEqual(['failed', 'failed'])
    expect(await readFile(join(dir, 'taken.txt'), 'utf8')).toBe('T')
    expect(await readFile(a, 'utf8')).toBe('A')
    expect((await listFiles(dir)).some((f) => f.startsWith('.ffren'))).toBe(false)
  })

  it('reports files that disappeared', async () => {
    const outcome = await applyRenames([{ path: join(dir, 'ghost.txt'), newName: 'x.txt' }])
    expect(outcome.results[0]).toMatchObject({ status: 'failed', error: 'The file no longer exists' })
  })
})

describe('file organizer', () => {
  it('previews, applies without overwriting, and undoes', async () => {
    await writeText(join(dir, 'photo.jpg'), 'img')
    await writeText(join(dir, 'report.pdf'), 'pdf')
    await writeText(join(dir, 'song.mp3'), 'mp3')
    await writeText(join(dir, 'weird.zzz'), '???')
    await writeText(join(dir, '.hidden'), 'h')
    await writeText(join(dir, 'Images', 'photo.jpg'), 'already there')
    await writeText(join(dir, 'sub', 'nested.jpg'), 'stays')

    const plan = await analyzeFolder(dir, defaultOrganizerConfig)
    expect(plan.moves.map((m) => `${m.name}->${m.targetFolder}/${m.finalName}`).sort()).toEqual([
      'photo.jpg->Images/photo (2).jpg',
      'report.pdf->Documents/report.pdf',
      'song.mp3->Audio/song.mp3',
      'weird.zzz->Other/weird.zzz'
    ])

    const outcome = await applyOrganize(dir, defaultOrganizerConfig, [join(dir, 'song.mp3')])
    expect(outcome.results.filter((r) => r.status === 'success')).toHaveLength(3)
    expect(await readFile(join(dir, 'Images', 'photo.jpg'), 'utf8')).toBe('already there')
    expect(await readFile(join(dir, 'Images', 'photo (2).jpg'), 'utf8')).toBe('img')
    expect(await stat(join(dir, 'song.mp3'))).toBeTruthy()
    expect(await stat(join(dir, 'sub', 'nested.jpg'))).toBeTruthy()

    await undoOrganize(outcome.pairs)
    expect(await listFiles(dir)).toEqual(['.hidden', 'Images', 'photo.jpg', 'report.pdf', 'song.mp3', 'sub', 'weird.zzz'])
    expect(await listFiles(join(dir, 'Images'))).toEqual(['photo.jpg'])
  })

  it('organizes by date into nested folders', async () => {
    await writeText(join(dir, 'a.txt'), 'a')
    const plan = await analyzeFolder(dir, { ...defaultOrganizerConfig, mode: 'modified', dateFormat: 'YYYY/MM' })
    expect(plan.moves[0].targetFolder).toMatch(/^\d{4}\/\d{2}$/)
    const outcome = await applyOrganize(dir, { ...defaultOrganizerConfig, mode: 'modified', dateFormat: 'YYYY/MM' }, [])
    expect(outcome.pairs).toHaveLength(1)
    await undoOrganize(outcome.pairs)
    expect(await listFiles(dir)).toEqual(['a.txt'])
  })
})

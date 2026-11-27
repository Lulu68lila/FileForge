import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { readFile, stat, writeFile } from 'node:fs/promises'
import * as yazl from 'yazl'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { createZip, extractZip, inspectZip, safeEntryTarget } from '@services/zipService'
import { listFiles, makeTempDir, writeText } from './helpers'

let dir: string
let cleanup: () => Promise<void>

beforeEach(async () => {
  ;({ dir, cleanup } = await makeTempDir())
})
afterEach(async () => cleanup())

async function rawZip(path: string, entries: [string, string][]): Promise<string> {
  const zip = new yazl.ZipFile()
  for (const [name, content] of entries) zip.addBuffer(Buffer.from(content), name)
  zip.end()
  await pipeline(zip.outputStream, createWriteStream(path))
  return path
}

describe('zip service', () => {
  it('creates an archive from files and folders and reports sizes', async () => {
    const a = await writeText(join(dir, 'src', 'a.txt'), 'hello '.repeat(2000))
    await writeText(join(dir, 'src', 'folder', 'b.txt'), 'world '.repeat(2000))
    await writeText(join(dir, 'src', 'folder', 'deep', 'c.txt'), 'deep')
    const progress: number[] = []
    const result = await createZip([a, join(dir, 'src', 'folder')], {
      outputDir: join(dir, 'out'),
      outputName: 'bundle',
      compressionLevel: 9,
      policy: 'rename',
      onProgress: (p) => progress.push(p.fraction ?? 0)
    })
    expect(result).not.toBeNull()
    expect(result?.archive).toBe(join(dir, 'out', 'bundle.zip'))
    expect(result?.files).toBe(3)
    expect(result?.originalSize).toBe(12000 + 12000 + 4)
    expect(result!.compressedSize).toBeLessThan(result!.originalSize)

    const inspection = await inspectZip(result!.archive)
    expect(inspection.entries.map((e) => e.name).sort()).toEqual(['a.txt', 'folder/b.txt', 'folder/deep/c.txt'])
    expect(inspection.totalUncompressed).toBe(24004)
  })

  it('never overwrites an existing archive', async () => {
    const a = await writeText(join(dir, 'a.txt'), 'x')
    await writeText(join(dir, 'a.zip'), 'existing')
    const result = await createZip([a], { outputDir: dir, outputName: 'a.zip', compressionLevel: 6, policy: 'rename' })
    expect(result?.archive).toBe(join(dir, 'a (2).zip'))
    expect(await readFile(join(dir, 'a.zip'), 'utf8')).toBe('existing')
    const skipped = await createZip([a], { outputDir: dir, outputName: 'a', compressionLevel: 6, policy: 'skip' })
    expect(skipped).toBeNull()
  })

  it('extracts into a new subfolder and renames instead of overwriting', async () => {
    const zip = await rawZip(join(dir, 'arch.zip'), [
      ['one.txt', '1'],
      ['sub/two.txt', '22']
    ])
    const first = await extractZip(zip, { outputDir: dir, createSubfolder: true, policy: 'rename' })
    expect(first.destination).toBe(join(dir, 'arch'))
    expect(first.files).toBe(2)
    expect(await readFile(join(dir, 'arch', 'sub', 'two.txt'), 'utf8')).toBe('22')

    const second = await extractZip(zip, { outputDir: dir, createSubfolder: true, policy: 'rename' })
    expect(second.destination).toBe(join(dir, 'arch (2)'))

    const inPlace = await extractZip(zip, { outputDir: join(dir, 'arch'), createSubfolder: false, policy: 'rename' })
    expect(inPlace.renamed).toBe(2)
    expect(await listFiles(join(dir, 'arch'))).toEqual(['one (2).txt', 'one.txt', 'sub'])
    const skipping = await extractZip(zip, { outputDir: join(dir, 'arch'), createSubfolder: false, policy: 'skip' })
    expect(skipping).toMatchObject({ files: 0, skipped: 2 })
  })

  it('rejects path traversal ("zip slip") entries without writing outside', async () => {
    const path = await rawZip(join(dir, 'evil.zip'), [['xx/evil.txt', 'pwned']])
    // Patch the stored name (local header + central directory) to "../evil.txt".
    const bytes = await readFile(path)
    const patched = Buffer.from(bytes.toString('latin1').split('xx/evil.txt').join('../evil.txt'), 'latin1')
    await writeFile(path, patched)
    const target = join(dir, 'target')
    await expect(extractZip(path, { outputDir: target, createSubfolder: false, policy: 'rename' })).rejects.toThrow()
    await expect(stat(join(dir, 'evil.txt'))).rejects.toThrow()
  })

  it('validates entry targets', () => {
    expect(safeEntryTarget('C:\\out', 'a/b.txt')).toBe(join('C:\\out', 'a', 'b.txt'))
    expect(() => safeEntryTarget('C:\\out', '../x.txt')).toThrow(/unsafe/)
    expect(() => safeEntryTarget('C:\\out', 'a/../../x.txt')).toThrow(/unsafe/)
  })

  it('reports invalid archives', async () => {
    await writeText(join(dir, 'fake.zip'), 'not a zip at all')
    await writeText(join(dir, 'empty.zip'), '')
    await expect(inspectZip(join(dir, 'fake.zip'))).rejects.toThrow(/not a valid ZIP/)
    await expect(inspectZip(join(dir, 'empty.zip'))).rejects.toThrow(/not a valid ZIP/)
  })

  it('cancels creation and leaves no partial archive', async () => {
    const big = await writeText(join(dir, 'big.bin'), Buffer.alloc(8 * 1024 * 1024, 7))
    const controller = new AbortController()
    const promise = createZip([big], {
      outputDir: join(dir, 'out'),
      outputName: 'big',
      compressionLevel: 9,
      policy: 'rename',
      signal: controller.signal,
      onProgress: () => controller.abort()
    })
    await expect(promise).rejects.toThrow(/cancel/i)
    expect(await listFiles(join(dir, 'out'))).toEqual([])
  })
})

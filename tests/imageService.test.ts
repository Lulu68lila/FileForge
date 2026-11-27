import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { stat, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { defaultImageOps, type ImageOps } from '@shared/schemas'
import { processImage, readImageMetadata, renderPreview, toEmbeddable } from '@services/imageService'
import { listFiles, makeImage, makeTempDir } from './helpers'

let dir: string
let cleanup: () => Promise<void>

beforeEach(async () => {
  ;({ dir, cleanup } = await makeTempDir())
})
afterEach(async () => cleanup())

const ops = (patch: Partial<ImageOps>): ImageOps => ({ ...defaultImageOps, ...patch })
const base = { outputDir: null, policy: 'rename' as const, suffix: '' }

describe('image conversion', () => {
  const cases: [('png' | 'jpeg' | 'webp' | 'tiff'), ImageOps['format'], string, string][] = [
    ['png', 'jpeg', 'a.png', 'a.jpg'],
    ['jpeg', 'png', 'a.jpg', 'a.png'],
    ['png', 'webp', 'a.png', 'a.webp'],
    ['jpeg', 'webp', 'a.jpg', 'a.webp'],
    ['webp', 'png', 'a.webp', 'a.png'],
    ['webp', 'jpeg', 'a.webp', 'a.jpg'],
    ['tiff', 'png', 'a.tiff', 'a.png'],
    ['tiff', 'jpeg', 'a.tiff', 'a.jpg']
  ]

  for (const [from, to, input, output] of cases) {
    it(`converts ${from.toUpperCase()} to ${String(to).toUpperCase()}`, async () => {
      const src = await makeImage(join(dir, input), { format: from })
      const result = await processImage(src, ops({ format: to }), base)
      expect(result.status).toBe('success')
      expect(result.output).toBe(join(dir, output))
      const meta = await sharp(result.output as string).metadata()
      expect(meta.format).toBe(to === 'jpeg' ? 'jpeg' : to)
      expect(meta.width).toBe(120)
      expect(result.outputSize).toBe((await stat(result.output as string)).size)
    })
  }

  it('flattens transparency onto white when converting to JPEG', async () => {
    const src = await makeImage(join(dir, 'alpha.png'), { alpha: true })
    const result = await processImage(src, ops({ format: 'jpeg' }), base)
    const { data } = await sharp(result.output as string).raw().toBuffer({ resolveWithObject: true })
    // Right half was semi-transparent blue-ish; blended with white it must be light, not dark.
    const idx = (10 * 120 + 110) * 3
    expect(data[idx + 2]).toBeGreaterThan(150)
  })

  it('never overwrites: picks a numbered name, or skips by policy', async () => {
    const src = await makeImage(join(dir, 'a.png'))
    await writeFile(join(dir, 'a.jpg'), 'existing')
    const renamed = await processImage(src, ops({ format: 'jpeg' }), base)
    expect(renamed.output).toBe(join(dir, 'a (2).jpg'))
    const skipped = await processImage(src, ops({ format: 'jpeg' }), { ...base, policy: 'skip' })
    expect(skipped.status).toBe('skipped')
    expect((await stat(join(dir, 'a.jpg'))).size).toBe(8)
    // No temp files left behind.
    expect((await listFiles(dir)).filter((f) => f.endsWith('.ffpart'))).toEqual([])
  })

  it('writes to an explicit output directory, creating it', async () => {
    const src = await makeImage(join(dir, 'a.png'))
    const out = join(dir, 'nested', 'out')
    const result = await processImage(src, ops({ format: 'webp' }), { ...base, outputDir: out })
    expect(result.output).toBe(join(out, 'a.webp'))
  })

  it('reports empty, corrupt and missing files as failures without throwing', async () => {
    await writeFile(join(dir, 'empty.png'), '')
    await writeFile(join(dir, 'bad.jpg'), 'definitely not a jpeg')
    const empty = await processImage(join(dir, 'empty.png'), ops({ format: 'png' }), base)
    const bad = await processImage(join(dir, 'bad.jpg'), ops({ format: 'png' }), base)
    const missing = await processImage(join(dir, 'nope.png'), ops({ format: 'png' }), base)
    expect(empty).toMatchObject({ status: 'failed', error: 'File is empty' })
    expect(bad.status).toBe('failed')
    expect(bad.error).toMatch(/supported image|damaged/i)
    expect(missing).toMatchObject({ status: 'failed', error: 'File or folder not found' })
    expect(await listFiles(dir)).toEqual(['bad.jpg', 'empty.png'])
  })

  it('stops when cancelled', async () => {
    const src = await makeImage(join(dir, 'a.png'))
    const controller = new AbortController()
    controller.abort()
    await expect(processImage(src, ops({ format: 'jpeg' }), { ...base, signal: controller.signal })).rejects.toThrow(/cancelled/i)
  })
})

describe('image tools', () => {
  it('resizes by percent and to fit a box without enlarging', async () => {
    const src = await makeImage(join(dir, 'a.png'), { width: 200, height: 100 })
    const half = await processImage(src, ops({ resize: { ...defaultImageOps.resize, mode: 'percent', percent: 50 } }), { ...base, suffix: '-half' })
    expect(await sharp(half.output as string).metadata()).toMatchObject({ width: 100, height: 50 })
    const fit = await processImage(src, ops({ resize: { ...defaultImageOps.resize, mode: 'fit', width: 80, height: 80 } }), { ...base, suffix: '-fit' })
    expect(await sharp(fit.output as string).metadata()).toMatchObject({ width: 80, height: 40 })
    const noEnlarge = await processImage(src, ops({ resize: { ...defaultImageOps.resize, mode: 'fit', width: 1000, height: null } }), { ...base, suffix: '-big' })
    expect((await sharp(noEnlarge.output as string).metadata()).width).toBe(200)
  })

  it('crops with a normalized rectangle and rotates', async () => {
    const src = await makeImage(join(dir, 'a.png'), { width: 200, height: 100 })
    const cropped = await processImage(src, ops({ crop: { left: 0.5, top: 0, width: 0.5, height: 0.5 } }), { ...base, suffix: '-crop' })
    expect(await sharp(cropped.output as string).metadata()).toMatchObject({ width: 100, height: 50 })
    const rotated = await processImage(src, ops({ rotate: { angle: 90, flipH: false, flipV: false } }), { ...base, suffix: '-rot' })
    expect(await sharp(rotated.output as string).metadata()).toMatchObject({ width: 100, height: 200 })
    const both = await processImage(
      src,
      ops({ crop: { left: 0, top: 0, width: 0.5, height: 1 }, rotate: { angle: 270, flipH: true, flipV: false }, resize: { ...defaultImageOps.resize, mode: 'percent', percent: 50 } }),
      { ...base, suffix: '-all' }
    )
    expect(await sharp(both.output as string).metadata()).toMatchObject({ width: 50, height: 50 })
  })

  it('compresses: lower quality yields a smaller file', async () => {
    const src = await makeImage(join(dir, 'photo.jpg'), { width: 400, height: 300, format: 'jpeg', noise: true })
    const high = await processImage(src, ops({ quality: 95 }), { ...base, suffix: '-q95' })
    const low = await processImage(src, ops({ quality: 40 }), { ...base, suffix: '-q40' })
    expect(low.outputSize as number).toBeLessThan(high.outputSize as number)
  })

  it('strips metadata by default and keeps it on request', async () => {
    const src = join(dir, 'exif.jpg')
    await sharp({ create: { width: 50, height: 50, channels: 3, background: '#336699' } })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Make: 'TestCam', Model: 'X1' } } })
      .toFile(src)
    const meta = await readImageMetadata(src)
    expect(meta.exif?.['Camera make']).toBe('TestCam')
    const stripped = await processImage(src, ops({}), { ...base, suffix: '-s' })
    expect((await sharp(stripped.output as string).metadata()).exif).toBeUndefined()
    const kept = await processImage(src, ops({ keepMetadata: true }), { ...base, suffix: '-k' })
    expect((await sharp(kept.output as string).metadata()).exif).toBeDefined()
  })

  it('renders previews and embeddable images', async () => {
    const src = await makeImage(join(dir, 'a.tiff'), { format: 'tiff' })
    const preview = await renderPreview(src, ops({ format: 'tiff' }), dir, 'p1')
    expect(preview.path.endsWith('.display.png')).toBe(true)
    expect(preview.size).toBeGreaterThan(0)
    const embeddable = await toEmbeddable(await makeImage(join(dir, 'b.png'), { alpha: true }))
    expect(embeddable.kind).toBe('png')
    const jpg = await toEmbeddable(await makeImage(join(dir, 'c.webp'), { format: 'webp' }))
    expect(jpg.kind).toBe('jpg')
  })
})

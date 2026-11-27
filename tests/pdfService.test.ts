import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import {
  PdfEncryptedError,
  PdfInvalidError,
  buildFromPlan,
  getPdfInfo,
  imagesToPdf,
  mergePdfs,
  optimizePdf,
  splitPdf
} from '@services/pdfService'
import { runPdfTaskInProcess } from '../electron/main/workers/pdfTasks'
import { makeImage, makePdf, makeTempDir } from './helpers'

let dir: string
let cleanup: () => Promise<void>

beforeEach(async () => {
  ;({ dir, cleanup } = await makeTempDir())
})
afterEach(async () => cleanup())

async function widths(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes)
  return doc.getPages().map((p) => Math.round(p.getWidth()))
}

/** Builds a PDF that declares encryption in its trailer (pdf-lib then refuses it). */
async function makeEncryptedPdf(path: string): Promise<string> {
  const doc = await PDFDocument.create()
  doc.addPage([200, 200])
  const bytes = Buffer.from(await doc.save({ useObjectStreams: false }))
  const text = bytes.toString('latin1').replace('trailer\n<<', 'trailer\n<<\n/Encrypt 1 0 R')
  await writeFile(path, Buffer.from(text, 'latin1'))
  return path
}

describe('pdf service', () => {
  it('reads document information', async () => {
    const path = await makePdf(join(dir, 'a.pdf'), 3, { title: 'Quarterly' })
    const info = await getPdfInfo(await readFile(path), path)
    expect(info).toMatchObject({ pageCount: 3, encrypted: false, title: 'Quarterly', version: '1.7' })
    expect(info.pages.map((p) => p.width)).toEqual([301, 302, 303])
  })

  it('merges documents in order', async () => {
    const a = await readFile(await makePdf(join(dir, 'a.pdf'), 2))
    const b = await readFile(await makePdf(join(dir, 'b.pdf'), 1))
    const merged = await mergePdfs([a, b])
    expect(await widths(merged)).toEqual([301, 302, 301])
    await expect(mergePdfs([a])).rejects.toThrow(/at least two/)
  })

  it('splits into groups', async () => {
    const src = await readFile(await makePdf(join(dir, 'a.pdf'), 5))
    const parts = await splitPdf(src, [[0, 1], [2], [3, 4]])
    expect(parts).toHaveLength(3)
    expect(await widths(parts[0])).toEqual([301, 302])
    expect(await widths(parts[2])).toEqual([304, 305])
    await expect(splitPdf(src, [[9]])).rejects.toThrow(/does not exist/)
  })

  it('reorders, rotates, deletes and extracts pages via a plan', async () => {
    const src = await readFile(await makePdf(join(dir, 'a.pdf'), 4))
    const out = await buildFromPlan(src, [
      { index: 3, rotation: 90 },
      { index: 0, rotation: 0 },
      { index: 2, rotation: 180 }
    ])
    const doc = await PDFDocument.load(out)
    expect(doc.getPages().map((p) => Math.round(p.getWidth()))).toEqual([304, 301, 303])
    expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([90, 0, 180])
    await expect(buildFromPlan(src, [])).rejects.toThrow(/no pages/)
  })

  it('optimizes without losing pages', async () => {
    const src = await readFile(await makePdf(join(dir, 'a.pdf'), 6, { objectStreams: false }))
    const out = await optimizePdf(src)
    expect(await widths(out)).toHaveLength(6)
    expect(out.length).toBeLessThan(src.length)
  })

  it('creates a PDF from images', async () => {
    const png = await readFile(await makeImage(join(dir, 'a.png'), { width: 200, height: 100 }))
    const out = await imagesToPdf([{ bytes: png, kind: 'png', width: 200, height: 100 }], { pageSize: 'a4', margin: 36 })
    const doc = await PDFDocument.load(out)
    expect(doc.getPageCount()).toBe(1)
    // Landscape image -> landscape A4.
    expect(Math.round(doc.getPage(0).getWidth())).toBe(842)
  })

  it('rejects encrypted, empty, and non-PDF input with clear errors', async () => {
    const encrypted = await readFile(await makeEncryptedPdf(join(dir, 'enc.pdf')))
    await expect(buildFromPlan(encrypted, [{ index: 0, rotation: 0 }])).rejects.toBeInstanceOf(PdfEncryptedError)
    const info = await getPdfInfo(encrypted, 'enc.pdf')
    expect(info.encrypted).toBe(true)
    await expect(optimizePdf(new Uint8Array())).rejects.toBeInstanceOf(PdfInvalidError)
    await expect(optimizePdf(Buffer.from('hello world'))).rejects.toBeInstanceOf(PdfInvalidError)
    const truncated = (await readFile(await makePdf(join(dir, 't.pdf'), 2))).subarray(0, 200)
    await expect(optimizePdf(truncated)).rejects.toBeInstanceOf(Error)
  })
})

describe('pdf worker tasks', () => {
  it('runs merge / split / images tasks against files and reports progress', async () => {
    const a = await makePdf(join(dir, 'a.pdf'), 2)
    const b = await makePdf(join(dir, 'b.pdf'), 3)
    const progress: number[] = []
    const merged = (await runPdfTaskInProcess({ op: 'merge', inputs: [a, b], output: join(dir, 'm.pdf') }, (m) => {
      if (m.type === 'progress') progress.push(m.done)
    })) as { size: number }
    expect(merged.size).toBeGreaterThan(0)
    expect(progress).toEqual([1, 2])
    expect((await PDFDocument.load(await readFile(join(dir, 'm.pdf')))).getPageCount()).toBe(5)

    const split = (await runPdfTaskInProcess({ op: 'split', input: b, groups: [[0], [1, 2]], outputs: [join(dir, 's1.pdf'), join(dir, 's2.pdf')] })) as { sizes: number[] }
    expect(split.sizes).toHaveLength(2)

    const img = await makeImage(join(dir, 'i.jpg'), { format: 'jpeg' })
    await writeFile(join(dir, 'broken.png'), 'nope')
    const images = (await runPdfTaskInProcess({
      op: 'imagesToPdf',
      inputs: [img, join(dir, 'broken.png')],
      options: { pageSize: 'image', margin: 0 },
      output: join(dir, 'imgs.pdf')
    })) as { size: number; failed: { path: string }[] }
    expect(images.failed.map((f) => f.path)).toEqual([join(dir, 'broken.png')])
    expect((await PDFDocument.load(await readFile(join(dir, 'imgs.pdf')))).getPageCount()).toBe(1)
  })
})

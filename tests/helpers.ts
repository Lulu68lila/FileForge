import { mkdtemp, rm, writeFile, mkdir, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import sharp from 'sharp'
import { PDFDocument, StandardFonts } from 'pdf-lib'

/** Creates an isolated temp directory and returns it with a cleanup function. */
export async function makeTempDir(prefix = 'fileforge-test-'): Promise<{ dir: string; cleanup: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) }
}

export async function writeText(path: string, content: string | Buffer): Promise<string> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content)
  return path
}

export async function makeImage(
  path: string,
  options: { width?: number; height?: number; format?: 'png' | 'jpeg' | 'webp' | 'tiff' | 'gif'; alpha?: boolean; noise?: boolean } = {}
): Promise<string> {
  const width = options.width ?? 120
  const height = options.height ?? 80
  const channels = options.alpha ? 4 : 3
  // Deterministic gradient (optionally noisy) so compression results are meaningful.
  const data = Buffer.alloc(width * height * channels)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels
      const n = options.noise ? ((x * 7919 + y * 104729) % 37) : 0
      data[i] = (x * 255) / width + n
      data[i + 1] = (y * 255) / height
      data[i + 2] = 128 + n
      if (channels === 4) data[i + 3] = x < width / 2 ? 255 : 120
    }
  }
  await mkdir(dirname(path), { recursive: true })
  let pipeline = sharp(data, { raw: { width, height, channels } })
  const format = options.format ?? 'png'
  pipeline =
    format === 'jpeg'
      ? pipeline.jpeg({ quality: 95 })
      : format === 'webp'
        ? pipeline.webp({ quality: 95 })
        : format === 'tiff'
          ? pipeline.tiff()
          : format === 'gif'
            ? pipeline.gif()
            : pipeline.png()
  await pipeline.toFile(path)
  return path
}

/** Writes a PDF whose page N contains the text "Page N" and has width 300 + N. */
export async function makePdf(path: string, pages: number, options: { title?: string; objectStreams?: boolean } = {}): Promise<string> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([300 + i, 400])
    page.drawText(`Page ${i}`, { x: 40, y: 200, size: 24, font })
  }
  if (options.title) doc.setTitle(options.title)
  const bytes = await doc.save({ useObjectStreams: options.objectStreams ?? true })
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, bytes)
  return path
}

export async function listFiles(dir: string): Promise<string[]> {
  return (await readdir(dir)).sort()
}

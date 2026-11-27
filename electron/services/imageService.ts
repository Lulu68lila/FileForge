/**
 * Image processing built on sharp (libvips). sharp works asynchronously on the libuv
 * thread pool, so none of this blocks the Electron main thread.
 */
import { stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import sharp, { type Sharp } from 'sharp'

type Metadata = Awaited<ReturnType<Sharp['metadata']>>
import exifReader from 'exif-reader'
import type { ConflictPolicy, ImageFormat, ImageOps } from '@shared/schemas'
import type { ImageMetadata, ImagePreview, ItemResult } from '@shared/types'
import { splitName } from '@shared/fileName'
import { describeFsError, throwIfCancelled, writeOutput } from './fsUtils'

// sharp keeps decoded files in a cache that holds Windows file handles open,
// which would block later renames / recycle-bin moves of the same files.
sharp.cache(false)

const EXTENSION_BY_FORMAT: Record<ImageFormat, string> = {
  png: '.png',
  jpeg: '.jpg',
  webp: '.webp',
  avif: '.avif',
  tiff: '.tiff',
  gif: '.gif'
}

const FORMAT_BY_SHARP: Record<string, ImageFormat> = {
  png: 'png',
  jpeg: 'jpeg',
  jpg: 'jpeg',
  webp: 'webp',
  heif: 'avif',
  avif: 'avif',
  tiff: 'tiff',
  gif: 'gif'
}

export class UnsupportedImageError extends Error {}

export function extensionForFormat(format: ImageFormat): string {
  return EXTENSION_BY_FORMAT[format]
}

/** Opens an input with conservative limits so malformed/huge files fail cleanly. */
function openImage(input: string | Buffer, animated = false): Sharp {
  return sharp(input, { failOn: 'error', limitInputPixels: 268_402_689, animated, sequentialRead: true })
}

async function readSourceFormat(path: string): Promise<{ format: ImageFormat; meta: Metadata }> {
  let meta: Metadata
  try {
    meta = await openImage(path).metadata()
  } catch (error) {
    throw new UnsupportedImageError(imageErrorMessage(error))
  }
  const format = meta.format ? FORMAT_BY_SHARP[meta.format] : undefined
  if (!format) throw new UnsupportedImageError(`Unsupported image format${meta.format ? ` (${meta.format})` : ''}`)
  return { format, meta }
}

function imageErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/unsupported image format|Input file contains unsupported/i.test(message)) {
    return 'Not a supported image (or the file is damaged)'
  }
  if (/pixel limit/i.test(message)) return 'Image is too large to process safely'
  if (/premature end|truncated|corrupt|VipsJpeg|bad seek|Invalid/i.test(message)) return 'The image file is damaged or incomplete'
  if ((error as NodeJS.ErrnoException)?.code) return describeFsError(error)
  return message
}

function orientedSize(meta: Metadata, autoOrient: boolean): { width: number; height: number } {
  const width = meta.width ?? 0
  const height = meta.pageHeight && meta.pages && meta.pages > 1 ? meta.pageHeight : (meta.height ?? 0)
  const swap = autoOrient && meta.orientation !== undefined && meta.orientation >= 5 && meta.orientation <= 8
  return swap ? { width: height, height: width } : { width, height }
}

/**
 * Builds the sharp pipeline. Calls are ordered deliberately: auto-orient, crop
 * (in oriented coordinates), rotate/flip, then resize, then encode.
 */
export function buildPipeline(input: string, meta: Metadata, ops: ImageOps, target: ImageFormat): Sharp {
  // Keep animation frames when both formats support animation and no geometry change
  // that libvips cannot apply per-frame is requested.
  const animated =
    (meta.pages ?? 1) > 1 && (target === 'gif' || target === 'webp') && !ops.crop && ops.rotate.angle === 0
  let pipeline = openImage(input, animated)
  if (ops.autoOrient && !animated) pipeline = pipeline.autoOrient()

  let { width, height } = orientedSize(meta, ops.autoOrient)

  if (ops.crop) {
    const left = Math.min(width - 1, Math.max(0, Math.round(ops.crop.left * width)))
    const top = Math.min(height - 1, Math.max(0, Math.round(ops.crop.top * height)))
    const cropWidth = Math.max(1, Math.min(width - left, Math.round(ops.crop.width * width)))
    const cropHeight = Math.max(1, Math.min(height - top, Math.round(ops.crop.height * height)))
    pipeline = pipeline.extract({ left, top, width: cropWidth, height: cropHeight })
    width = cropWidth
    height = cropHeight
  }

  if (ops.rotate.angle !== 0) {
    pipeline = pipeline.rotate(ops.rotate.angle)
    if (ops.rotate.angle !== 180) [width, height] = [height, width]
  }
  if (ops.rotate.flipV) pipeline = pipeline.flip()
  if (ops.rotate.flipH) pipeline = pipeline.flop()

  const r = ops.resize
  if (r.mode === 'percent' && r.percent !== 100) {
    const factor = r.percent / 100
    const w = Math.max(1, Math.round(width * factor))
    const h = Math.max(1, Math.round(height * factor))
    pipeline = pipeline.resize(w, h, { fit: 'fill', withoutEnlargement: r.withoutEnlargement })
  } else if ((r.mode === 'fit' || r.mode === 'cover') && (r.width || r.height)) {
    pipeline = pipeline.resize(r.width ?? undefined, r.height ?? undefined, {
      fit: r.mode === 'fit' ? 'inside' : 'cover',
      withoutEnlargement: r.withoutEnlargement
    })
  }

  if (ops.keepMetadata) pipeline = pipeline.keepMetadata()

  return encode(pipeline, target, ops, meta.hasAlpha ?? false)
}

function encode(pipeline: Sharp, format: ImageFormat, ops: ImageOps, hasAlpha: boolean): Sharp {
  switch (format) {
    case 'jpeg':
      // JPEG has no alpha channel: flatten onto white instead of black.
      return (hasAlpha ? pipeline.flatten({ background: '#ffffff' }) : pipeline).jpeg({
        quality: ops.quality,
        mozjpeg: true
      })
    case 'png':
      return pipeline.png(
        ops.pngPalette
          ? { compressionLevel: 9, palette: true, quality: ops.quality, effort: 7 }
          : { compressionLevel: 9, adaptiveFiltering: true }
      )
    case 'webp':
      return pipeline.webp({ quality: ops.quality, lossless: ops.lossless, effort: 4 })
    case 'avif':
      return pipeline.avif({ quality: ops.quality, lossless: ops.lossless, effort: 4 })
    case 'tiff':
      return pipeline.tiff({ compression: 'lzw' })
    case 'gif':
      return pipeline.gif()
  }
}

export interface ProcessImageOptions {
  outputDir: string | null
  policy: ConflictPolicy
  suffix: string
  signal?: AbortSignal
}

/** Processes one image. Never throws for per-file problems: returns a failed/skipped result instead. */
export async function processImage(input: string, ops: ImageOps, options: ProcessImageOptions): Promise<ItemResult> {
  let inputSize: number | undefined
  try {
    throwIfCancelled(options.signal)
    inputSize = (await stat(input)).size
    if (inputSize === 0) return { input, status: 'failed', error: 'File is empty', inputSize }

    const { format: sourceFormat, meta } = await readSourceFormat(input)
    const target: ImageFormat = ops.format === 'original' ? sourceFormat : ops.format
    const { base } = splitName(basename(input))
    const outName = `${base}${options.suffix}${extensionForFormat(target)}`
    const outDir = options.outputDir ?? dirname(input)

    const output = await writeOutput(outDir, outName, options.policy, async (tempPath) => {
      throwIfCancelled(options.signal)
      await buildPipeline(input, meta, ops, target).toFile(tempPath)
    })
    if (!output) return { input, status: 'skipped', note: 'An output with this name already exists', inputSize }
    const outputSize = (await stat(output)).size
    return { input, output, status: 'success', inputSize, outputSize }
  } catch (error) {
    if ((error as Error)?.name === 'CancelledError') throw error
    return { input, status: 'failed', error: imageErrorMessage(error), inputSize }
  }
}

/** Renders a preview of `ops` applied to `input` into `tempDir` (used by before/after views). */
export async function renderPreview(input: string, ops: ImageOps, tempDir: string, id: string): Promise<ImagePreview> {
  const { format: sourceFormat, meta } = await readSourceFormat(input)
  const target: ImageFormat = ops.format === 'original' ? sourceFormat : ops.format
  // Browsers cannot display TIFF: preview TIFF output as PNG but report the real TIFF size.
  const path = join(tempDir, `${id}${extensionForFormat(target)}`)
  const info = await buildPipeline(input, meta, ops, target).toFile(path)
  let displayPath = path
  if (target === 'tiff') {
    displayPath = join(tempDir, `${id}.display.png`)
    await sharp(path).png().toFile(displayPath)
  }
  return { path: displayPath, size: info.size, width: info.width, height: info.height, format: target }
}

function exifSummary(buffer: Buffer | undefined): Record<string, string> | null {
  if (!buffer) return null
  try {
    const data = exifReader(buffer)
    const out: Record<string, string> = {}
    const pick = (label: string, value: unknown) => {
      if (value === undefined || value === null || value === '') return
      if (value instanceof Date) out[label] = value.toLocaleString()
      else if (Array.isArray(value)) out[label] = value.join(', ')
      else if (typeof value === 'object') return
      else out[label] = String(value).replace(/\0+$/, '').slice(0, 200)
    }
    pick('Camera make', data.Image?.Make)
    pick('Camera model', data.Image?.Model)
    pick('Software', data.Image?.Software)
    pick('Date taken', data.Photo?.DateTimeOriginal ?? data.Image?.DateTime)
    pick('Exposure time', data.Photo?.ExposureTime)
    pick('F-number', data.Photo?.FNumber)
    pick('ISO', data.Photo?.ISOSpeedRatings)
    pick('Focal length', data.Photo?.FocalLength)
    pick('Lens', data.Photo?.LensModel)
    pick('Artist', data.Image?.Artist)
    pick('Copyright', data.Image?.Copyright)
    if (data.GPSInfo && Object.keys(data.GPSInfo).length > 0) out['GPS location'] = 'Present'
    return Object.keys(out).length > 0 ? out : {}
  } catch {
    return null
  }
}

export async function readImageMetadata(path: string): Promise<ImageMetadata> {
  const size = (await stat(path)).size
  let meta: Metadata
  try {
    meta = await openImage(path).metadata()
  } catch (error) {
    throw new UnsupportedImageError(imageErrorMessage(error))
  }
  const oriented = orientedSize(meta, true)
  return {
    path,
    size,
    format: meta.format ?? 'unknown',
    width: meta.width ?? 0,
    height: meta.height ?? 0,
    orientedWidth: oriented.width,
    orientedHeight: oriented.height,
    channels: meta.channels ?? 0,
    space: meta.space ?? null,
    depth: meta.depth ?? null,
    density: meta.density ?? null,
    hasAlpha: meta.hasAlpha ?? false,
    hasProfile: meta.hasProfile ?? false,
    isProgressive: meta.isProgressive ?? false,
    orientation: meta.orientation ?? null,
    pages: meta.pages ?? 1,
    exif: exifSummary(meta.exif)
  }
}

/** Small WebP thumbnail used by file lists (served through the media protocol). */
export async function renderThumbnail(path: string, width: number): Promise<Buffer> {
  return openImage(path)
    .autoOrient()
    .resize(width, width, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 70 })
    .toBuffer()
}

/** Normalizes any supported image into JPEG/PNG bytes that pdf-lib can embed. */
export async function toEmbeddable(path: string): Promise<{ bytes: Buffer; kind: 'jpg' | 'png'; width: number; height: number }> {
  const { format, meta } = await readSourceFormat(path)
  const pipeline = openImage(path).autoOrient()
  if (format === 'jpeg' && !meta.hasAlpha && (meta.orientation ?? 1) === 1) {
    const { readFile } = await import('node:fs/promises')
    const bytes = await readFile(path)
    const o = orientedSize(meta, true)
    return { bytes, kind: 'jpg', width: o.width, height: o.height }
  }
  if (meta.hasAlpha) {
    const { data, info } = await pipeline.png().toBuffer({ resolveWithObject: true })
    return { bytes: data, kind: 'png', width: info.width, height: info.height }
  }
  const { data, info } = await pipeline.jpeg({ quality: 92, mozjpeg: true }).toBuffer({ resolveWithObject: true })
  return { bytes: data, kind: 'jpg', width: info.width, height: info.height }
}

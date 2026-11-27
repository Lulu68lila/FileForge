/**
 * PDF operations built on pdf-lib. pdf-lib is synchronous and CPU-bound, so in the app
 * these functions run inside a separate utility process (see electron/main/workers),
 * never on the main thread. They are plain functions over bytes, which keeps them
 * easy to test.
 */
import { PDFDocument, PageSizes, degrees, type PDFPage } from 'pdf-lib'
import type { PdfInfo } from '@shared/types'

export class PdfEncryptedError extends Error {
  constructor() {
    super('This PDF is password-protected or encrypted. FileForge cannot process encrypted PDFs.')
    this.name = 'PdfEncryptedError'
  }
}

export class PdfInvalidError extends Error {
  constructor(detail?: string) {
    super(`The file is not a valid PDF or is damaged${detail ? ` (${detail})` : ''}`)
    this.name = 'PdfInvalidError'
  }
}

const PRODUCER = 'FileForge'

function looksLikePdf(bytes: Uint8Array): boolean {
  // The header may be preceded by junk bytes; the spec allows it within the first 1024 bytes.
  const head = Buffer.from(bytes.subarray(0, Math.min(1024, bytes.length))).toString('latin1')
  return head.includes('%PDF-')
}

export function pdfVersion(bytes: Uint8Array): string | null {
  const head = Buffer.from(bytes.subarray(0, Math.min(1024, bytes.length))).toString('latin1')
  const match = /%PDF-(\d\.\d)/.exec(head)
  return match ? match[1] : null
}

/** Loads a PDF, translating pdf-lib failures into user-facing errors. */
export async function loadPdf(bytes: Uint8Array): Promise<PDFDocument> {
  if (bytes.length === 0) throw new PdfInvalidError('file is empty')
  if (!looksLikePdf(bytes)) throw new PdfInvalidError('missing PDF header')
  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false })
  } catch (error) {
    const name = (error as Error)?.name ?? ''
    const message = (error as Error)?.message ?? ''
    if (name === 'EncryptedPDFError' || /encrypt/i.test(message)) throw new PdfEncryptedError()
    throw new PdfInvalidError(message.slice(0, 120))
  }
  if (doc.isEncrypted) throw new PdfEncryptedError()
  return doc
}

function stamp(doc: PDFDocument): void {
  doc.setProducer(PRODUCER)
  doc.setModificationDate(new Date())
}

function normalizeRotation(value: number): number {
  return ((value % 360) + 360) % 360
}

export async function getPdfInfo(bytes: Uint8Array, path: string): Promise<PdfInfo> {
  const base = { path, size: bytes.length, version: pdfVersion(bytes) }
  let doc: PDFDocument
  try {
    doc = await loadPdf(bytes)
  } catch (error) {
    if (error instanceof PdfEncryptedError) {
      // Page count is often still readable without decrypting content streams.
      let pageCount = 0
      try {
        const loose = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
        pageCount = loose.getPageCount()
      } catch {
        /* unreadable */
      }
      return {
        ...base,
        pageCount,
        encrypted: true,
        title: null,
        author: null,
        subject: null,
        creator: null,
        producer: null,
        created: null,
        modified: null,
        pages: []
      }
    }
    throw error
  }
  const pages = doc.getPages().slice(0, 5000).map((page) => {
    const { width, height } = page.getSize()
    return { width, height, rotation: normalizeRotation(page.getRotation().angle) }
  })
  return {
    ...base,
    pageCount: doc.getPageCount(),
    encrypted: false,
    title: doc.getTitle() ?? null,
    author: doc.getAuthor() ?? null,
    subject: doc.getSubject() ?? null,
    creator: doc.getCreator() ?? null,
    producer: doc.getProducer() ?? null,
    created: doc.getCreationDate()?.getTime() ?? null,
    modified: doc.getModificationDate()?.getTime() ?? null,
    pages
  }
}

export async function mergePdfs(sources: Uint8Array[], onProgress?: (done: number) => void): Promise<Uint8Array> {
  if (sources.length < 2) throw new Error('Select at least two PDF files to merge')
  const out = await PDFDocument.create()
  for (let i = 0; i < sources.length; i++) {
    const src = await loadPdf(sources[i])
    const pages = await out.copyPages(src, src.getPageIndices())
    for (const page of pages) out.addPage(page)
    onProgress?.(i + 1)
  }
  stamp(out)
  return out.save({ useObjectStreams: true })
}

export interface PagePlanItem {
  index: number
  /** Additional clockwise rotation applied on top of the page's existing rotation. */
  rotation: 0 | 90 | 180 | 270
}

/**
 * Builds a new document from an ordered page plan. Covers reorder, rotate, delete
 * (omit pages) and extract (subset) with a single, well-tested code path.
 */
export async function buildFromPlan(source: Uint8Array, plan: PagePlanItem[]): Promise<Uint8Array> {
  if (plan.length === 0) throw new Error('The result would have no pages')
  const src = await loadPdf(source)
  const count = src.getPageCount()
  for (const item of plan) {
    if (item.index < 0 || item.index >= count) throw new Error(`Page ${item.index + 1} does not exist`)
  }
  const out = await PDFDocument.create()
  const copied = await out.copyPages(
    src,
    plan.map((p) => p.index)
  )
  copied.forEach((page: PDFPage, i) => {
    const extra = plan[i].rotation
    if (extra !== 0) page.setRotation(degrees(normalizeRotation(page.getRotation().angle + extra)))
    out.addPage(page)
  })
  copyInfo(src, out)
  stamp(out)
  return out.save({ useObjectStreams: true })
}

function copyInfo(src: PDFDocument, out: PDFDocument): void {
  const title = src.getTitle()
  const author = src.getAuthor()
  const subject = src.getSubject()
  if (title) out.setTitle(title)
  if (author) out.setAuthor(author)
  if (subject) out.setSubject(subject)
}

export async function splitPdf(source: Uint8Array, groups: number[][], onProgress?: (done: number) => void): Promise<Uint8Array[]> {
  if (groups.length === 0) throw new Error('Nothing to split')
  const src = await loadPdf(source)
  const count = src.getPageCount()
  const outputs: Uint8Array[] = []
  for (let g = 0; g < groups.length; g++) {
    const group = groups[g]
    if (group.length === 0) continue
    for (const index of group) {
      if (index < 0 || index >= count) throw new Error(`Page ${index + 1} does not exist`)
    }
    const out = await PDFDocument.create()
    const pages = await out.copyPages(src, group)
    for (const page of pages) out.addPage(page)
    copyInfo(src, out)
    stamp(out)
    outputs.push(await out.save({ useObjectStreams: true }))
    onProgress?.(g + 1)
  }
  return outputs
}

/**
 * Lossless structural optimization: rewrites the file with compressed object streams
 * and drops unused objects. It does not re-encode images, so savings depend on how the
 * original was produced. Callers compare sizes and keep the original when it's smaller.
 */
export async function optimizePdf(source: Uint8Array): Promise<Uint8Array> {
  const src = await loadPdf(source)
  const out = await PDFDocument.create()
  const pages = await out.copyPages(src, src.getPageIndices())
  for (const page of pages) out.addPage(page)
  copyInfo(src, out)
  stamp(out)
  return out.save({ useObjectStreams: true, objectsPerTick: 200 })
}

export interface EmbeddableImage {
  bytes: Uint8Array
  kind: 'jpg' | 'png'
  width: number
  height: number
}

export async function imagesToPdf(
  images: EmbeddableImage[],
  options: { pageSize: 'image' | 'a4' | 'letter'; margin: number },
  onProgress?: (done: number) => void
): Promise<Uint8Array> {
  if (images.length === 0) throw new Error('No images to convert')
  const doc = await PDFDocument.create()
  for (let i = 0; i < images.length; i++) {
    const image = images[i]
    const embedded = image.kind === 'jpg' ? await doc.embedJpg(image.bytes) : await doc.embedPng(image.bytes)
    const margin = options.margin
    let pageWidth: number
    let pageHeight: number
    if (options.pageSize === 'image') {
      // 1 px = 0.75 pt (96 dpi), a reasonable default for screen images.
      pageWidth = image.width * 0.75 + margin * 2
      pageHeight = image.height * 0.75 + margin * 2
    } else {
      const [w, h] = options.pageSize === 'a4' ? PageSizes.A4 : PageSizes.Letter
      const landscape = image.width > image.height
      pageWidth = landscape ? h : w
      pageHeight = landscape ? w : h
    }
    const page = doc.addPage([pageWidth, pageHeight])
    const boxW = Math.max(1, pageWidth - margin * 2)
    const boxH = Math.max(1, pageHeight - margin * 2)
    const scale = Math.min(boxW / embedded.width, boxH / embedded.height)
    const drawW = embedded.width * scale
    const drawH = embedded.height * scale
    page.drawImage(embedded, {
      x: (pageWidth - drawW) / 2,
      y: (pageHeight - drawH) / 2,
      width: drawW,
      height: drawH
    })
    onProgress?.(i + 1)
  }
  stamp(doc)
  doc.setCreator(PRODUCER)
  return doc.save({ useObjectStreams: true })
}

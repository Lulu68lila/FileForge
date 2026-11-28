/**
 * PDF text extraction and page rendering with PDF.js in Node (canvas from
 * @napi-rs/canvas). Used by the PDF utility process, never on the main thread.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

type PdfJs = typeof import('pdfjs-dist')

const nodeRequire = createRequire(__filename)
let pdfjsPromise: Promise<PdfJs> | null = null

function loadPdfJs(): Promise<PdfJs> {
  if (!pdfjsPromise) {
    const entry = nodeRequire.resolve('pdfjs-dist/legacy/build/pdf.mjs')
    // PDF.js decides once, at load time, whether it runs in Node. Inside an Electron
    // utility process `process.type` is 'utility', which PDF.js mistakes for a browser
    // (no DOM, no web Worker). Present the Node environment only while it loads.
    const original = Object.getOwnPropertyDescriptor(process, 'type')
    const spoof = original?.configurable && original.value === 'utility'
    if (spoof) Object.defineProperty(process, 'type', { ...original, value: 'browser' })
    pdfjsPromise = (import(/* @vite-ignore */ pathToFileURL(entry).href) as Promise<PdfJs>).finally(() => {
      if (spoof && original) Object.defineProperty(process, 'type', original)
    })
  }
  return pdfjsPromise
}

function assetDir(folder: string): string {
  return `${join(dirname(nodeRequire.resolve('pdfjs-dist/package.json')), folder)}/`
}

async function openDocument(path: string) {
  const pdfjs = await loadPdfJs()
  const data = new Uint8Array(await readFile(path))
  const task = pdfjs.getDocument({
    data,
    standardFontDataUrl: assetDir('standard_fonts'),
    cMapUrl: assetDir('cmaps'),
    cMapPacked: true,
    useSystemFonts: false
  })
  try {
    const doc = await task.promise
    return Object.assign(doc, { destroy: () => task.destroy() })
  } catch (error) {
    const name = (error as Error)?.name
    if (name === 'PasswordException') throw new Error('This PDF is password-protected. FileForge cannot open encrypted PDFs.')
    throw new Error('The file is not a valid PDF or is damaged')
  }
}

export async function extractPdfText(path: string): Promise<string> {
  const doc = await openDocument(path)
  try {
    const pages: string[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const content = await page.getTextContent()
      let text = ''
      for (const item of content.items as { str?: string; hasEOL?: boolean }[]) {
        text += item.str ?? ''
        if (item.hasEOL) text += '\n'
      }
      pages.push(text.trim())
      page.cleanup()
    }
    return pages.join('\n\n\f\n\n').trim()
  } finally {
    await doc.destroy()
  }
}

export async function pdfPageCount(path: string): Promise<number> {
  const doc = await openDocument(path)
  try {
    return doc.numPages
  } finally {
    await doc.destroy()
  }
}

/** Renders every page to PNG or JPEG files (one path per page, in order). */
export async function renderPdfPages(
  path: string,
  outputs: string[],
  options: { format: 'png' | 'jpeg'; scale: number },
  onPage?: (done: number, total: number) => void
): Promise<number[]> {
  const { createCanvas } = nodeRequire('@napi-rs/canvas') as typeof import('@napi-rs/canvas')
  const doc = await openDocument(path)
  const sizes: number[] = []
  try {
    const total = Math.min(doc.numPages, outputs.length)
    for (let n = 1; n <= total; n++) {
      const page = await doc.getPage(n)
      const viewport = page.getViewport({ scale: options.scale })
      // Keep memory bounded: cap a page at ~40 megapixels.
      const shrink = Math.min(1, Math.sqrt(40_000_000 / (viewport.width * viewport.height)))
      const vp = shrink < 1 ? page.getViewport({ scale: options.scale * shrink }) : viewport
      const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height))
      const context = canvas.getContext('2d')
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas: canvas as never, canvasContext: context as never, viewport: vp }).promise
      const bytes = options.format === 'png' ? await canvas.encode('png') : await canvas.encode('jpeg', 90)
      await writeFile(outputs[n - 1], bytes)
      sizes.push(bytes.length)
      page.cleanup()
      onPage?.(n, total)
    }
    return sizes
  } finally {
    await doc.destroy()
  }
}

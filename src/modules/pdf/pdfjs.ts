/**
 * PDF.js integration for previews. Documents are fetched through the ffmedia:// protocol,
 * which only serves files the user granted.
 */
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { api } from '@/lib/api'

GlobalWorkerOptions.workerSrc = workerUrl

const asset = (path: string) => new URL(`pdfjs/${path}`, document.baseURI).href

interface CachedDocument {
  promise: Promise<PDFDocumentProxy>
  destroy: () => Promise<void>
}

const cache = new Map<string, CachedDocument>()

export function loadPdfDocument(path: string): Promise<PDFDocumentProxy> {
  const cached = cache.get(path)
  if (cached) return cached.promise
  const task = getDocument({
    url: api.files.mediaUrl(path),
    cMapUrl: asset('cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: asset('standard_fonts/'),
    wasmUrl: asset('wasm/'),
    iccUrl: asset('iccs/'),
    disableAutoFetch: true
  })
  const entry: CachedDocument = { promise: task.promise, destroy: () => task.destroy() }
  task.promise.catch(() => cache.delete(path))
  cache.set(path, entry)
  // Keep a handful of documents open; destroy the oldest.
  if (cache.size > 6) {
    const [oldestKey, oldest] = cache.entries().next().value as [string, CachedDocument]
    cache.delete(oldestKey)
    void oldest.destroy().catch(() => undefined)
  }
  return entry.promise
}

export function releasePdfDocument(path: string): void {
  const entry = cache.get(path)
  if (!entry) return
  cache.delete(path)
  void entry.destroy().catch(() => undefined)
}

/** Renders one page into a canvas, fitting `targetWidth` CSS pixels. Returns a cancel function. */
export function renderPage(doc: PDFDocumentProxy, pageNumber: number, canvas: HTMLCanvasElement, targetWidth: number): { promise: Promise<void>; cancel: () => void } {
  let cancelled = false
  let task: { cancel(): void; promise: Promise<void> } | null = null
  const promise = (async () => {
    const page = await doc.getPage(pageNumber)
    if (cancelled) return
    const base = page.getViewport({ scale: 1 })
    const ratio = window.devicePixelRatio || 1
    const scale = (targetWidth / base.width) * ratio
    const viewport = page.getViewport({ scale })
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    const context = canvas.getContext('2d')
    if (!context) return
    task = page.render({ canvas, canvasContext: context, viewport })
    await task.promise
  })()
  return {
    promise: promise.catch((error: unknown) => {
      if ((error as Error)?.name !== 'RenderingCancelledException') throw error
    }),
    cancel: () => {
      cancelled = true
      task?.cancel()
    }
  }
}

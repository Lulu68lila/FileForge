import { useEffect, useRef, useState } from 'react'
import { FileText, LoaderCircle } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { cn } from '@/lib/cn'
import { renderPage } from './pdfjs'

/** Lazily renders a page when it scrolls into view. */
export function PdfThumbnail({
  doc,
  pageNumber,
  width,
  rotation = 0,
  className,
  height
}: {
  doc: PDFDocumentProxy | null
  pageNumber: number
  width: number
  height?: number
  rotation?: number
  className?: string
}) {
  const holder = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = useState(false)
  const [state, setState] = useState<'loading' | 'done' | 'error'>('loading')
  const [ratio, setRatio] = useState(1.414)

  useEffect(() => {
    const el = holder.current
    if (!el) return
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setVisible(true), { rootMargin: '300px' })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visible || !doc || !canvas.current) return
    setState('loading')
    const job = renderPage(doc, pageNumber, canvas.current, width)
    job.promise.then(
      () => {
        if (canvas.current && canvas.current.width > 0) setRatio(canvas.current.height / canvas.current.width)
        setState('done')
      },
      () => setState('error')
    )
    return () => job.cancel()
  }, [visible, doc, pageNumber, width])

  // Fit the (possibly rotated) page inside a fixed box so grid rows stay aligned.
  const boxHeight = height ?? Math.round(width * 1.3)
  const quarter = rotation % 180 !== 0
  const unit = quarter ? Math.min(width / ratio, boxHeight) : Math.min(width, boxHeight / ratio)
  const cssWidth = unit
  const cssHeight = unit * ratio

  return (
    <div ref={holder} className={cn('relative flex items-center justify-center', className)} style={{ width, height: boxHeight }}>
      <canvas
        ref={canvas}
        className="bg-white shadow-[0_1px_3px_rgb(0_0_0/0.3)] transition-transform duration-200"
        style={{
          width: cssWidth,
          height: cssHeight,
          transform: `rotate(${rotation}deg)`,
          opacity: state === 'done' ? 1 : 0
        }}
      />
      {state !== 'done' && (
        <div className="absolute inset-0 flex items-center justify-center text-subtle">
          {state === 'loading' ? <LoaderCircle size={16} className="animate-spin" /> : <FileText size={20} />}
        </div>
      )}
    </div>
  )
}

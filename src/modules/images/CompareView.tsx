import { useRef, useState } from 'react'
import { ChevronsLeftRight } from 'lucide-react'
import { useFittedBox } from './useFittedBox'

function Label({ children, side }: { children: React.ReactNode; side: 'left' | 'right' }) {
  return (
    <span
      className={`pointer-events-none absolute top-3 ${side === 'left' ? 'left-3' : 'right-3'} rounded-md bg-black/60 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-sm tabular`}
    >
      {children}
    </span>
  )
}

/**
 * Before/after view. When the result has the same framing as the original (no crop or
 * rotation) the two are overlaid with a draggable divider; otherwise they're shown side by side.
 */
export function CompareView({
  originalSrc,
  resultSrc,
  aspect,
  resultAspect,
  aligned,
  originalLabel,
  resultLabel
}: {
  originalSrc: string
  resultSrc: string | null
  aspect: number
  resultAspect: number | null
  aligned: boolean
  originalLabel: React.ReactNode
  resultLabel: React.ReactNode
}) {
  const { ref, box } = useFittedBox(aspect)
  const [split, setSplit] = useState(50)
  const dragging = useRef(false)
  const frame = useRef<HTMLDivElement>(null)

  const updateSplit = (clientX: number) => {
    const rect = frame.current?.getBoundingClientRect()
    if (!rect) return
    setSplit(Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100)))
  }

  if (!aligned) {
    return (
      <div className="grid h-full grid-cols-2 gap-3">
        <SideImage src={originalSrc} aspect={aspect} label={originalLabel} side="left" />
        {resultSrc && resultAspect ? <SideImage src={resultSrc} aspect={resultAspect} label={resultLabel} side="right" /> : <div />}
      </div>
    )
  }

  return (
    <div ref={ref} className="relative flex h-full w-full items-center justify-center">
      {box.width > 0 && (
        <div
          ref={frame}
          className="checkerboard relative overflow-hidden rounded-md select-none"
          style={{ width: box.width, height: box.height }}
          onPointerDown={(e) => {
            dragging.current = true
            e.currentTarget.setPointerCapture(e.pointerId)
            updateSplit(e.clientX)
          }}
          onPointerMove={(e) => dragging.current && updateSplit(e.clientX)}
          onPointerUp={() => (dragging.current = false)}
          role="slider"
          aria-label="Compare original and result"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(split)}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setSplit((s) => Math.max(0, s - 5))
            if (e.key === 'ArrowRight') setSplit((s) => Math.min(100, s + 5))
          }}
        >
          <img src={originalSrc} alt="Original" draggable={false} className="absolute inset-0 h-full w-full object-contain" />
          {resultSrc && (
            <img
              src={resultSrc}
              alt="Result"
              draggable={false}
              className="absolute inset-0 h-full w-full object-contain"
              style={{ clipPath: `inset(0 0 0 ${split}%)` }}
            />
          )}
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white/90 shadow-[0_0_0_1px_rgb(0_0_0/0.25)]" style={{ left: `calc(${split}% - 1px)` }}>
            <div className="absolute top-1/2 left-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-neutral-800 shadow-lg">
              <ChevronsLeftRight size={16} />
            </div>
          </div>
          <Label side="left">{originalLabel}</Label>
          {resultSrc && <Label side="right">{resultLabel}</Label>}
        </div>
      )}
    </div>
  )
}

function SideImage({ src, aspect, label, side }: { src: string; aspect: number; label: React.ReactNode; side: 'left' | 'right' }) {
  const { ref, box } = useFittedBox(aspect)
  return (
    <div ref={ref} className="relative flex h-full min-w-0 items-center justify-center">
      {box.width > 0 && (
        <div className="checkerboard relative overflow-hidden rounded-md" style={{ width: box.width, height: box.height }}>
          <img src={src} alt="" draggable={false} className="h-full w-full object-contain" />
          <Label side={side}>{label}</Label>
        </div>
      )}
    </div>
  )
}

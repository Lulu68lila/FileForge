import { useRef } from 'react'
import type { NormalizedCrop } from '@shared/schemas'
import { useFittedBox } from './useFittedBox'

type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se'

const MIN = 0.02

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v))
}

/**
 * Interactive crop rectangle over the (auto-oriented) original. Values are normalized
 * (0..1) so the same crop applies to every image in a batch.
 * `ratio` is width/height in pixels, or null for a free crop.
 */
export function CropEditor({
  src,
  aspect,
  crop,
  ratio,
  onChange
}: {
  src: string
  aspect: number
  crop: NormalizedCrop
  ratio: number | null
  onChange: (crop: NormalizedCrop) => void
}) {
  const { ref, box } = useFittedBox(aspect)
  const drag = useRef<{ handle: Handle; startX: number; startY: number; start: NormalizedCrop } | null>(null)

  const begin = (handle: Handle) => (e: React.PointerEvent) => {
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { handle, startX: e.clientX, startY: e.clientY, start: crop }
  }

  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || box.width === 0) return
    const dx = (e.clientX - d.startX) / box.width
    const dy = (e.clientY - d.startY) / box.height
    const s = d.start
    if (d.handle === 'move') {
      onChange({ ...s, left: clamp(s.left + dx, 0, 1 - s.width), top: clamp(s.top + dy, 0, 1 - s.height) })
      return
    }
    let left = s.left
    let top = s.top
    let right = s.left + s.width
    let bottom = s.top + s.height
    if (d.handle.includes('w')) left = clamp(s.left + dx, 0, right - MIN)
    if (d.handle.includes('e')) right = clamp(right + dx, left + MIN, 1)
    if (d.handle.includes('n')) top = clamp(s.top + dy, 0, bottom - MIN)
    if (d.handle.includes('s')) bottom = clamp(bottom + dy, top + MIN, 1)
    let width = right - left
    let height = bottom - top
    if (ratio) {
      // Normalized ratio accounts for the image's own aspect.
      const r = ratio / aspect
      if (width / height > r) width = height * r
      else height = width / r
      if (d.handle.includes('w')) left = right - width
      if (d.handle.includes('n')) top = bottom - height
      if (left < 0 || top < 0 || left + width > 1 || top + height > 1) return
    }
    onChange({ left, top, width, height })
  }

  const end = () => {
    drag.current = null
  }

  const handleClass = 'absolute h-3.5 w-3.5 rounded-sm border-2 border-white bg-accent shadow'

  return (
    <div ref={ref} className="relative flex h-full w-full items-center justify-center">
      {box.width > 0 && (
        <div className="checkerboard relative overflow-hidden rounded-md select-none" style={{ width: box.width, height: box.height }} onPointerMove={move} onPointerUp={end}>
          <img src={src} alt="" draggable={false} className="absolute inset-0 h-full w-full object-contain" />
          <div
            className="absolute cursor-move border border-white/90"
            style={{
              left: `${crop.left * 100}%`,
              top: `${crop.top * 100}%`,
              width: `${crop.width * 100}%`,
              height: `${crop.height * 100}%`,
              boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.55)'
            }}
            onPointerDown={begin('move')}
            role="group"
            tabIndex={0}
            aria-label={`Crop area: ${Math.round(crop.width * 100)}% by ${Math.round(crop.height * 100)}% of the image. Arrow keys move it, Shift + arrow keys resize it.`}
            onKeyDown={(e) => {
              const step = 0.01
              const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
              const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
              if (!dx && !dy) return
              e.preventDefault()
              if (e.shiftKey) {
                let width = clamp(crop.width + dx, MIN, 1 - crop.left)
                let height = clamp(crop.height + dy, MIN, 1 - crop.top)
                if (ratio) {
                  const r = ratio / aspect
                  if (dx) height = width / r
                  else width = height * r
                  if (crop.left + width > 1 || crop.top + height > 1) return
                }
                onChange({ ...crop, width, height })
              } else {
                onChange({ ...crop, left: clamp(crop.left + dx, 0, 1 - crop.width), top: clamp(crop.top + dy, 0, 1 - crop.height) })
              }
            }}
          >
            <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
              {Array.from({ length: 9 }).map((_, i) => (
                <div key={i} className="border border-white/15" />
              ))}
            </div>
            <div className={`${handleClass} -top-[7px] -left-[7px] cursor-nwse-resize`} onPointerDown={begin('nw')} />
            <div className={`${handleClass} -top-[7px] -right-[7px] cursor-nesw-resize`} onPointerDown={begin('ne')} />
            <div className={`${handleClass} -bottom-[7px] -left-[7px] cursor-nesw-resize`} onPointerDown={begin('sw')} />
            <div className={`${handleClass} -right-[7px] -bottom-[7px] cursor-nwse-resize`} onPointerDown={begin('se')} />
          </div>
        </div>
      )}
    </div>
  )
}

/** Largest centred crop with the given pixel ratio for an image of `aspect`. */
export function centeredCrop(ratio: number | null, aspect: number): NormalizedCrop {
  if (!ratio) return { left: 0.05, top: 0.05, width: 0.9, height: 0.9 }
  const r = ratio / aspect
  let width = 1
  let height = 1 / r
  if (height > 1) {
    height = 1
    width = r
  }
  return { left: (1 - width) / 2, top: (1 - height) / 2, width, height }
}

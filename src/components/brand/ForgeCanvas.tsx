import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/cn'
import { startForge, type ForgeLine } from '@/lib/forge'
import { useSettings } from '@/stores/settings'

/**
 * The halftone FileForge sheet (see lib/forge). Sizes itself to its container's width,
 * keeps the drawing's 560:520 proportions and follows the app theme.
 */
export function ForgeCanvas({ lines, label, className, maxWidth = 560 }: { lines?: readonly ForgeLine[]; label: string; className?: string; maxWidth?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const theme = useSettings((s) => s.resolvedTheme)
  const reduceMotion = useSettings((s) => s.settings?.reduceMotion ?? false)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const el = box.current
    if (!el) return
    // Round to 8px steps so small layout shifts do not restart the drawing.
    const measure = () => setWidth(Math.min(maxWidth, Math.floor(el.clientWidth / 8) * 8))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [maxWidth])

  const height = Math.round((width * 520) / 560)
  useEffect(() => {
    if (!canvas.current || width < 120) return
    return startForge(canvas.current, { width, height, theme, lines, still: reduceMotion })
    // lines is a module constant at every call site, so it is not a restart trigger.
  }, [width, height, theme, reduceMotion])

  return (
    <div ref={box} className={cn('flex w-full justify-center', className)}>
      <canvas ref={canvas} role="img" aria-label={label} style={{ width, height }} />
    </div>
  )
}

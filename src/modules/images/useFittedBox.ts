import { useEffect, useRef, useState } from 'react'

/** Measures a container and returns the largest box with the given aspect ratio that fits in it. */
export function useFittedBox(aspect: number | null) {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize({ width, height })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  let box = { width: 0, height: 0 }
  if (aspect && size.width > 0 && size.height > 0) {
    box = size.width / size.height > aspect ? { width: size.height * aspect, height: size.height } : { width: size.width, height: size.width / aspect }
  }
  return { ref, box }
}

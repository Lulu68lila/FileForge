import { cloneElement, isValidElement, useCallback, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

interface TooltipProps {
  content: ReactNode
  shortcut?: ReactNode
  side?: 'top' | 'bottom' | 'right'
  children: ReactElement<Record<string, unknown>>
  delay?: number
}

/** Lightweight accessible tooltip rendered in a portal (never clipped by scroll containers). */
export function Tooltip({ content, shortcut, side = 'top', children, delay = 450 }: TooltipProps) {
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const anchor = useRef<HTMLElement | null>(null)
  const id = useId()

  const show = useCallback(
    (target: HTMLElement) => {
      anchor.current = target
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        const rect = target.getBoundingClientRect()
        if (side === 'bottom') setPosition({ x: rect.left + rect.width / 2, y: rect.bottom + 6 })
        else if (side === 'right') setPosition({ x: rect.right + 8, y: rect.top + rect.height / 2 })
        else setPosition({ x: rect.left + rect.width / 2, y: rect.top - 6 })
      }, delay)
    },
    [delay, side]
  )

  const hide = useCallback(() => {
    window.clearTimeout(timer.current)
    setPosition(null)
  }, [])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  if (!isValidElement(children) || !content) return children

  const child = cloneElement(children, {
    'aria-describedby': position ? id : undefined,
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      show(e.currentTarget)
      ;(children.props.onMouseEnter as ((e: React.MouseEvent) => void) | undefined)?.(e)
    },
    onMouseLeave: (e: React.MouseEvent) => {
      hide()
      ;(children.props.onMouseLeave as ((e: React.MouseEvent) => void) | undefined)?.(e)
    },
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      if (e.currentTarget.matches(':focus-visible')) show(e.currentTarget)
      ;(children.props.onFocus as ((e: React.FocusEvent) => void) | undefined)?.(e)
    },
    onBlur: (e: React.FocusEvent) => {
      hide()
      ;(children.props.onBlur as ((e: React.FocusEvent) => void) | undefined)?.(e)
    },
    onMouseDown: (e: React.MouseEvent) => {
      hide()
      ;(children.props.onMouseDown as ((e: React.MouseEvent) => void) | undefined)?.(e)
    }
  })

  const transform =
    side === 'bottom' ? 'translate(-50%, 0)' : side === 'right' ? 'translate(0, -50%)' : 'translate(-50%, -100%)'

  return (
    <>
      {child}
      {position &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            className="pointer-events-none fixed z-[200] flex max-w-72 items-center gap-2 rounded-md border border-line-strong bg-raised-2 px-2 py-1 text-xs text-fg shadow-pop"
            style={{ left: position.x, top: position.y, transform }}
          >
            <span>{content}</span>
            {shortcut && <span className="font-mono text-[11px] text-subtle">{shortcut}</span>}
          </div>,
          document.body
        )}
    </>
  )
}

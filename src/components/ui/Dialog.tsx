import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { TriangleExclamationPoint, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useConfirmStore } from '@/stores/confirm'
import { Button, IconButton } from './Button'

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 480,
  icon
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  width?: number
  icon?: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const previouslyFocused = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    previouslyFocused.current = document.activeElement as HTMLElement
    const timer = window.setTimeout(() => {
      const first = panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current?.querySelector<HTMLElement>(FOCUSABLE)
      first?.focus()
    }, 30)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
      if (e.key === 'Tab' && panel.current) {
        const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE))
        if (items.length === 0) return
        const first = items[0]
        const last = items[items.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKey, true)
      previouslyFocused.current?.focus?.()
    }
  }, [open, onClose])

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[120] flex items-center justify-center p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
        >
          <div className="absolute inset-0 bg-[var(--ff-overlay)] backdrop-blur-[2px]" onMouseDown={onClose} />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="relative flex max-h-full w-full flex-col overflow-hidden rounded-2xl border border-line-strong bg-raised shadow-pop"
            style={{ maxWidth: width }}
            initial={{ opacity: 0, scale: 0.97, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 4 }}
            transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <div className="flex items-start gap-3 px-5 pt-5 pb-3">
              {icon}
              <div className="min-w-0 flex-1">
                <h2 id={titleId} className="font-display text-[16px] font-semibold text-fg">
                  {title}
                </h2>
                {description && <div className="mt-1 text-[13px] text-muted">{description}</div>}
              </div>
              <IconButton icon={X} label="Close" size="sm" onClick={onClose} className="-mt-1 -mr-1" />
            </div>
            {children && <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>}
            {footer && <div className="flex items-center justify-end gap-2 border-t border-line bg-surface px-5 py-3">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  )
}

/** Renders the promise-based confirm() dialog. Mounted once in the app shell. */
export function ConfirmHost() {
  const request = useConfirmStore((s) => s.request)
  const settle = useConfirmStore((s) => s.settle)
  const danger = request?.tone === 'danger'
  return (
    <Dialog
      open={Boolean(request)}
      onClose={() => settle(false)}
      title={request?.title ?? ''}
      width={440}
      icon={
        danger ? (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger">
            <TriangleExclamationPoint size={18} />
          </div>
        ) : undefined
      }
      description={request?.description}
      footer={
        <>
          {/* Destructive confirmations start on Cancel so a stray Enter never confirms them. */}
          <Button variant="secondary" data-autofocus={danger ? true : undefined} onClick={() => settle(false)}>
            {request?.cancelLabel ?? 'Cancel'}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} data-autofocus={danger ? undefined : true} onClick={() => settle(true)} className={cn(danger && 'min-w-24')}>
            {request?.confirmLabel ?? 'Continue'}
          </Button>
        </>
      }
    />
  )
}

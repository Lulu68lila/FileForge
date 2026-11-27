import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { CircleCheck, CircleExclamationPoint, Info, TriangleExclamationPoint, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useToasts, type Toast } from '@/stores/toasts'

const icons = {
  info: { icon: Info, className: 'text-accent-text' },
  success: { icon: CircleCheck, className: 'text-success' },
  warning: { icon: TriangleExclamationPoint, className: 'text-warning' },
  error: { icon: CircleExclamationPoint, className: 'text-danger' }
}

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = useToasts((s) => s.dismiss)
  // Pause auto-dismiss while the pointer or keyboard focus is on the toast, so it can be read.
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    if (paused) return
    const timer = window.setTimeout(() => dismiss(toast.id), toast.duration)
    return () => window.clearTimeout(timer)
  }, [toast, dismiss, paused])
  const { icon: Icon, className } = icons[toast.tone]
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 24, transition: { duration: 0.15 } }}
      transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
      role={toast.tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto flex w-[340px] items-start gap-3 rounded-xl border border-line-strong bg-raised p-3 pr-2 shadow-pop"
    >
      <Icon size={17} className={cn('mt-0.5 shrink-0', className)} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-fg">{toast.title}</p>
        {toast.description && <p className="mt-0.5 line-clamp-3 text-xs text-muted">{toast.description}</p>}
        {toast.action && (
          <button
            type="button"
            className="mt-2 text-xs font-medium text-accent-text hover:underline"
            onClick={() => {
              toast.action?.run()
              dismiss(toast.id)
            }}
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <button type="button" aria-label="Dismiss" onClick={() => dismiss(toast.id)} className="rounded p-1 text-subtle hover:bg-hover hover:text-fg">
        <X size={14} />
      </button>
    </motion.div>
  )
}

export function Toaster() {
  const toasts = useToasts((s) => s.toasts)
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-5 bottom-5 z-[140] flex flex-col items-end gap-2">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} />
        ))}
      </AnimatePresence>
    </div>
  )
}

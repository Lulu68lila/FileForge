import type { JobStatus } from '@shared/types'
import { cn } from '@/lib/cn'

const STATUS: Record<JobStatus, { dot: string; label: string }> = {
  success: { dot: 'bg-success', label: 'Success' },
  partial: { dot: 'bg-warning', label: 'Partial' },
  failed: { dot: 'bg-danger', label: 'Failed' },
  cancelled: { dot: 'bg-subtle', label: 'Cancelled' },
  running: { dot: 'bg-accent', label: 'Running' }
}

/** Quiet status: a small dot plus the word, so colour is never the only signal. */
export function StatusBadge({ status }: { status: JobStatus }) {
  const meta = STATUS[status]
  return (
    <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted">
      <span className={cn('h-1.5 w-1.5 rounded-full', meta.dot)} aria-hidden="true" />
      {meta.label}
    </span>
  )
}

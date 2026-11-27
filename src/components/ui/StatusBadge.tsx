import type { JobStatus } from '@shared/types'
import { Badge } from './Surface'

const STATUS_TONE: Record<JobStatus, { tone: 'success' | 'warning' | 'danger' | 'neutral' | 'accent'; label: string }> = {
  success: { tone: 'success', label: 'Success' },
  partial: { tone: 'warning', label: 'Partial' },
  failed: { tone: 'danger', label: 'Failed' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
  running: { tone: 'accent', label: 'Running' }
}

export function StatusBadge({ status }: { status: JobStatus }) {
  const meta = STATUS_TONE[status]
  return <Badge tone={meta.tone}>{meta.label}</Badge>
}


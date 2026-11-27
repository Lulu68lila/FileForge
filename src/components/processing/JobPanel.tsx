import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ChevronDown,
  CircleCheck,
  CircleExclamationPoint,
  CircleSlash,
  FolderOpen,
  LoaderCircle,
  TriangleExclamationPoint,
  X
} from 'lucide-react'
import type { ItemResult } from '@shared/types'
import { basename, formatBytes, formatDuration, savingsPercent } from '@shared/format'
import { cn } from '@/lib/cn'
import { api, errorMessage } from '@/lib/api'
import { useJob, useJobs, type JobState } from '@/stores/jobs'
import { toast } from '@/stores/toasts'
import { Button } from '@/components/ui/Button'
import { ProgressBar } from '@/components/ui/Surface'

function summarize(results: ItemResult[]) {
  let succeeded = 0
  let failed = 0
  let skipped = 0
  let before = 0
  let after = 0
  for (const r of results) {
    if (r.status === 'success') {
      succeeded++
      before += r.inputSize ?? 0
      after += r.outputSize ?? 0
    } else if (r.status === 'failed') failed++
    else skipped++
  }
  return { succeeded, failed, skipped, before, after }
}

const statusMeta = {
  running: { icon: LoaderCircle, tone: 'text-accent-text', label: 'Working…' },
  success: { icon: CircleCheck, tone: 'text-success', label: 'Completed' },
  partial: { icon: TriangleExclamationPoint, tone: 'text-warning', label: 'Completed with errors' },
  failed: { icon: CircleExclamationPoint, tone: 'text-danger', label: 'Failed' },
  cancelled: { icon: CircleSlash, tone: 'text-muted', label: 'Cancelled' }
} as const

export async function openFolderSafe(path: string | null | undefined): Promise<void> {
  if (!path) return
  try {
    await api.shell.openFolder(path)
  } catch (error) {
    toast.error('Could not open folder', errorMessage(error))
  }
}

export async function revealSafe(path: string): Promise<void> {
  try {
    await api.shell.reveal(path)
  } catch (error) {
    toast.error('Could not show file', errorMessage(error))
  }
}

/**
 * Shared progress + results panel for every processing tool.
 * `showSizes` enables before/after size reporting (compression-type tools).
 */
export function JobPanel({
  jobId,
  onDismiss,
  showSizes = false,
  successNote
}: {
  jobId: string | null
  onDismiss?: () => void
  showSizes?: boolean
  successNote?: (job: JobState) => string | null
}) {
  const job = useJob(jobId)
  const cancel = useJobs((s) => s.cancel)
  const [expanded, setExpanded] = useState(false)
  const stats = useMemo(() => summarize(job?.results ?? []), [job?.results])

  return (
    <AnimatePresence initial={false}>
      {job && (
        <motion.section
          key={job.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 6 }}
          transition={{ duration: 0.18 }}
          aria-live="polite"
          className="overflow-hidden rounded-xl border border-line bg-raised shadow-card"
        >
          <JobHeader job={job} stats={stats} showSizes={showSizes} onCancel={() => void cancel(job.id)} onDismiss={onDismiss} successNote={successNote} />
          {job.status === 'running' ? (
            <div className="px-4 pb-4">
              <ProgressBar value={job.progress} />
            </div>
          ) : (
            job.results.length > 0 && (
              <div className="border-t border-line">
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-xs text-muted hover:bg-hover hover:text-fg"
                  aria-expanded={expanded}
                >
                  <span>
                    {expanded ? 'Hide' : 'Show'} details · {job.results.length.toLocaleString()} item{job.results.length === 1 ? '' : 's'}
                  </span>
                  <ChevronDown size={14} className={cn('transition-transform', expanded && 'rotate-180')} />
                </button>
                {expanded && <ResultList results={job.results} showSizes={showSizes} />}
              </div>
            )
          )}
        </motion.section>
      )}
    </AnimatePresence>
  )
}

function JobHeader({
  job,
  stats,
  showSizes,
  onCancel,
  onDismiss,
  successNote
}: {
  job: JobState
  stats: ReturnType<typeof summarize>
  showSizes: boolean
  onCancel: () => void
  onDismiss?: () => void
  successNote?: (job: JobState) => string | null
}) {
  const meta = statusMeta[job.status]
  const Icon = meta.icon
  const running = job.status === 'running'
  const duration = (job.finishedAt ?? Date.now()) - job.startedAt
  const saved = showSizes && stats.before > 0 ? savingsPercent(stats.before, stats.after) : null
  const note = !running && successNote ? successNote(job) : null

  return (
    <div className="flex items-start gap-3 p-4">
      <Icon size={18} className={cn('mt-0.5 shrink-0', meta.tone, running && 'animate-spin')} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-[13px] font-semibold text-fg">{job.title}</p>
          <span className={cn('text-xs', meta.tone)}>{meta.label}</span>
        </div>
        <p className="mt-0.5 truncate text-xs text-muted tabular">
          {running ? (
            <>
              {job.total > 0 && `${job.completed.toLocaleString()} of ${job.total.toLocaleString()}`}
              {job.total > 0 && job.message && ' · '}
              {job.message ?? (job.total === 0 ? 'Preparing…' : '')}
            </>
          ) : (
            <>
              {stats.succeeded > 0 && `${stats.succeeded.toLocaleString()} succeeded`}
              {stats.failed > 0 && `${stats.succeeded ? ' · ' : ''}${stats.failed.toLocaleString()} failed`}
              {stats.skipped > 0 && ` · ${stats.skipped.toLocaleString()} skipped`}
              {job.error && <span className="text-danger">{stats.succeeded || stats.failed ? ' · ' : ''}{job.error}</span>}
              {note && `${stats.succeeded || stats.failed || job.error ? ' · ' : ''}${note}`}
              {` · ${formatDuration(duration)}`}
            </>
          )}
        </p>
        {!running && saved !== null && stats.succeeded > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs tabular">
            <span className="text-muted">
              Before <span className="font-medium text-fg">{formatBytes(stats.before)}</span>
            </span>
            <span className="text-muted">
              After <span className="font-medium text-fg">{formatBytes(stats.after)}</span>
            </span>
            <span className={cn('font-medium', saved >= 0 ? 'text-success' : 'text-warning')}>
              {saved >= 0 ? `${saved.toFixed(1)}% smaller` : `${Math.abs(saved).toFixed(1)}% larger`}
            </span>
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {running ? (
          <Button size="sm" variant="secondary" icon={X} onClick={onCancel}>
            Cancel
          </Button>
        ) : (
          <>
            {job.outputDir && stats.succeeded > 0 && (
              <Button size="sm" variant="secondary" icon={FolderOpen} onClick={() => void openFolderSafe(job.outputDir)}>
                Open folder
              </Button>
            )}
            {onDismiss && (
              <button type="button" aria-label="Dismiss" onClick={onDismiss} className="rounded p-1.5 text-subtle hover:bg-hover hover:text-fg">
                <X size={14} />
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function ResultList({ results, showSizes }: { results: ItemResult[]; showSizes: boolean }) {
  const sorted = useMemo(() => {
    const order = { failed: 0, skipped: 1, success: 2 }
    return [...results].sort((a, b) => order[a.status] - order[b.status]).slice(0, 1000)
  }, [results])
  return (
    <ul className="max-h-72 divide-y divide-line overflow-y-auto border-t border-line">
      {sorted.map((r, i) => {
        const name = basename(r.output ?? r.input.split('\n')[0])
        return (
          <li key={i} className="flex items-center gap-3 px-4 py-2 text-xs">
            {r.status === 'success' ? (
              <CircleCheck size={14} className="shrink-0 text-success" />
            ) : r.status === 'failed' ? (
              <CircleExclamationPoint size={14} className="shrink-0 text-danger" />
            ) : (
              <CircleSlash size={14} className="shrink-0 text-subtle" />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-fg" title={r.output ?? r.input}>
                {r.status === 'success' ? name : basename(r.input.split('\n')[0])}
              </p>
              {(r.error || r.note) && <p className={cn('truncate', r.error ? 'text-danger' : 'text-subtle')}>{r.error ?? r.note}</p>}
            </div>
            {showSizes && r.status === 'success' && r.inputSize !== undefined && r.outputSize !== undefined && (
              <span className="shrink-0 text-muted tabular">
                {formatBytes(r.inputSize)} → {formatBytes(r.outputSize)}
              </span>
            )}
            {r.output && r.status === 'success' && (
              <button type="button" onClick={() => void revealSafe(r.output as string)} className="shrink-0 text-accent-text hover:underline">
                Show
              </button>
            )}
          </li>
        )
      })}
      {results.length > 1000 && <li className="px-4 py-2 text-xs text-subtle">Showing 1,000 of {results.length.toLocaleString()} results.</li>}
    </ul>
  )
}

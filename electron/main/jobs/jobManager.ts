/**
 * Tracks background jobs, throttles progress events to the renderer and decides the
 * final status from per-item results. Electron-agnostic so it can be unit tested.
 */
import { randomUUID } from 'node:crypto'
import type { ItemResult, JobData, JobKind, JobStatus, JobUpdate, UndoInfo } from '@shared/types'
import { CancelledError } from '@services/fsUtils'

export interface JobContext {
  readonly id: string
  readonly signal: AbortSignal
  setTotal(total: number): void
  setProgress(fraction: number | null, message?: string | null): void
  setMessage(message: string | null): void
  addResult(result: ItemResult): void
  setOutputDir(dir: string | null): void
}

export interface JobOutcome {
  data?: JobData
  undo?: UndoInfo
}

export type JobRunner = (ctx: JobContext) => Promise<JobOutcome | void>

export interface FinishedJob {
  id: string
  kind: JobKind
  title: string
  status: JobStatus
  startedAt: number
  finishedAt: number
  results: ItemResult[]
  outputDir: string | null
  data?: JobData
  undo?: UndoInfo
  error?: string
}

interface RunningJob {
  update: JobUpdate
  results: ItemResult[]
  pending: ItemResult[]
  controller: AbortController
  timer: ReturnType<typeof setTimeout> | null
}

const EMIT_INTERVAL_MS = 120

export function decideStatus(results: ItemResult[], error: unknown, cancelled: boolean): JobStatus {
  if (cancelled) return 'cancelled'
  if (error) return 'failed'
  const failed = results.filter((r) => r.status === 'failed').length
  const succeeded = results.filter((r) => r.status === 'success').length
  if (failed === 0) return 'success'
  return succeeded > 0 ? 'partial' : 'failed'
}

export class JobManager {
  private jobs = new Map<string, RunningJob>()

  constructor(
    private readonly emit: (update: JobUpdate) => void,
    private readonly onFinished: (job: FinishedJob) => Promise<void> | void
  ) {}

  get runningCount(): number {
    return this.jobs.size
  }

  start(kind: JobKind, title: string, total: number, runner: JobRunner): string {
    const id = randomUUID()
    const controller = new AbortController()
    const job: RunningJob = {
      update: {
        id,
        kind,
        title,
        status: 'running',
        progress: total > 0 ? 0 : null,
        message: null,
        total,
        completed: 0,
        startedAt: Date.now(),
        finishedAt: null,
        newResults: [],
        outputDir: null
      },
      results: [],
      pending: [],
      controller,
      timer: null
    }
    this.jobs.set(id, job)

    const ctx: JobContext = {
      id,
      signal: controller.signal,
      setTotal: (n) => {
        job.update.total = n
        this.schedule(job)
      },
      setProgress: (fraction, message) => {
        job.update.progress = fraction === null ? null : Math.max(0, Math.min(1, fraction))
        if (message !== undefined) job.update.message = message
        this.schedule(job)
      },
      setMessage: (message) => {
        job.update.message = message
        this.schedule(job)
      },
      addResult: (result) => {
        job.results.push(result)
        job.pending.push(result)
        job.update.completed = job.results.length
        if (job.update.total > 0) job.update.progress = Math.min(1, job.update.completed / job.update.total)
        this.schedule(job)
      },
      setOutputDir: (dir) => {
        job.update.outputDir = dir
      }
    }

    // Defer so the caller receives the id before the first event.
    setImmediate(() => void this.run(job, ctx, runner))
    this.emitNow(job)
    return id
  }

  cancel(id: string): boolean {
    const job = this.jobs.get(id)
    if (!job) return false
    job.controller.abort()
    job.update.message = 'Cancelling…'
    this.emitNow(job)
    return true
  }

  cancelAll(): void {
    for (const job of this.jobs.values()) job.controller.abort()
  }

  private async run(job: RunningJob, ctx: JobContext, runner: JobRunner): Promise<void> {
    let outcome: JobOutcome | void = undefined
    let error: unknown = null
    try {
      outcome = await runner(ctx)
    } catch (err) {
      error = err
    }
    const cancelled = job.controller.signal.aborted || error instanceof CancelledError
    const status = decideStatus(job.results, cancelled ? null : error, cancelled)
    const finishedAt = Date.now()

    if (job.timer) clearTimeout(job.timer)
    job.update.status = status
    job.update.finishedAt = finishedAt
    job.update.progress = status === 'success' || status === 'partial' ? 1 : job.update.progress
    job.update.message = null
    job.update.data = outcome?.data
    if (error && !cancelled) job.update.error = error instanceof Error ? error.message : String(error)
    this.emitNow(job)
    this.jobs.delete(job.update.id)

    try {
      await this.onFinished({
        id: job.update.id,
        kind: job.update.kind,
        title: job.update.title,
        status,
        startedAt: job.update.startedAt,
        finishedAt,
        results: job.results,
        outputDir: job.update.outputDir,
        data: outcome?.data,
        undo: outcome?.undo,
        error: job.update.error
      })
    } catch {
      /* history persistence failures must not crash the job pipeline */
    }
  }

  private schedule(job: RunningJob): void {
    if (job.timer) return
    job.timer = setTimeout(() => {
      job.timer = null
      this.emitNow(job)
    }, EMIT_INTERVAL_MS)
  }

  private emitNow(job: RunningJob): void {
    const update: JobUpdate = { ...job.update, newResults: job.pending }
    job.pending = []
    this.emit(update)
  }
}

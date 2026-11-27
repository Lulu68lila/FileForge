import { create } from 'zustand'
import type { ItemResult, JobRequest, JobUpdate } from '@shared/types'
import { api, errorMessage } from '@/lib/api'
import { toolForJobKind } from '@/lib/tools'
import { useSettings } from './settings'
import { useToasts } from './toasts'

export interface JobState extends Omit<JobUpdate, 'newResults'> {
  results: ItemResult[]
}

interface JobsState {
  jobs: Record<string, JobState>
  /** Most recent first. */
  order: string[]
  init(): void
  start(request: JobRequest): Promise<string>
  cancel(id: string): Promise<void>
}

const listeners = new Map<string, (job: JobState) => void>()

/** True when the user is looking at the tool that ran the job (its result panel is visible). */
function isOnJobPage(job: JobState): boolean {
  if (job.kind === 'history.undo') return false
  const route = window.location.hash.replace(/^#/, '').split('?')[0]
  return route === toolForJobKind(job.kind).path
}

function notifyFinished(job: JobState): void {
  const settings = useSettings.getState().settings
  if (!settings?.notifications.inApp) return
  // The tool's own result panel already shows successful results; avoid duplicate noise.
  if ((job.status === 'success' || job.status === 'partial' || job.status === 'cancelled') && isOnJobPage(job)) return
  const succeeded = job.results.filter((r) => r.status === 'success').length
  const failed = job.results.filter((r) => r.status === 'failed').length
  const { push } = useToasts.getState()
  const openFolder = job.outputDir
    ? { label: 'Open folder', run: () => void api.shell.openFolder(job.outputDir as string).catch(() => undefined) }
    : undefined
  switch (job.status) {
    case 'success':
      push({ tone: 'success', title: job.title, description: succeeded ? `${succeeded} item${succeeded === 1 ? '' : 's'} completed` : 'Completed', action: openFolder })
      break
    case 'partial':
      push({ tone: 'warning', title: job.title, description: `${succeeded} succeeded, ${failed} failed`, action: openFolder })
      break
    case 'failed':
      push({ tone: 'error', title: job.title, description: job.error ?? `${failed} item${failed === 1 ? '' : 's'} failed` })
      break
    case 'cancelled':
      push({ tone: 'info', title: job.title, description: 'Cancelled' })
      break
  }
}

export const useJobs = create<JobsState>((set, get) => ({
  jobs: {},
  order: [],

  init() {
    api.jobs.onUpdate((update) => {
      const previous = get().jobs[update.id]
      const { newResults, ...rest } = update
      const job: JobState = { ...rest, results: previous ? [...previous.results, ...newResults] : newResults }
      set({
        jobs: { ...get().jobs, [update.id]: job },
        order: previous ? get().order : [update.id, ...get().order].slice(0, 50)
      })
      if (job.status !== 'running') {
        notifyFinished(job)
        listeners.get(job.id)?.(job)
        listeners.delete(job.id)
      }
    })
  },

  async start(request) {
    try {
      const { id } = await api.jobs.start(request)
      return id
    } catch (error) {
      useToasts.getState().push({ tone: 'error', title: 'Could not start', description: errorMessage(error) })
      throw error
    }
  },

  async cancel(id) {
    await api.jobs.cancel(id)
  }
}))

export function useJob(id: string | null | undefined): JobState | null {
  return useJobs((s) => (id ? (s.jobs[id] ?? null) : null))
}

/** Resolves when the job finishes (or immediately if it already has). */
export function waitForJob(id: string): Promise<JobState> {
  const existing = useJobs.getState().jobs[id]
  if (existing && existing.status !== 'running') return Promise.resolve(existing)
  return new Promise((resolve) => listeners.set(id, resolve))
}

export function isRunning(job: JobState | null): boolean {
  return job?.status === 'running'
}

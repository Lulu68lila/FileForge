import type { HistoryEntry } from '@shared/types'
import type { FinishedJob } from './jobs/jobManager'

/** Converts a finished job into a persisted history entry. */
export function toHistoryEntry(job: FinishedJob): HistoryEntry {
  const inputs = new Set<string>()
  const outputs = new Set<string>()
  let bytesIn = 0
  let bytesOut = 0
  for (const r of job.results) {
    for (const input of r.input.split('\n')) if (input) inputs.add(input)
    if (r.output) outputs.add(r.output)
    if (r.status === 'success') {
      bytesIn += r.inputSize ?? 0
      bytesOut += r.outputSize ?? 0
    }
  }
  const errors = job.results
    .filter((r) => r.status === 'failed')
    .map((r) => `${r.input.split('\n')[0]}: ${r.error ?? 'Failed'}`)
  if (job.error) errors.unshift(job.error)

  const summaryTotal = job.results.length
  return {
    id: job.id,
    kind: job.kind,
    title: job.title,
    status: job.status,
    startedAt: job.startedAt,
    durationMs: job.finishedAt - job.startedAt,
    inputs: [...inputs],
    outputs: [...outputs],
    outputDir: job.outputDir,
    summary: {
      total: summaryTotal,
      succeeded: job.results.filter((r) => r.status === 'success').length,
      failed: job.results.filter((r) => r.status === 'failed').length,
      skipped: job.results.filter((r) => r.status === 'skipped').length,
      bytesIn,
      bytesOut
    },
    errors,
    undo: job.undo
  }
}

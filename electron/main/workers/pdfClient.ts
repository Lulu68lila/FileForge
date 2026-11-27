import { join } from 'node:path'
import { utilityProcess } from 'electron'
import { CancelledError } from '@services/fsUtils'
import type { PdfTask, PdfTaskResults, WorkerMessage } from './pdfProtocol'

const workerPath = join(__dirname, 'pdfWorker.js')

export interface PdfTaskOptions {
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

/** Runs one PDF task in a fresh utility process. Cancelling kills the process. */
export function runPdfTask<K extends PdfTask['op']>(
  task: Extract<PdfTask, { op: K }>,
  options: PdfTaskOptions = {}
): Promise<PdfTaskResults[K]> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new CancelledError())
      return
    }
    const child = utilityProcess.fork(workerPath, [], { serviceName: 'FileForge PDF engine', stdio: 'ignore' })
    let settled = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      options.signal?.removeEventListener('abort', onAbort)
      child.kill()
      fn()
    }
    const onAbort = () => finish(() => reject(new CancelledError()))
    options.signal?.addEventListener('abort', onAbort, { once: true })

    child.on('message', (message: WorkerMessage) => {
      if (message.type === 'progress') options.onProgress?.(message.done, message.total)
      else if (message.type === 'done') finish(() => resolve(message.result as PdfTaskResults[K]))
      else if (message.type === 'error') {
        const error = new Error(message.message)
        error.name = message.name
        finish(() => reject(error))
      }
    })
    child.on('exit', (code) => {
      finish(() => reject(new Error(`The PDF engine stopped unexpectedly (code ${code}). The file may be damaged.`)))
    })
    child.on('spawn', () => child.postMessage(task))
  })
}

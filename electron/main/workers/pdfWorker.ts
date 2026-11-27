/**
 * Utility-process entry point for CPU-heavy PDF work. Running pdf-lib here keeps the
 * main process responsive, lets jobs be cancelled by killing the process, and means a
 * malformed file that crashes the parser cannot take the application down.
 *
 * The main process has already authorized every path in a task.
 */
import type { PdfTask, WorkerMessage } from './pdfProtocol'
import { runPdfTaskInProcess } from './pdfTasks'

const port = process.parentPort

function send(message: WorkerMessage): void {
  port.postMessage(message)
}

port.on('message', (event) => {
  const task = event.data as PdfTask
  runPdfTaskInProcess(task, send)
    .then((result) => send({ type: 'done', result }))
    .catch((error: unknown) => {
      const err = error instanceof Error ? error : new Error(String(error))
      send({ type: 'error', name: err.name, message: err.message })
    })
})

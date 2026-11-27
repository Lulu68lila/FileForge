/**
 * PDF task implementations executed inside the utility process (see pdfWorker.ts).
 * Kept free of Electron APIs so they can be exercised directly in tests.
 */
import { readFile, writeFile } from 'node:fs/promises'
import {
  buildFromPlan,
  getPdfInfo,
  imagesToPdf,
  mergePdfs,
  optimizePdf,
  splitPdf,
  type EmbeddableImage
} from '@services/pdfService'
import { toEmbeddable } from '@services/imageService'
import type { PdfTask, WorkerMessage } from './pdfProtocol'

export async function runPdfTaskInProcess(task: PdfTask, send: (message: WorkerMessage) => void = () => undefined): Promise<unknown> {
  switch (task.op) {
    case 'info':
      return getPdfInfo(await readFile(task.path), task.path)
    case 'merge': {
      const sources: Uint8Array[] = []
      for (const input of task.inputs) sources.push(await readFile(input))
      const bytes = await mergePdfs(sources, (done) => send({ type: 'progress', done, total: task.inputs.length }))
      await writeFile(task.output, bytes)
      return { size: bytes.length }
    }
    case 'build': {
      const bytes = await buildFromPlan(await readFile(task.input), task.plan)
      await writeFile(task.output, bytes)
      return { size: bytes.length }
    }
    case 'split': {
      const outputs = await splitPdf(await readFile(task.input), task.groups, (done) =>
        send({ type: 'progress', done, total: task.groups.length })
      )
      const sizes: number[] = []
      for (let i = 0; i < outputs.length; i++) {
        await writeFile(task.outputs[i], outputs[i])
        sizes.push(outputs[i].length)
      }
      return { sizes }
    }
    case 'optimize': {
      const bytes = await optimizePdf(await readFile(task.input))
      await writeFile(task.output, bytes)
      return { size: bytes.length }
    }
    case 'imagesToPdf': {
      const images: EmbeddableImage[] = []
      const failed: { path: string; error: string }[] = []
      for (let i = 0; i < task.inputs.length; i++) {
        try {
          images.push(await toEmbeddable(task.inputs[i]))
        } catch (error) {
          failed.push({ path: task.inputs[i], error: (error as Error).message })
        }
        send({ type: 'progress', done: i + 1, total: task.inputs.length * 2 })
      }
      if (images.length === 0) throw new Error('None of the selected images could be read')
      const bytes = await imagesToPdf(images, task.options, (done) =>
        send({ type: 'progress', done: task.inputs.length + done, total: task.inputs.length * 2 })
      )
      await writeFile(task.output, bytes)
      return { size: bytes.length, failed }
    }
  }
}

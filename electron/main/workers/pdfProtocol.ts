/** Messages exchanged between the main process and the PDF utility process. */
import type { PdfInfo } from '@shared/types'
import type { PagePlanItem } from '@services/pdfService'

export type PdfTask =
  | { op: 'info'; path: string }
  | { op: 'merge'; inputs: string[]; output: string }
  | { op: 'build'; input: string; plan: PagePlanItem[]; output: string }
  | { op: 'split'; input: string; groups: number[][]; outputs: string[] }
  | { op: 'optimize'; input: string; output: string }
  | { op: 'pageCount'; path: string }
  | { op: 'pdfText'; input: string; output: string }
  | { op: 'pdfImages'; input: string; outputs: string[]; format: 'png' | 'jpeg'; scale: number }
  | {
      op: 'imagesToPdf'
      inputs: string[]
      options: { pageSize: 'image' | 'a4' | 'letter'; margin: number }
      output: string
    }

export interface PdfTaskResults {
  info: PdfInfo
  merge: { size: number }
  build: { size: number }
  split: { sizes: number[] }
  optimize: { size: number }
  imagesToPdf: { size: number; failed: { path: string; error: string }[] }
  pageCount: { pages: number }
  pdfText: { size: number }
  pdfImages: { sizes: number[] }
}

export type WorkerMessage =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; result: unknown }
  | { type: 'error'; name: string; message: string }

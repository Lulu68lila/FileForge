import { ArrowRight } from 'lucide-react'
import type { HistoryEntry } from '@shared/types'
import { basename, formatBytes } from '@shared/format'
import { extensionOf } from '@shared/fileTypes'
import { cn } from '@/lib/cn'

/**
 * FileForge's signature detail: a quiet mono tag showing what a job did to a file,
 * "PNG → WEBP" or "12 MB → 3.1 MB". Used wherever a file is transformed.
 */
export function TransformTag({ from, to, className }: { from: string; to: string; className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1 font-mono text-[11px] whitespace-nowrap text-muted tabular', className)}>
      {from}
      <ArrowRight size={10} strokeWidth={1.5} aria-label="to" />
      <span className="text-fg">{to}</span>
    </span>
  )
}

const label = (ext: string) => (ext === 'jpeg' ? 'JPG' : ext === 'tif' ? 'TIFF' : ext.toUpperCase())

/** Derives the tag for a history entry, or null when nothing was transformed. */
export function transformOf(entry: HistoryEntry, output?: string): { from: string; to: string } | null {
  const out = output ?? entry.outputs[0]
  const input = entry.inputs[0]
  if (!out || !input) return null
  const fromExt = extensionOf(basename(input))
  const toExt = extensionOf(basename(out))
  const singleInput = entry.inputs.length === 1
  if (fromExt && toExt && fromExt !== toExt && !entry.kind.startsWith('zip') && !entry.kind.startsWith('rename')) {
    if (singleInput) return { from: label(fromExt), to: label(toExt) }
    const exts = new Set(entry.inputs.map((p) => extensionOf(basename(p))))
    return { from: exts.size === 1 ? `${entry.inputs.length} ${label(fromExt)}` : `${entry.inputs.length} files`, to: label(toExt) }
  }
  const before = formatBytes(entry.summary.bytesIn)
  const after = formatBytes(entry.summary.bytesOut)
  if (entry.summary.bytesIn > 0 && entry.summary.bytesOut > 0 && before !== after) return { from: before, to: after }
  return null
}

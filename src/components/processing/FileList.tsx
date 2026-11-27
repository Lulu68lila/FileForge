import { memo, useState, type ReactNode } from 'react'
import { Archive, File, FileText, Folder, Image as ImageIcon, X } from 'lucide-react'
import type { FileEntry } from '@shared/types'
import { formatBytes, dirname } from '@shared/format'
import { isImageExtension } from '@shared/fileTypes'
import { cn } from '@/lib/cn'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/Button'

export function FileIcon({ entry, size = 32, thumbnail = true }: { entry: Pick<FileEntry, 'path' | 'ext' | 'isDirectory'>; size?: number; thumbnail?: boolean }) {
  const [failed, setFailed] = useState(false)
  const box = { width: size, height: size }
  if (thumbnail && !entry.isDirectory && isImageExtension(entry.ext) && !failed) {
    return (
      <img
        src={api.files.mediaUrl(entry.path, size * 2)}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        style={box}
        className="shrink-0 rounded-md border border-line object-cover checkerboard"
      />
    )
  }
  const Icon = entry.isDirectory ? Folder : entry.ext === 'pdf' ? FileText : entry.ext === 'zip' ? Archive : isImageExtension(entry.ext) ? ImageIcon : File
  const tint = entry.isDirectory ? 'text-warning' : entry.ext === 'pdf' ? 'text-danger' : entry.ext === 'zip' ? 'text-accent-text' : 'text-muted'
  return (
    <div style={box} className="flex shrink-0 items-center justify-center rounded-md border border-line bg-sunken">
      <Icon size={Math.round(size * 0.5)} strokeWidth={1.7} className={tint} />
    </div>
  )
}

const FileRow = memo(function FileRow({
  entry,
  onRemove,
  extra,
  disabled
}: {
  entry: FileEntry
  onRemove?: (entry: FileEntry) => void
  extra?: ReactNode
  disabled?: boolean
}) {
  return (
    <li className="group flex items-center gap-3 px-3 py-2 hover:bg-hover">
      <FileIcon entry={entry} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] text-fg" title={entry.path}>
          {entry.name}
        </p>
        <p className="truncate text-xs text-subtle">{dirname(entry.path)}</p>
      </div>
      {extra}
      <span className="w-16 shrink-0 text-right text-xs text-muted tabular">{entry.isDirectory ? 'Folder' : formatBytes(entry.size)}</span>
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove ${entry.name}`}
          disabled={disabled}
          onClick={() => onRemove(entry)}
          className="rounded p-1 text-subtle opacity-0 group-hover:opacity-100 hover:bg-active hover:text-fg focus-visible:opacity-100 disabled:hidden"
        >
          <X size={14} />
        </button>
      )}
    </li>
  )
})

export function FileList({
  files,
  onRemove,
  onClear,
  renderExtra,
  disabled,
  maxHeight = 340,
  title = 'Files'
}: {
  files: FileEntry[]
  onRemove?: (entry: FileEntry) => void
  onClear?: () => void
  renderExtra?: (entry: FileEntry) => ReactNode
  disabled?: boolean
  maxHeight?: number
  title?: string
}) {
  const total = files.reduce((n, f) => n + f.size, 0)
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-raised">
      <div className="flex h-10 items-center justify-between border-b border-line px-3">
        <p className="text-xs text-muted">
          <span className="font-medium text-fg">
            {files.length.toLocaleString()} {title.toLowerCase()}
          </span>
          {total > 0 && <span className="tabular"> · {formatBytes(total)}</span>}
        </p>
        {onClear && (
          <Button size="sm" variant="ghost" onClick={onClear} disabled={disabled}>
            Clear all
          </Button>
        )}
      </div>
      <ul className={cn('divide-y divide-line overflow-y-auto')} style={{ maxHeight }}>
        {files.slice(0, 2000).map((entry) => (
          <FileRow key={entry.path} entry={entry} onRemove={onRemove} extra={renderExtra?.(entry)} disabled={disabled} />
        ))}
      </ul>
      {files.length > 2000 && <p className="border-t border-line px-3 py-2 text-xs text-subtle">Showing the first 2,000 of {files.length.toLocaleString()} files.</p>}
    </div>
  )
}

/** Merges new entries into a list without duplicates (case-insensitive paths). */
export function mergeEntries(current: FileEntry[], incoming: FileEntry[]): FileEntry[] {
  const seen = new Set(current.map((f) => f.path.toLowerCase()))
  const merged = [...current]
  for (const entry of incoming) {
    const key = entry.path.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      merged.push(entry)
    }
  }
  return merged
}

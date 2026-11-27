import { useRef, useState, type ReactNode } from 'react'
import { FolderOpen, Upload } from 'lucide-react'
import type { FileEntry, FileFilterId } from '@shared/types'
import { cn } from '@/lib/cn'
import { api, errorMessage } from '@/lib/api'
import { toast } from '@/stores/toasts'
import { Button } from '@/components/ui/Button'

export interface DropZoneProps {
  /** Lower-case extensions without dots; empty = any file. */
  accept: string[]
  filter: FileFilterId
  onFiles: (files: FileEntry[]) => void
  /** When true, dropped/picked folders are expanded into the matching files they contain. */
  expandFolders?: boolean
  /** When true, folders are returned as entries (for tools that work on folders). */
  allowFolders?: boolean
  foldersOnly?: boolean
  multiple?: boolean
  title?: ReactNode
  hint?: ReactNode
  compact?: boolean
  className?: string
}

/** Resolves dropped or picked entries into what the tool accepts, reporting what was ignored. */
async function normalizeEntries(entries: FileEntry[], props: DropZoneProps): Promise<FileEntry[]> {
  const accept = new Set(props.accept)
  const accepted: FileEntry[] = []
  let ignored = 0
  const folders = entries.filter((e) => e.isDirectory)
  for (const entry of entries) {
    if (entry.isDirectory) {
      if (props.allowFolders || props.foldersOnly) accepted.push(entry)
      else if (!props.expandFolders) ignored++
      continue
    }
    if (props.foldersOnly) {
      ignored++
      continue
    }
    if (accept.size === 0 || accept.has(entry.ext)) accepted.push(entry)
    else ignored++
  }
  if (props.expandFolders && !props.allowFolders && folders.length > 0) {
    const expanded = await api.files.expand(
      folders.map((f) => f.path),
      { extensions: props.accept, recursive: true }
    )
    accepted.push(...expanded)
  }
  if (ignored > 0) {
    toast.warning(
      `${ignored} item${ignored === 1 ? '' : 's'} ignored`,
      props.foldersOnly ? 'This tool works on folders.' : `Supported: ${props.accept.map((e) => e.toUpperCase()).join(', ') || 'any file'}`
    )
  }
  return props.multiple === false ? accepted.slice(0, 1) : accepted
}

export function DropZone(props: DropZoneProps) {
  const { filter, multiple = true, title, hint, compact, className, foldersOnly, allowFolders, onFiles } = props
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const depth = useRef(0)

  const handle = async (load: () => Promise<FileEntry[]>) => {
    setBusy(true)
    try {
      const entries = await load()
      if (entries.length === 0) return
      const files = await normalizeEntries(entries, props)
      if (files.length > 0) onFiles(files)
    } catch (error) {
      toast.error('Could not add files', errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const browseFiles = () => handle(() => api.dialog.openFiles({ filter, multiple }))
  const browseFolder = () =>
    handle(async () => {
      const folder = await api.dialog.openFolder({ purpose: 'input' })
      return folder ? [folder] : []
    })

  return (
    <div
      onDragEnter={(e) => {
        e.preventDefault()
        depth.current++
        setOver(true)
      }}
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        depth.current = 0
        setOver(false)
        const dropped = Array.from(e.dataTransfer.files)
        void handle(() => api.files.fromDrop(dropped))
      }}
      className={cn(
        'group relative flex flex-col items-center justify-center rounded-xl border border-dashed text-center transition-[background-color,border-color] duration-150',
        compact ? 'gap-2 px-4 py-5' : 'gap-3 px-6 py-10',
        over ? 'border-accent bg-accent-soft' : 'border-line-strong bg-sunken/60 hover:border-muted/50',
        className
      )}
    >
      {!compact && (
        <div
          className={cn(
            'flex h-11 w-11 items-center justify-center rounded-xl border transition-colors',
            over ? 'border-accent/40 bg-accent text-accent-fg' : 'border-line bg-raised text-muted'
          )}
        >
          {foldersOnly ? <FolderOpen size={20} strokeWidth={1.7} /> : <Upload size={20} strokeWidth={1.7} />}
        </div>
      )}
      <div>
        <p className="text-[13px] font-medium text-fg">
          {over ? 'Release to add' : (title ?? (foldersOnly ? 'Drop a folder here' : multiple ? 'Drop files here' : 'Drop a file here'))}
        </p>
        {hint && <p className="mt-1 text-xs text-subtle">{hint}</p>}
      </div>
      <div className="flex items-center gap-2">
        {!foldersOnly && (
          <Button size="sm" variant="secondary" onClick={browseFiles} loading={busy}>
            {multiple ? 'Browse files' : 'Browse'}
          </Button>
        )}
        {(foldersOnly || allowFolders || props.expandFolders) && (
          <Button size="sm" variant={foldersOnly ? 'secondary' : 'ghost'} icon={FolderOpen} onClick={browseFolder} loading={foldersOnly && busy}>
            {foldersOnly ? 'Choose folder' : 'Add folder'}
          </Button>
        )}
      </div>
    </div>
  )
}

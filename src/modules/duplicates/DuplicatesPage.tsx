import { useMemo, useState } from 'react'
import { create } from 'zustand'
import { ChevronDown, Copy, ExternalLink, Folder, FolderPlus, ScanSearch, Trash, X } from 'lucide-react'
import type { DuplicateGroup, DuplicateScanResult, FileEntry } from '@shared/types'
import { basename, dirname, formatBytes, formatDateTime } from '@shared/format'
import { extensionOf } from '@shared/fileTypes'
import { cn } from '@/lib/cn'
import { api, errorMessage } from '@/lib/api'
import { useT } from '@/i18n'
import { useJob, useJobs, waitForJob } from '@/stores/jobs'
import { confirm } from '@/stores/confirm'
import { toast } from '@/stores/toasts'
import { Badge, Card, CardHeader, EmptyState, PageHeader } from '@/components/ui/Surface'
import { Button, IconButton } from '@/components/ui/Button'
import { Checkbox, Field, Select, Switch, TextInput } from '@/components/ui/Controls'
import { DropZone } from '@/components/processing/DropZone'
import { mergeEntries, FileIcon } from '@/components/processing/FileList'
import { JobPanel, revealSafe } from '@/components/processing/JobPanel'

interface DuplicatesState {
  folders: FileEntry[]
  minSize: string
  includeHidden: boolean
  extensions: string
  scanJob: string | null
  trashJob: string | null
  result: DuplicateScanResult | null
  selected: string[]
  set(patch: Partial<Omit<DuplicatesState, 'set'>>): void
}

const useDuplicates = create<DuplicatesState>((set) => ({
  folders: [],
  minSize: '1',
  includeHidden: false,
  extensions: '',
  scanJob: null,
  trashJob: null,
  result: null,
  selected: [],
  set: (patch) => set(patch)
}))

const MIN_SIZES = [
  { value: '1', label: 'Any size' },
  { value: '10240', label: 'Over 10 KB' },
  { value: '1048576', label: 'Over 1 MB' },
  { value: '10485760', label: 'Over 10 MB' },
  { value: '104857600', label: 'Over 100 MB' }
]

export default function DuplicatesPage() {
  const t = useT()
  const s = useDuplicates()
  const start = useJobs((st) => st.start)
  const scanJob = useJob(s.scanJob)
  const trashJob = useJob(s.trashJob)
  const scanning = scanJob?.status === 'running'
  const trashing = trashJob?.status === 'running'
  const selected = useMemo(() => new Set(s.selected.map((p) => p.toLowerCase())), [s.selected])

  const selectedBytes = useMemo(() => {
    let total = 0
    for (const group of s.result?.groups ?? []) for (const f of group.files) if (selected.has(f.path.toLowerCase())) total += group.size
    return total
  }, [s.result, selected])

  const scan = async () => {
    try {
      const extensions = s.extensions
        .split(/[,\s]+/)
        .map((e) => e.trim().replace(/^\./, '').toLowerCase())
        .filter(Boolean)
      const id = await start({ kind: 'duplicates.scan', folders: s.folders.map((f) => f.path), minSize: Number(s.minSize), includeHidden: s.includeHidden, extensions })
      s.set({ scanJob: id, result: null, selected: [], trashJob: null })
      const done = await waitForJob(id)
      if (done.data?.type === 'duplicates') s.set({ result: done.data.result })
    } catch {
      /* toast shown */
    }
  }

  /** Selects every copy except one keeper per group, across ALL groups (not only those shown). */
  const autoSelect = (keep: KeepRule) => {
    if (!s.result) return
    const picks: string[] = []
    for (const group of s.result.groups) {
      const keeper = pickKeeper(group, keep)
      for (const f of group.files) if (f !== keeper) picks.push(f.path)
    }
    s.set({ selected: picks })
  }

  const toggle = (path: string) => {
    const key = path.toLowerCase()
    if (selected.has(key)) {
      const index = s.selected.findIndex((p) => p.toLowerCase() === key)
      s.set({ selected: [...s.selected.slice(0, index), ...s.selected.slice(index + 1)] })
    } else s.set({ selected: [...s.selected, path] })
  }

  const fullySelectedGroups = (s.result?.groups ?? []).filter((g) => g.files.every((f) => selected.has(f.path.toLowerCase())))

  const trash = async () => {
    if (fullySelectedGroups.length > 0) {
      toast.warning('Keep at least one copy', `${fullySelectedGroups.length} group${fullySelectedGroups.length === 1 ? ' has' : 's have'} every copy selected. Deselect one file in each to keep it.`)
      return
    }
    const ok = await confirm({
      title: `Move ${s.selected.length} file${s.selected.length === 1 ? '' : 's'} to the Recycle Bin?`,
      description: `This frees about ${formatBytes(selectedBytes)}. At least one copy of every file is kept, and you can restore moved files from the Recycle Bin.`,
      confirmLabel: 'Move to Recycle Bin',
      tone: 'danger'
    })
    if (!ok) return
    try {
      const id = await start({ kind: 'duplicates.trash', paths: s.selected, confirmed: true })
      s.set({ trashJob: id })
      const done = await waitForJob(id)
      if (done.data?.type === 'trash') {
        const gone = new Set(done.data.trashed.map((p) => p.toLowerCase()))
        const groups = (s.result?.groups ?? [])
          .map((g) => ({ ...g, files: g.files.filter((f) => !gone.has(f.path.toLowerCase())) }))
          .filter((g) => g.files.length > 1)
        const result = s.result ? { ...s.result, groups, wastedBytes: groups.reduce((n, g) => n + g.size * (g.files.length - 1), 0) } : null
        s.set({ result, selected: s.selected.filter((p) => !gone.has(p.toLowerCase())) })
      }
    } catch {
      /* toast shown */
    }
  }

  return (
    <div>
      <PageHeader icon={Copy} title={t('nav.duplicates')} description={t('tool.duplicates.description')} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex flex-col gap-4 lg:sticky lg:top-0 lg:self-start">
          <Card>
            <CardHeader title="Folders to scan" description="Sub-folders are included" />
            {s.folders.length === 0 ? (
              <DropZone accept={[]} filter="any" foldersOnly compact title="Drop folders here" onFiles={(folders) => s.set({ folders: mergeEntries(s.folders, folders) })} />
            ) : (
              <div className="flex flex-col gap-2">
                <ul className="flex flex-col gap-1">
                  {s.folders.map((folder) => (
                    <li key={folder.path} className="flex items-center gap-2 rounded-md border border-line bg-surface px-2.5 py-1.5">
                      <Folder size={14} className="shrink-0 text-warning" />
                      <span className="min-w-0 flex-1 truncate text-[13px] text-fg" title={folder.path}>
                        {folder.path}
                      </span>
                      <button
                        type="button"
                        aria-label="Remove folder"
                        disabled={scanning}
                        onClick={() => s.set({ folders: s.folders.filter((f) => f.path !== folder.path) })}
                        className="rounded p-0.5 text-subtle hover:bg-hover hover:text-fg"
                      >
                        <X size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={FolderPlus}
                  onClick={async () => {
                    try {
                      const folder = await api.dialog.openFolder({ purpose: 'input' })
                      if (folder) s.set({ folders: mergeEntries(s.folders, [folder]) })
                    } catch (error) {
                      toast.error('Could not add folder', errorMessage(error))
                    }
                  }}
                >
                  Add another folder
                </Button>
              </div>
            )}
          </Card>
          <Card>
            <CardHeader title="Options" />
            <div className="flex flex-col gap-4">
              <Field label="Minimum file size">
                <Select value={s.minSize} onChange={(minSize) => s.set({ minSize })} options={MIN_SIZES} ariaLabel="Minimum file size" />
              </Field>
              <Field label="Only these extensions" hint="Leave empty to compare all files">
                <TextInput value={s.extensions} placeholder="e.g. jpg, png, mp4" onChange={(e) => s.set({ extensions: e.target.value })} />
              </Field>
              <Switch label="Include hidden files" checked={s.includeHidden} onChange={(includeHidden) => s.set({ includeHidden })} />
              <Button variant="primary" size="lg" block icon={ScanSearch} disabled={s.folders.length === 0 || scanning || trashing} onClick={() => void scan()}>
                {scanning ? 'Scanning…' : 'Scan for duplicates'}
              </Button>
              <p className="text-xs text-subtle">Files are compared by size, then by SHA-256 hash of their full contents. Names don't matter.</p>
            </div>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <JobPanel
            jobId={s.scanJob}
            onDismiss={() => s.set({ scanJob: null })}
            successNote={(j) => (j.data?.type === 'duplicates' ? `${j.data.result.groups.length} duplicate group${j.data.result.groups.length === 1 ? '' : 's'} found` : null)}
          />
          {s.result ? (
            <Results
              result={s.result}
              selected={selected}
              selectedCount={s.selected.length}
              selectedBytes={selectedBytes}
              fullGroups={fullySelectedGroups.length}
              trashing={trashing}
              onTrash={() => void trash()}
              onToggle={toggle}
              onAutoSelect={autoSelect}
              onClear={() => s.set({ selected: [] })}
            />
          ) : (
            !scanning && (
              <Card>
                <EmptyState
                  icon={ScanSearch}
                  title="No scan yet"
                  description="Choose one or more folders and start a scan. Nothing is deleted automatically — you decide which copies go to the Recycle Bin."
                />
              </Card>
            )
          )}
          <JobPanel jobId={s.trashJob} onDismiss={() => s.set({ trashJob: null })} />
        </div>
      </div>

    </div>
  )
}

type KeepRule = 'oldest' | 'newest' | 'shortest'

function pickKeeper(group: DuplicateGroup, keep: KeepRule): DuplicateGroup['files'][number] {
  const files = [...group.files]
  if (keep === 'shortest') return files.sort((a, b) => a.path.length - b.path.length || a.modified - b.modified)[0]
  files.sort((a, b) => a.modified - b.modified)
  return keep === 'oldest' ? files[0] : files[files.length - 1]
}

const PAGE = 100

function Results({
  result,
  selected,
  selectedCount,
  selectedBytes,
  fullGroups,
  trashing,
  onTrash,
  onToggle,
  onAutoSelect,
  onClear
}: {
  result: DuplicateScanResult
  selected: Set<string>
  selectedCount: number
  selectedBytes: number
  fullGroups: number
  trashing: boolean
  onTrash: () => void
  onToggle: (path: string) => void
  onAutoSelect: (keep: KeepRule) => void
  onClear: () => void
}) {
  const [visible, setVisible] = useState(PAGE)
  const copies = result.groups.reduce((n, g) => n + g.files.length, 0)
  return (
    <>
      <div className="grid grid-cols-4 gap-3">
        {[
          ['Files scanned', result.filesScanned.toLocaleString()],
          ['Duplicate groups', result.groups.length.toLocaleString()],
          ['Duplicate copies', (copies - result.groups.length).toLocaleString()],
          ['Reclaimable', formatBytes(result.wastedBytes)]
        ].map(([label, value]) => (
          <Card key={label} className="py-3">
            <p className="text-xs text-subtle">{label}</p>
            <p className="mt-0.5 font-display text-[19px] font-medium text-fg tabular">{value}</p>
          </Card>
        ))}
      </div>
      {result.unreadable > 0 && <p className="text-xs text-warning">{result.unreadable} file(s) or folder(s) could not be read (permissions or in use) and were skipped.</p>}
      {result.groups.length === 0 ? (
        <Card>
          <EmptyState icon={Copy} title="No duplicates found" description="Every file in the scanned folders is unique" />
        </Card>
      ) : (
        <>
          {/* Action bar sits above the groups and stays visible while scrolling (not under notifications). */}
          <div className="sticky top-0 z-20 -mx-1 flex flex-col gap-2 rounded-xl border border-line-strong bg-raised px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted">Select every copy except, in each group:</span>
              <Button size="sm" onClick={() => onAutoSelect('oldest')}>
                All but the oldest
              </Button>
              <Button size="sm" onClick={() => onAutoSelect('newest')}>
                All but the newest
              </Button>
              <Button size="sm" onClick={() => onAutoSelect('shortest')}>
                All but the shortest path
              </Button>
              {selectedCount > 0 && (
                <Button size="sm" variant="ghost" onClick={onClear}>
                  Clear selection
                </Button>
              )}
            </div>
            <div className="flex items-center gap-4 border-t border-line pt-2">
              <span className="text-[13px] text-fg" aria-live="polite">
                {selectedCount > 0 ? (
                  <>
                    <span className="font-medium tabular">{selectedCount.toLocaleString()}</span> selected · <span className="tabular">{formatBytes(selectedBytes)}</span>
                  </>
                ) : (
                  <span className="text-muted">Nothing selected</span>
                )}
              </span>
              {fullGroups > 0 && <span className="text-xs text-warning">Every copy is selected in {fullGroups} group(s)</span>}
              <Button className="ml-auto" variant="danger" icon={Trash} disabled={selectedCount === 0 || trashing} onClick={onTrash}>
                Move to Recycle Bin
              </Button>
            </div>
          </div>
          <div className="flex flex-col gap-3">
            {result.groups.slice(0, visible).map((group) => (
              <GroupCard key={group.hash} group={group} selected={selected} onToggle={onToggle} defaultOpen={result.groups.length <= 50} />
            ))}
          </div>
          {result.groups.length > visible && (
            <div className="flex items-center justify-center gap-2">
              <Button variant="secondary" onClick={() => setVisible((v) => v + PAGE)}>
                Show {Math.min(PAGE, result.groups.length - visible)} more groups
              </Button>
              <Button variant="ghost" onClick={() => setVisible(result.groups.length)}>
                Show all {result.groups.length.toLocaleString()}
              </Button>
            </div>
          )}
        </>
      )}
    </>
  )
}

function GroupCard({
  group,
  selected,
  onToggle,
  defaultOpen
}: {
  group: DuplicateGroup
  selected: Set<string>
  onToggle: (path: string) => void
  defaultOpen: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const first = group.files[0]
  const allSelected = group.files.every((f) => selected.has(f.path.toLowerCase()))
  return (
    <Card padded={false} className={cn('overflow-hidden', allSelected && 'border-warning/50')}>
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-hover" aria-expanded={open}>
        <FileIcon entry={{ path: first.path, ext: extensionOf(basename(first.path)), isDirectory: false }} size={28} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-fg">{basename(first.path)}</p>
          <p className="text-[11px] text-subtle">
            SHA-256 <span className="font-mono">{group.hash.slice(0, 12)}…</span>
          </p>
        </div>
        <Badge>{group.files.length} copies</Badge>
        <span className="w-20 text-right text-xs text-muted tabular">{formatBytes(group.size)} each</span>
        <span className="w-24 text-right text-xs text-warning tabular">{formatBytes(group.size * (group.files.length - 1))} extra</span>
        <ChevronDown size={14} className={cn('text-subtle transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <ul className="divide-y divide-line border-t border-line">
          {group.files.map((file) => {
            const isSelected = selected.has(file.path.toLowerCase())
            return (
              <li key={file.path} className={cn('flex items-center gap-3 px-4 py-2', isSelected ? 'bg-danger-soft' : 'hover:bg-hover')}>
                <Checkbox checked={isSelected} onChange={() => onToggle(file.path)} ariaLabel={`Select ${file.path}`} />
                <div className="min-w-0 flex-1 cursor-default" onClick={() => onToggle(file.path)}>
                  <p className="truncate text-[13px] text-fg">{basename(file.path)}</p>
                  <p className="truncate text-[11px] text-subtle" title={file.path}>
                    {dirname(file.path)}
                  </p>
                </div>
                <span className="shrink-0 text-xs text-muted tabular">{formatDateTime(file.modified)}</span>
                <IconButton icon={ExternalLink} size="sm" label="Show in folder" onClick={() => void revealSafe(file.path)} />
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

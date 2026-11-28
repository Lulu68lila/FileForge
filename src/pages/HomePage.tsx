import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeftRight,
  ArrowRight,
  Combine,
  Copy,
  FileArchive,
  HardDrive,
  ImageDown,
  RotateCcwClock,
  Star,
  TextCursorInput,
  type LucideIcon
} from 'lucide-react'
import type { HistoryEntry, StorageInfo } from '@shared/types'
import { basename, formatBytes, formatRelative } from '@shared/format'
import { extensionOf } from '@shared/fileTypes'
import { cn } from '@/lib/cn'
import { api } from '@/lib/api'
import { useT } from '@/i18n'
import { TOOLS, toolForJobKind } from '@/lib/tools'
import { useSettings } from '@/stores/settings'
import { useHistory } from '@/stores/ui'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader, EmptyState, ProgressBar } from '@/components/ui/Surface'
import { Checkbox } from '@/components/ui/Controls'
import { Dialog } from '@/components/ui/Dialog'
import { FileIcon } from '@/components/processing/FileList'
import { revealSafe } from '@/components/processing/JobPanel'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TransformTag, transformOf } from '@/components/ui/TransformTag'
import { isImageExtension } from '@shared/fileTypes'

// Each action shows what it does to a file, in the app's before → after form.
const QUICK_ACTIONS: { label: string; from: string; to: string; path: string; icon: LucideIcon }[] = [
  { label: 'Convert images', from: 'PNG', to: 'WEBP', path: '/converter', icon: ArrowLeftRight },
  { label: 'Merge PDFs', from: '3 PDF', to: '1 PDF', path: '/pdf?tab=merge', icon: Combine },
  { label: 'Compress images', from: '4.2 MB', to: '1.1 MB', path: '/images', icon: ImageDown },
  { label: 'Create a ZIP', from: '12 files', to: 'ZIP', path: '/compression', icon: FileArchive },
  { label: 'Rename files', from: 'IMG_2041', to: 'Trip-001', path: '/renamer', icon: TextCursorInput },
  { label: 'Find duplicates', from: '2 copies', to: 'Recycle Bin', path: '/duplicates', icon: Copy }
]

const SAVING_KINDS = new Set(['image.process', 'convert.images', 'pdf.compress', 'duplicates.trash'])

function useStats(entries: HistoryEntry[]) {
  return useMemo(() => {
    const finished = entries.filter((e) => e.status !== 'running')
    const files = finished.reduce((n, e) => n + e.summary.succeeded, 0)
    const saved = finished.reduce((n, e) => (SAVING_KINDS.has(e.kind) ? n + Math.max(0, e.summary.bytesIn - e.summary.bytesOut) : n), 0)
    const ok = finished.filter((e) => e.status === 'success').length
    const today = finished.filter((e) => new Date(e.startedAt).toDateString() === new Date().toDateString()).length
    const dayAgo = Date.now() - 86_400_000
    const recentIssues = finished.filter((e) => e.startedAt > dayAgo && (e.status === 'failed' || e.status === 'partial')).length
    const filesToday = finished.filter((e) => new Date(e.startedAt).toDateString() === new Date().toDateString()).reduce((n, e) => n + e.summary.succeeded, 0)
    const issues = finished.length - ok
    return { operations: finished.length, files, saved, successRate: finished.length ? (ok / finished.length) * 100 : null, today, recentIssues, filesToday, issues }
  }, [entries])
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-subtle">{label}</p>
      <p className="mt-1 font-display text-[20px] leading-none font-medium text-fg tabular">{value}</p>
      {hint && <p className="mt-1.5 truncate text-xs text-subtle">{hint}</p>}
    </div>
  )
}

export function HomePage() {
  const t = useT()
  const navigate = useNavigate()
  const settings = useSettings((s) => s.settings)
  const update = useSettings((s) => s.update)
  const entries = useHistory((s) => s.entries)
  const stats = useStats(entries)
  const [storage, setStorage] = useState<StorageInfo[] | null>(null)
  const [managing, setManaging] = useState(false)

  useEffect(() => {
    api.storage.info().then(setStorage, () => setStorage([]))
  }, [settings?.defaultOutputDir])

  const favorites = TOOLS.filter((tool) => settings?.favorites.includes(tool.id))
  const recentFiles = useMemo(() => {
    const seen = new Set<string>()
    const out: { path: string; at: number; entry: HistoryEntry }[] = []
    for (const e of entries) {
      if (e.kind === 'duplicates.trash' || e.kind.startsWith('rename') || e.kind.startsWith('organize') || e.kind === 'history.undo') continue
      for (const p of e.outputs) {
        if (!seen.has(p.toLowerCase())) {
          seen.add(p.toLowerCase())
          out.push({ path: p, at: e.startedAt, entry: e })
        }
        if (out.length >= 6) return out
      }
    }
    return out
  }, [entries])

  const toggleFavorite = (id: (typeof TOOLS)[number]['id']) => {
    if (!settings) return
    const next = settings.favorites.includes(id) ? settings.favorites.filter((f) => f !== id) : [...settings.favorites, id]
    void update({ favorites: next })
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex items-end justify-between gap-6">
        <div>
          <h1 className="font-display text-[22px] font-medium text-fg">Home</h1>
          <p className="mt-1 text-[13px] text-muted" aria-live="polite">
            {stats.today > 0 ? `${stats.today} operation${stats.today === 1 ? '' : 's'} today` : 'No operations yet today'}
            {stats.recentIssues > 0 && (
              <>
                {' · '}
                <Link to="/history" className="text-warning underline-offset-2 hover:underline">
                  {stats.recentIssues} with errors in the last 24 hours
                </Link>
              </>
            )}
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-label="Quick actions" className="rounded-xl border border-line bg-raised">
          <ul className="grid h-full grid-cols-1 md:grid-cols-2 md:grid-rows-3">
            {QUICK_ACTIONS.map((action, i) => {
              const Icon = action.icon
              return (
                <li key={action.label} className={cn('border-line', i >= 2 && 'border-t', i % 2 === 1 && 'md:border-l', i === 1 && 'max-md:border-t')}>
                  <Link to={action.path} className="group flex h-full min-h-16 items-center gap-3 px-5 transition-colors duration-150 hover:bg-hover">
                    <Icon size={18} strokeWidth={1.5} className="shrink-0 text-muted transition-colors duration-150 group-hover:text-fg" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-fg">{action.label}</span>
                      <TransformTag from={action.from} to={action.to} className="mt-1" />
                    </span>
                    <ArrowRight size={16} strokeWidth={1.5} className="shrink-0 text-subtle opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>

        <Card className="flex flex-col">
          <CardHeader title="Your activity" description="From local history on this PC" icon={RotateCcwClock} />
          <div className="pb-4">
            <p className="text-xs text-subtle">Space saved</p>
            <p className="mt-1 font-display text-[32px] leading-none font-medium text-accent-text tabular">{formatBytes(stats.saved)}</p>
            <p className="mt-2 text-xs text-subtle">Compressed images and PDFs, removed duplicates</p>
          </div>
          <div className="mt-auto grid grid-cols-3 gap-4 border-t border-line pt-4">
            <Stat label="Operations" value={stats.operations.toLocaleString()} hint={`${stats.today} today`} />
            <Stat label="Files" value={stats.files.toLocaleString()} hint={`${stats.filesToday} today`} />
            <Stat label="Success" value={stats.successRate === null ? '—' : `${Math.round(stats.successRate)}%`} hint={stats.issues ? `${stats.issues} with issues` : 'No failures'} />
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card padded={false}>
          <div className="p-4 pb-0">
            <CardHeader
              title="Recent activity"
              icon={RotateCcwClock}
              actions={
                entries.length > 0 && (
                  <Button size="sm" variant="ghost" iconRight={ArrowRight} onClick={() => navigate('/history')}>
                    View all
                  </Button>
                )
              }
            />
          </div>
          {entries.length === 0 ? (
            <EmptyState compact icon={RotateCcwClock} title="Nothing here yet" description="Operations you run will appear here" className="pb-6" />
          ) : (
            <ul className="divide-y divide-line border-t border-line">
              {entries.slice(0, 6).map((entry) => {
                const Icon = toolForJobKind(entry.kind).icon
                return (
                  <li key={entry.id}>
                    <button type="button" onClick={() => navigate(`/history?id=${entry.id}`)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-hover">
                      <Icon size={15} className="shrink-0 text-muted" />
                      <span className="min-w-0 flex-1 truncate text-[13px] text-fg">{entry.title}</span>
                      <StatusBadge status={entry.status} />
                      <span className="w-20 shrink-0 text-right text-xs text-subtle">{formatRelative(entry.startedAt)}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        <Card padded={false}>
          <div className="p-4 pb-0">
            <CardHeader title="Recently processed files" icon={FileArchive} />
          </div>
          {recentFiles.length === 0 ? (
            <EmptyState compact icon={FileArchive} title="No output files yet" description="Files FileForge creates appear here with a preview" className="pb-6" />
          ) : (
            <ul className="grid grid-cols-3 gap-3 p-4 pt-1">
              {recentFiles.map((file) => {
                const ext = extensionOf(basename(file.path))
                const transform = transformOf(file.entry, file.path)
                return (
                  <li key={file.path}>
                    <button
                      type="button"
                      onClick={() => void revealSafe(file.path)}
                      title={`${file.path} — ${formatRelative(file.at)}`}
                      className="group flex w-full flex-col overflow-hidden rounded-lg border border-line bg-surface text-left transition-colors hover:border-line-strong"
                    >
                      <OutputPreview path={file.path} ext={ext} />
                      <span className="flex flex-col gap-1 px-2.5 py-2">
                        <span className="truncate text-xs text-fg">{basename(file.path)}</span>
                        {transform ? <TransformTag from={transform.from} to={transform.to} /> : <span className="font-mono text-[11px] text-subtle">{ext.toUpperCase() || 'Folder'}</span>}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader
            title="Favorite tools"
            description="Pinned for quick access"
            icon={Star}
            actions={
              <Button size="sm" variant="ghost" onClick={() => setManaging(true)}>
                Customize
              </Button>
            }
          />
          {favorites.length === 0 ? (
            <EmptyState compact icon={Star} title="No favorites yet" description="Pin the tools you use most to keep them one click away" action={<Button size="sm" onClick={() => setManaging(true)}>Choose favorites</Button>} />
          ) : (
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {favorites.map((tool) => {
                const Icon = tool.icon
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => navigate(tool.path)}
                    className="group flex items-start gap-3 rounded-lg border border-line bg-surface p-3 text-left transition-colors hover:border-line-strong hover:bg-hover"
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-muted">
                      <Icon size={16} strokeWidth={1.8} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-[13px] font-medium text-fg">
                        {t(tool.labelKey)}
                        <ArrowRight size={13} className="text-subtle opacity-0 transition-opacity group-hover:opacity-100" />
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-xs text-subtle">{t(tool.descriptionKey)}</p>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </Card>

        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader title="Storage" icon={HardDrive} />
            {storage === null ? (
              <p className="text-xs text-subtle">Reading drive information…</p>
            ) : storage.length === 0 ? (
              <p className="text-xs text-subtle">Drive information is not available on this system.</p>
            ) : (
              <div className="flex flex-col gap-3.5">
                {storage.map((drive) => {
                  const used = drive.total - drive.free
                  const ratio = drive.total ? used / drive.total : 0
                  return (
                    <div key={drive.path}>
                      <div className="mb-1.5 flex items-baseline justify-between text-xs">
                        <span className="font-medium text-fg">{drive.label}</span>
                        <span className="text-subtle tabular">
                          {formatBytes(drive.free)} free of {formatBytes(drive.total)}
                        </span>
                      </div>
                      <ProgressBar value={ratio} tone={ratio > 0.9 ? 'danger' : ratio > 0.75 ? 'warning' : 'accent'} />
                    </div>
                  )
                })}
              </div>
            )}
          </Card>
        </div>
      </div>

      <Dialog open={managing} onClose={() => setManaging(false)} title="Favorite tools" description="Choose the tools pinned on the home screen" width={440} footer={<Button variant="primary" onClick={() => setManaging(false)}>Done</Button>}>
        <ul className="flex flex-col gap-1">
          {TOOLS.map((tool) => {
            const Icon = tool.icon
            const checked = settings?.favorites.includes(tool.id) ?? false
            return (
              <li key={tool.id}>
                <label className={cn('flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-hover')}>
                  <Checkbox checked={checked} onChange={() => toggleFavorite(tool.id)} ariaLabel={t(tool.labelKey)} />
                  <Icon size={15} className="text-muted" />
                  <span className="text-[13px] text-fg">{t(tool.labelKey)}</span>
                </label>
              </li>
            )
          })}
        </ul>
      </Dialog>
    </div>
  )
}

/** Real preview of an output: the image itself, or a quiet document/folder glyph. */
function OutputPreview({ path, ext }: { path: string; ext: string }) {
  const [failed, setFailed] = useState(false)
  if (isImageExtension(ext) && !failed) {
    return (
      <span className="checkerboard block h-24 w-full overflow-hidden">
        <img src={api.files.mediaUrl(path, 320)} alt="" loading="lazy" onError={() => setFailed(true)} className="h-full w-full object-cover" />
      </span>
    )
  }
  return (
    <span className="flex h-24 w-full items-center justify-center bg-sunken">
      <FileIcon entry={{ path, ext, isDirectory: !ext }} size={36} thumbnail={false} />
    </span>
  )
}

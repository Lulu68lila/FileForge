import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FolderOpen, RotateCcwClock, Search, Trash, Undo2 } from 'lucide-react'
import type { HistoryEntry } from '@shared/types'
import { basename, formatBytes, formatDateTime, formatDuration } from '@shared/format'
import { cn } from '@/lib/cn'
import { api, errorMessage } from '@/lib/api'
import { toolForJobKind } from '@/lib/tools'
import { useT } from '@/i18n'
import { useHistory } from '@/stores/ui'
import { useJobs, waitForJob } from '@/stores/jobs'
import { confirm } from '@/stores/confirm'
import { toast } from '@/stores/toasts'
import { useSettings } from '@/stores/settings'
import { Card, EmptyState, KeyValue, PageHeader } from '@/components/ui/Surface'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TransformTag, transformOf } from '@/components/ui/TransformTag'
import { Button } from '@/components/ui/Button'
import { Segmented, Select, TextInput } from '@/components/ui/Controls'
import { Dialog } from '@/components/ui/Dialog'

const KIND_GROUPS: { value: string; label: string }[] = [
  { value: 'all', label: 'All operations' },
  { value: 'convert', label: 'File Converter' },
  { value: 'pdf', label: 'PDF Tools' },
  { value: 'image', label: 'Image Tools' },
  { value: 'zip', label: 'Compression' },
  { value: 'rename', label: 'Batch Renamer' },
  { value: 'duplicates', label: 'Duplicate Finder' },
  { value: 'organize', label: 'File Organizer' },
  { value: 'history', label: 'Undo' }
]

type StatusFilter = 'all' | 'success' | 'issues'

export default function HistoryPage() {
  const t = useT()
  const entries = useHistory((s) => s.entries)
  const loaded = useHistory((s) => s.loaded)
  const historyEnabled = useSettings((s) => s.settings?.history.enabled ?? true)
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [kind, setKind] = useState('all')
  const selectedId = params.get('id')
  const selected = entries.find((e) => e.id === selectedId) ?? null

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return entries.filter((e) => {
      if (kind !== 'all' && !e.kind.startsWith(kind)) return false
      if (status === 'success' && e.status !== 'success') return false
      if (status === 'issues' && e.status === 'success') return false
      if (!q) return true
      return e.title.toLowerCase().includes(q) || e.inputs.some((p) => p.toLowerCase().includes(q)) || e.outputs.some((p) => p.toLowerCase().includes(q))
    })
  }, [entries, kind, query, status])

  const clearAll = async () => {
    const ok = await confirm({
      title: 'Clear all history?',
      description: 'This removes the list of past operations from this PC. Your files are not affected. Undo will no longer be available for past renames and organizations.',
      confirmLabel: 'Clear history',
      tone: 'danger'
    })
    if (ok) {
      await api.history.clear()
      toast.success('History cleared')
    }
  }

  return (
    <div>
      <PageHeader
        icon={RotateCcwClock}
        title={t('nav.history')}
        description={t('tool.history.description')}
        actions={
          entries.length > 0 && (
            <Button variant="secondary" icon={Trash} onClick={() => void clearAll()}>
              Clear history
            </Button>
          )
        }
      />

      {!historyEnabled && (
        <div className="mb-4 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-xs text-warning">
          History is turned off in Settings. New operations are not being recorded.
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-72">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-subtle" />
          <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search operations or file names" className="pl-8" aria-label="Search history" />
        </div>
        <Segmented<StatusFilter>
          value={status}
          onChange={setStatus}
          ariaLabel="Filter by status"
          options={[
            { value: 'all', label: 'All' },
            { value: 'success', label: 'Successful' },
            { value: 'issues', label: 'With issues' }
          ]}
        />
        <div className="w-48">
          <Select value={kind} onChange={setKind} options={KIND_GROUPS} ariaLabel="Filter by tool" />
        </div>
        <span className="ml-auto text-xs text-subtle tabular" aria-live="polite">
          {filtered.length > 500 ? `Showing 500 of ${filtered.length.toLocaleString()} matches` : `${filtered.length.toLocaleString()} of ${entries.length.toLocaleString()}`}
        </span>
      </div>

      <Card padded={false} className="overflow-hidden">
        {!loaded ? null : filtered.length === 0 ? (
          <EmptyState
            icon={RotateCcwClock}
            title={entries.length === 0 ? 'No operations yet' : 'No matching operations'}
            description={entries.length === 0 ? 'Everything you convert, compress, rename or organize is listed here.' : 'No operation matches the current search and filters.'}
            action={
              entries.length > 0 && (
                <Button
                  size="sm"
                  onClick={() => {
                    setQuery('')
                    setStatus('all')
                    setKind('all')
                  }}
                >
                  Clear search and filters
                </Button>
              )
            }
          />
        ) : (
          <table className="w-full table-fixed text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-xs text-subtle">
                <th className="px-4 py-2.5 font-medium">Operation</th>
                <th className="w-28 px-3 py-2.5 font-medium">Status</th>
                <th className="w-36 px-3 py-2.5 font-medium">Items</th>
                <th className="w-24 px-3 py-2.5 font-medium">Duration</th>
                <th className="w-44 px-4 py-2.5 text-right font-medium">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.slice(0, 500).map((entry) => {
                const Icon = toolForJobKind(entry.kind).icon
                return (
                  <tr key={entry.id} onClick={() => setParams({ id: entry.id })} className="cursor-default hover:bg-hover">
                    <td className="px-4 py-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Icon size={15} className="shrink-0 text-muted" />
                        <span className="truncate text-fg">{entry.title}</span>
                        {(() => {
                          const t = transformOf(entry)
                          return t ? <TransformTag from={t.from} to={t.to} /> : null
                        })()}
                        {entry.undo && !entry.undo.undone && <span className="shrink-0 text-xs text-subtle">Undo available</span>}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={entry.status} />
                    </td>
                    <td className="px-3 py-2.5 text-xs text-muted tabular">
                      {entry.summary.succeeded} ok{entry.summary.failed > 0 && <span className="text-danger"> · {entry.summary.failed} failed</span>}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-muted tabular">{formatDuration(entry.durationMs)}</td>
                    <td className="px-4 py-2.5 text-right text-xs text-muted tabular">{formatDateTime(entry.startedAt)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Card>

      <HistoryDetails entry={selected} onClose={() => setParams({})} />
    </div>
  )
}

function PathList({ title, paths }: { title: string; paths: string[] }) {
  if (paths.length === 0) return null
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-muted">
        {title} <span className="text-subtle">({paths.length})</span>
      </p>
      <ul className="max-h-36 overflow-y-auto rounded-lg border border-line bg-sunken">
        {paths.slice(0, 200).map((p) => (
          <li key={p} className="selectable truncate border-b border-line px-2.5 py-1.5 font-mono text-[11px] text-muted last:border-0" title={p}>
            {p}
          </li>
        ))}
      </ul>
    </div>
  )
}

function HistoryDetails({ entry, onClose }: { entry: HistoryEntry | null; onClose: () => void }) {
  const start = useJobs((s) => s.start)
  const [busy, setBusy] = useState(false)

  const undo = async () => {
    if (!entry?.undo) return
    const ok = await confirm({
      title: 'Undo this operation?',
      description: `${entry.undo.pairs.length} file${entry.undo.pairs.length === 1 ? '' : 's'} will be moved back to their original names and locations. Files that were changed since then are skipped.`,
      confirmLabel: 'Undo'
    })
    if (!ok) return
    setBusy(true)
    try {
      const id = await start({ kind: 'history.undo', historyId: entry.id })
      await waitForJob(id)
    } catch (error) {
      toast.error('Undo failed', errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!entry) return
    await api.history.remove(entry.id)
    onClose()
  }

  return (
    <Dialog
      open={Boolean(entry)}
      onClose={onClose}
      width={620}
      title={entry?.title ?? ''}
      description={entry ? `${formatDateTime(entry.startedAt)} · ${formatDuration(entry.durationMs)}` : undefined}
      footer={
        entry && (
          <div className="flex w-full items-center justify-between">
            <Button variant="ghost" icon={Trash} onClick={() => void remove()}>
              Remove from history
            </Button>
            <div className="flex gap-2">
              {entry.undo && !entry.undo.undone && (
                <Button variant="secondary" icon={Undo2} loading={busy} onClick={() => void undo()}>
                  Undo
                </Button>
              )}
              {(entry.outputs.length > 0 || entry.outputDir) && (
                <Button
                  variant="primary"
                  icon={FolderOpen}
                  onClick={() => api.history.openOutput(entry.id).catch((error) => toast.error('Could not open output', errorMessage(error)))}
                >
                  Open output
                </Button>
              )}
            </div>
          </div>
        )
      }
    >
      {entry && (
        <div className="flex flex-col gap-4">
          <KeyValue
            rows={[
              ['Status', <StatusBadge key="s" status={entry.status} />],
              ['Items', `${entry.summary.succeeded} succeeded · ${entry.summary.failed} failed · ${entry.summary.skipped} skipped`],
              ...(entry.summary.bytesIn > 0 || entry.summary.bytesOut > 0
                ? ([['Size', `${formatBytes(entry.summary.bytesIn)} → ${formatBytes(entry.summary.bytesOut)}`]] as [string, string][])
                : []),
              ...(entry.outputDir ? ([['Output folder', entry.outputDir]] as [string, string][]) : []),
              ...(entry.undo ? ([['Undo', entry.undo.undone ? 'Already undone' : `Available (${entry.undo.pairs.length} files)`]] as [string, string][]) : [])
            ]}
          />
          {entry.errors.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-medium text-danger">Errors</p>
              <ul className="max-h-36 overflow-y-auto rounded-lg border border-danger/25 bg-danger-soft">
                {entry.errors.slice(0, 50).map((e, i) => (
                  <li key={i} className={cn('selectable border-b border-danger/15 px-2.5 py-1.5 text-xs text-fg last:border-0')}>
                    {e.includes(': ') ? (
                      <>
                        <span className="text-muted">{basename(e.split(': ')[0])}:</span> {e.split(': ').slice(1).join(': ')}
                      </>
                    ) : (
                      e
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <PathList title="Inputs" paths={entry.inputs} />
          <PathList title="Outputs" paths={entry.outputs} />
        </div>
      )}
    </Dialog>
  )
}

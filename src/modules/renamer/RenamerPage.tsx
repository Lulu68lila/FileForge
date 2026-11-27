import { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import { ArrowRight, CircleAlert, CircleCheck, Minus, Plus, TextCursorInput, Undo2 } from 'lucide-react'
import type { FileEntry } from '@shared/types'
import type { RenameRule } from '@shared/schemas'
import { buildRenamePreview, createRule, type RenameSource } from '@shared/renameRules'
import { dirname } from '@shared/format'
import { cn } from '@/lib/cn'
import { api, errorMessage } from '@/lib/api'
import { useT } from '@/i18n'
import { useJob, useJobs, waitForJob } from '@/stores/jobs'
import { confirm } from '@/stores/confirm'
import { toast } from '@/stores/toasts'
import { Card, CardHeader, EmptyState, PageHeader } from '@/components/ui/Surface'
import { Button } from '@/components/ui/Button'
import { Select, Switch } from '@/components/ui/Controls'
import { Dialog } from '@/components/ui/Dialog'
import { DropZone } from '@/components/processing/DropZone'
import { mergeEntries } from '@/components/processing/FileList'
import { JobPanel } from '@/components/processing/JobPanel'
import { RULE_LABELS, RuleEditor } from './RuleEditor'

type SortMode = 'added' | 'name' | 'modified'

interface RenamerState {
  files: FileEntry[]
  rules: RenameRule[]
  sort: SortMode
  onlyChanges: boolean
  jobId: string | null
  undoId: string | null
  set(patch: Partial<Omit<RenamerState, 'set'>>): void
}

const useRenamer = create<RenamerState>((set) => ({
  files: [],
  rules: [createRule('replace'), createRule('numbering')],
  sort: 'name',
  onlyChanges: false,
  jobId: null,
  undoId: null,
  set: (patch) => set(patch)
}))

export default function RenamerPage() {
  const t = useT()
  const s = useRenamer()
  const start = useJobs((st) => st.start)
  const job = useJob(s.jobId)
  const running = job?.status === 'running'
  const [existing, setExisting] = useState<Map<string, Set<string>>>(new Map())
  const [adding, setAdding] = useState(false)

  const sorted = useMemo(() => {
    const files = [...s.files]
    if (s.sort === 'name') files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
    if (s.sort === 'modified') files.sort((a, b) => a.modified - b.modified)
    return files
  }, [s.files, s.sort])

  // Names already present in each folder, for collision detection.
  const dirsKey = [...new Set(s.files.map((f) => dirname(f.path)))].sort().join('|')
  useEffect(() => {
    const dirs = dirsKey ? dirsKey.split('|') : []
    if (dirs.length === 0) return
    let cancelled = false
    api.files.listNames(dirs).then(
      (listing) => {
        if (cancelled) return
        setExisting(new Map(listing.map((l) => [l.dir.toLowerCase(), new Set(l.names.map((n) => n.toLowerCase()))])))
      },
      (error) => toast.error('Could not read folders', errorMessage(error))
    )
    return () => {
      cancelled = true
    }
  }, [dirsKey, job?.status])

  const preview = useMemo(() => {
    const sources: RenameSource[] = sorted.map((f) => ({ path: f.path, dir: dirname(f.path), name: f.name, modified: f.modified, created: f.created }))
    return buildRenamePreview(sources, s.rules, existing)
  }, [sorted, s.rules, existing])

  const rows = s.onlyChanges ? preview.items.filter((i) => i.status !== 'unchanged') : preview.items
  const blocked = preview.conflicts > 0 || preview.invalid > 0

  const updateRule = (index: number, rule: RenameRule) => s.set({ rules: s.rules.map((r, i) => (i === index ? rule : r)) })
  const moveRule = (index: number, delta: -1 | 1) => {
    const rules = [...s.rules]
    const [r] = rules.splice(index, 1)
    rules.splice(index + delta, 0, r)
    s.set({ rules })
  }

  /** Re-points file entries to their new paths after a rename or undo. */
  const remap = (pairs: { from: string; to: string }[]) => {
    const map = new Map(pairs.map((p) => [p.from.toLowerCase(), p.to]))
    s.set({
      files: useRenamer.getState().files.map((f) => {
        const to = map.get(f.path.toLowerCase())
        if (!to) return f
        const name = to.split(/[\\/]/).pop() as string
        return { ...f, path: to, name, ext: name.includes('.') ? name.split('.').pop()!.toLowerCase() : '' }
      })
    })
  }

  const apply = async () => {
    const items = preview.items.filter((i) => i.status === 'ok')
    if (items.length === 0) return
    const ok = await confirm({
      title: `Rename ${items.length} file${items.length === 1 ? '' : 's'}?`,
      description: (
        <>
          The names shown in the preview will be applied. {preview.items.length - items.length > 0 && `${preview.items.length - items.length} unchanged file(s) are skipped. `}
          You can undo this right after, or later from History.
        </>
      ),
      confirmLabel: 'Rename files'
    })
    if (!ok) return
    try {
      const id = await start({ kind: 'rename.apply', items: items.map((i) => ({ path: i.path, newName: i.newName })) })
      s.set({ jobId: id, undoId: null })
      const done = await waitForJob(id)
      remap(done.results.filter((r) => r.status === 'success' && r.output).map((r) => ({ from: r.input, to: r.output as string })))
      if (done.data?.type === 'rename' && done.data.renamed > 0) s.set({ undoId: done.data.historyId })
    } catch {
      /* toast shown */
    }
  }

  const undo = async () => {
    if (!s.undoId) return
    try {
      const id = await start({ kind: 'history.undo', historyId: s.undoId })
      s.set({ jobId: id, undoId: null })
      const done = await waitForJob(id)
      remap(done.results.filter((r) => r.status === 'success' && r.output).map((r) => ({ from: r.input, to: r.output as string })))
    } catch {
      /* toast shown */
    }
  }

  if (s.files.length === 0) {
    return (
      <div>
        <PageHeader icon={TextCursorInput} title={t('nav.renamer')} description={t('tool.renamer.description')} />
        <DropZone
          accept={[]}
          filter="any"
          expandFolders
          title="Drop the files you want to rename"
          hint="Add files or a whole folder. Nothing changes until you review the preview and confirm."
          className="py-20"
          onFiles={(files) => s.set({ files: mergeEntries(s.files, files) })}
        />
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        icon={TextCursorInput}
        title={t('nav.renamer')}
        description={t('tool.renamer.description')}
        actions={
          <>
            {s.undoId && (
              <Button icon={Undo2} onClick={() => void undo()} disabled={running}>
                Undo rename
              </Button>
            )}
            <Button variant="primary" disabled={blocked || preview.changed === 0 || running} onClick={() => void apply()}>
              {preview.changed > 0 ? `Rename ${preview.changed} file${preview.changed === 1 ? '' : 's'}` : 'Nothing to rename'}
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
        <div className="flex flex-col gap-3 lg:sticky lg:top-0 lg:max-h-[calc(100vh-150px)] lg:self-start lg:overflow-y-auto lg:pr-1">
          <Card>
            <CardHeader
              title="Rules"
              description="Applied from top to bottom"
              actions={
                <Button size="sm" icon={Plus} onClick={() => setAdding(true)}>
                  Add rule
                </Button>
              }
            />
            <div className="flex flex-col gap-2.5">
              {s.rules.length === 0 && <p className="py-4 text-center text-xs text-subtle">Add a rule to start building new names.</p>}
              {s.rules.map((rule, index) => (
                <RuleEditor
                  key={rule.id}
                  rule={rule}
                  index={index}
                  count={s.rules.length}
                  onChange={(r) => updateRule(index, r)}
                  onMove={(d) => moveRule(index, d)}
                  onRemove={() => s.set({ rules: s.rules.filter((_, i) => i !== index) })}
                />
              ))}
            </div>
          </Card>
          <Card>
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13px] text-fg">Order for numbering</span>
                <div className="w-40">
                  <Select<SortMode>
                    value={s.sort}
                    onChange={(sort) => s.set({ sort })}
                    ariaLabel="Sort order"
                    options={[
                      { value: 'name', label: 'Name (A–Z)' },
                      { value: 'modified', label: 'Date modified' },
                      { value: 'added', label: 'Order added' }
                    ]}
                  />
                </div>
              </div>
              <Switch label="Show only changed names" checked={s.onlyChanges} onChange={(onlyChanges) => s.set({ onlyChanges })} />
            </div>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card padded={false} className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-2.5 text-xs" aria-live="polite">
              <span className="font-medium text-fg">{s.files.length.toLocaleString()} files</span>
              <span className="text-accent-text">{preview.changed.toLocaleString()} to rename</span>
              <span className="text-subtle">{(preview.items.length - preview.changed - preview.conflicts - preview.invalid).toLocaleString()} unchanged</span>
              {preview.conflicts > 0 && <span className="text-danger">{preview.conflicts} conflict{preview.conflicts === 1 ? '' : 's'}</span>}
              {preview.invalid > 0 && <span className="text-danger">{preview.invalid} invalid</span>}
              <div className="ml-auto flex gap-1">
                <DropZoneButton onFiles={(files) => s.set({ files: mergeEntries(s.files, files) })} />
                <Button size="sm" variant="ghost" disabled={running} onClick={() => s.set({ files: [], jobId: null, undoId: null })}>
                  Clear all
                </Button>
              </div>
            </div>
            {blocked && (
              <div className="border-b border-line bg-danger-soft px-4 py-2 text-xs text-danger">
                Resolve the highlighted conflicts before renaming — FileForge never overwrites existing files.
              </div>
            )}
            {rows.length === 0 ? (
              <EmptyState compact icon={TextCursorInput} title="No changes yet" description="Adjust the rules on the left; the new names appear here instantly." />
            ) : (
              <div className="max-h-[620px] overflow-y-auto">
                <table className="w-full table-fixed text-[13px]">
                  <thead className="sticky top-0 z-10 bg-raised">
                    <tr className="border-b border-line text-left text-xs text-subtle">
                      <th className="w-10 px-3 py-2 font-medium">#</th>
                      <th className="px-3 py-2 font-medium">Current name</th>
                      <th className="w-6" />
                      <th className="px-3 py-2 font-medium">New name</th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {rows.slice(0, 2000).map((item, i) => (
                      <tr key={item.path} className={cn(item.status === 'conflict' || item.status === 'invalid' ? 'bg-danger-soft' : 'hover:bg-hover')}>
                        <td className="px-3 py-1.5 text-xs text-subtle tabular">{i + 1}</td>
                        <td className="truncate px-3 py-1.5 text-muted" title={item.path}>
                          {item.oldName}
                        </td>
                        <td className="text-subtle">
                          <ArrowRight size={12} />
                        </td>
                        <td className="px-3 py-1.5" title={item.message ?? item.newName}>
                          <span className={cn('block truncate', item.status === 'ok' ? 'font-medium text-fg' : item.status === 'unchanged' ? 'text-subtle' : 'text-danger')}>{item.newName}</span>
                          {item.message && <span className="block truncate text-[11px] text-danger">{item.message}</span>}
                        </td>
                        <td className="pr-3">
                          {item.status === 'ok' ? (
                            <CircleCheck size={14} className="text-success" />
                          ) : item.status === 'unchanged' ? (
                            <Minus size={14} className="text-subtle" />
                          ) : (
                            <CircleAlert size={14} className="text-danger" />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 2000 && <p className="px-4 py-2 text-xs text-subtle">Showing 2,000 of {rows.length.toLocaleString()} rows. All files are renamed.</p>}
              </div>
            )}
          </Card>
          <JobPanel jobId={s.jobId} onDismiss={() => s.set({ jobId: null })} />
        </div>
      </div>

      <Dialog open={adding} onClose={() => setAdding(false)} title="Add a rule" description="Rules run in order; you can reorder them afterwards." width={520}>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(RULE_LABELS) as RenameRule['type'][]).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => {
                s.set({ rules: [...s.rules, createRule(type)] })
                setAdding(false)
              }}
              className="rounded-lg border border-line bg-surface px-3 py-2.5 text-left hover:border-line-strong hover:bg-hover"
            >
              <p className="text-[13px] font-medium text-fg">{RULE_LABELS[type].label}</p>
              <p className="text-xs text-subtle">{RULE_LABELS[type].description}</p>
            </button>
          ))}
        </div>
      </Dialog>
    </div>
  )
}

function DropZoneButton({ onFiles }: { onFiles: (files: FileEntry[]) => void }) {
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={Plus}
      onClick={async () => {
        try {
          onFiles(await api.dialog.openFiles({ filter: 'any', multiple: true }))
        } catch (error) {
          toast.error('Could not add files', errorMessage(error))
        }
      }}
    >
      Add files
    </Button>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import { ChevronDown, Folder, FolderTree, LoaderCircle, Plus, Trash, Undo2, Wand } from 'lucide-react'
import type { FileEntry, OrganizePlan } from '@shared/types'
import type { OrganizerConfig, OrganizerCustomRule } from '@shared/schemas'
import { customRuleProblem, defaultOrganizerConfig } from '@shared/organizerRules'
import { formatBytes } from '@shared/format'
import { cn } from '@/lib/cn'
import { api, errorMessage } from '@/lib/api'
import { useT } from '@/i18n'
import { useJob, useJobs, waitForJob } from '@/stores/jobs'
import { confirm } from '@/stores/confirm'
import { Card, CardHeader, EmptyState, PageHeader } from '@/components/ui/Surface'
import { Button, IconButton } from '@/components/ui/Button'
import { Checkbox, Field, Segmented, Select, Switch, TextInput } from '@/components/ui/Controls'
import { DropZone } from '@/components/processing/DropZone'
import { JobPanel } from '@/components/processing/JobPanel'

interface OrganizerState {
  folder: FileEntry | null
  config: OrganizerConfig
  excluded: string[]
  jobId: string | null
  undoId: string | null
  set(patch: Partial<Omit<OrganizerState, 'set'>>): void
}

const useOrganizer = create<OrganizerState>((set) => ({
  folder: null,
  config: defaultOrganizerConfig,
  excluded: [],
  jobId: null,
  undoId: null,
  set: (patch) => set(patch)
}))

let ruleCounter = 0

export default function OrganizerPage() {
  const t = useT()
  const s = useOrganizer()
  const start = useJobs((st) => st.start)
  const job = useJob(s.jobId)
  const running = job?.status === 'running'
  const [plan, setPlan] = useState<OrganizePlan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [refresh, setRefresh] = useState(0)

  const validRules = s.config.customRules.filter((r) => !customRuleProblem(r))
  const effectiveConfig: OrganizerConfig = useMemo(() => ({ ...s.config, customRules: validRules }), [s.config, validRules.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const configKey = JSON.stringify(effectiveConfig)

  // Live analysis of the folder whenever the rules change.
  useEffect(() => {
    if (!s.folder) return
    let cancelled = false
    setAnalyzing(true)
    setError(null)
    const timer = window.setTimeout(() => {
      api.organizer.analyze(s.folder!.path, effectiveConfig).then(
        (p) => {
          if (cancelled) return
          setPlan(p)
          setAnalyzing(false)
        },
        (e) => {
          if (cancelled) return
          setError(errorMessage(e))
          setAnalyzing(false)
        }
      )
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.folder?.path, configKey, refresh])

  const excluded = new Set(s.excluded.map((p) => p.toLowerCase()))
  const moving = plan ? plan.moves.filter((m) => !excluded.has(m.from.toLowerCase())) : []
  const setConfig = (patch: Partial<OrganizerConfig>) => s.set({ config: { ...s.config, ...patch } })
  const updateRule = (id: string, patch: Partial<OrganizerCustomRule>) => setConfig({ customRules: s.config.customRules.map((r) => (r.id === id ? { ...r, ...patch } : r)) })

  const apply = async () => {
    if (!s.folder || moving.length === 0) return
    const folders = new Set(moving.map((m) => m.targetFolder)).size
    const ok = await confirm({
      title: `Move ${moving.length} file${moving.length === 1 ? '' : 's'} into ${folders} folder${folders === 1 ? '' : 's'}?`,
      description: `Files inside “${s.folder.name}” will be moved into the sub-folders shown in the preview. Nothing is overwritten, and you can undo this afterwards.`,
      confirmLabel: 'Organize files'
    })
    if (!ok) return
    try {
      const id = await start({ kind: 'organize.apply', folder: s.folder.path, config: effectiveConfig, exclude: s.excluded, confirmed: true })
      s.set({ jobId: id, undoId: null })
      const done = await waitForJob(id)
      if (done.data?.type === 'organize' && done.data.moved > 0) s.set({ undoId: done.data.historyId })
      setRefresh((r) => r + 1)
    } catch {
      /* toast shown */
    }
  }

  const undo = async () => {
    if (!s.undoId) return
    try {
      const id = await start({ kind: 'history.undo', historyId: s.undoId })
      s.set({ jobId: id, undoId: null })
      await waitForJob(id)
      setRefresh((r) => r + 1)
    } catch {
      /* toast shown */
    }
  }

  if (!s.folder) {
    return (
      <div>
        <PageHeader icon={FolderTree} title={t('nav.organizer')} description={t('tool.organizer.description')} />
        <DropZone
          accept={[]}
          filter="any"
          foldersOnly
          multiple={false}
          title="Drop a folder to tidy up"
          hint="For example your Downloads or Desktop. You'll see exactly where every file goes before anything moves."
          className="py-20"
          onFiles={([folder]) => {
            s.set({ folder, excluded: [], jobId: null, undoId: null })
            setPlan(null)
          }}
        />
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        icon={FolderTree}
        title={t('nav.organizer')}
        description={t('tool.organizer.description')}
        actions={
          <>
            {s.undoId && (
              <Button icon={Undo2} disabled={running} onClick={() => void undo()}>
                Undo
              </Button>
            )}
            <Button variant="primary" icon={Wand} disabled={moving.length === 0 || running || analyzing} onClick={() => void apply()}>
              {moving.length ? `Organize ${moving.length} file${moving.length === 1 ? '' : 's'}` : 'Nothing to organize'}
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
        <div className="flex flex-col gap-4 lg:sticky lg:top-0 lg:self-start">
          <Card>
            <div className="flex items-center gap-3">
              <Folder size={18} className="shrink-0 text-warning" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-fg">{s.folder.name}</p>
                <p className="truncate text-xs text-subtle" title={s.folder.path}>
                  {s.folder.path}
                </p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => s.set({ folder: null })}>
                Change
              </Button>
            </div>
          </Card>
          <Card>
            <CardHeader title="Group files by" />
            <div className="flex flex-col gap-4">
              <Segmented
                block
                size="sm"
                value={s.config.mode}
                onChange={(mode) => setConfig({ mode })}
                options={[
                  { value: 'category', label: 'Type' },
                  { value: 'extension', label: 'Extension' },
                  { value: 'modified', label: 'Modified' },
                  { value: 'created', label: 'Created' }
                ]}
              />
              {(s.config.mode === 'modified' || s.config.mode === 'created') && (
                <Field label="Folder structure">
                  <Select
                    value={s.config.dateFormat}
                    onChange={(dateFormat) => setConfig({ dateFormat })}
                    ariaLabel="Date folder format"
                    options={[
                      { value: 'YYYY', label: 'Year — 2024' },
                      { value: 'YYYY-MM', label: 'Month — 2024-05' },
                      { value: 'YYYY/MM', label: 'Year, then month — 2024 / 05' }
                    ]}
                  />
                </Field>
              )}
              {s.config.mode === 'category' && <p className="text-xs text-subtle">Images, Documents, Audio, Video, Archives, Code, Installers, Fonts and Design files.</p>}
              <Field label="Files that don't match">
                <Segmented
                  block
                  size="sm"
                  value={s.config.unmatched}
                  onChange={(unmatched) => setConfig({ unmatched })}
                  options={[
                    { value: 'other', label: 'Move to “Other”' },
                    { value: 'leave', label: 'Leave in place' }
                  ]}
                />
              </Field>
              <Switch label="Include hidden files" checked={s.config.includeHidden} onChange={(includeHidden) => setConfig({ includeHidden })} />
            </div>
          </Card>
          <Card>
            <CardHeader
              title="Custom rules"
              description="Checked first, in order"
              actions={
                <Button
                  size="sm"
                  icon={Plus}
                  onClick={() => setConfig({ customRules: [...s.config.customRules, { id: `c${Date.now()}${ruleCounter++}`, enabled: true, match: 'nameContains', value: '', folder: '' }] })}
                >
                  Add
                </Button>
              }
            />
            {s.config.customRules.length === 0 ? (
              <p className="text-xs text-subtle">e.g. files whose name contains “invoice” → Finance/Invoices</p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {s.config.customRules.map((rule) => {
                  const problem = rule.value || rule.folder ? customRuleProblem(rule) : null
                  return (
                    <div key={rule.id} className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-2.5">
                      <div className="flex items-center gap-2">
                        <Checkbox checked={rule.enabled} onChange={(enabled) => updateRule(rule.id, { enabled })} ariaLabel="Enable rule" />
                        <div className="flex-1">
                          <Select
                            value={rule.match}
                            onChange={(match) => updateRule(rule.id, { match })}
                            ariaLabel="Match type"
                            options={[
                              { value: 'nameContains', label: 'Name contains' },
                              { value: 'nameStartsWith', label: 'Name starts with' },
                              { value: 'extension', label: 'Extension is' }
                            ]}
                          />
                        </div>
                        <IconButton icon={Trash} size="sm" tone="danger" label="Remove rule" onClick={() => setConfig({ customRules: s.config.customRules.filter((r) => r.id !== rule.id) })} />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Field label={rule.match === 'extension' ? 'Extensions' : 'Text'} hint={rule.match === 'extension' ? 'e.g. pdf, docx' : 'e.g. invoice'}>
                          <TextInput value={rule.value} onChange={(e) => updateRule(rule.id, { value: e.target.value })} />
                        </Field>
                        <Field label="Move to folder" hint="e.g. Finance/Invoices">
                          <TextInput value={rule.folder} onChange={(e) => updateRule(rule.id, { folder: e.target.value })} invalid={Boolean(problem)} />
                        </Field>
                      </div>
                      {problem && <p className="text-[11px] text-danger">{problem}</p>}
                    </div>
                  )
                })}
              </div>
            )}
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <JobPanel jobId={s.jobId} onDismiss={() => s.set({ jobId: null })} />
          <Card padded={false} className="overflow-hidden">
            <div className="flex items-center gap-3 border-b border-line px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-fg">Preview</p>
                <p className="text-xs text-subtle" aria-live="polite">
                  {plan
                    ? `${moving.length} file${moving.length === 1 ? '' : 's'} will move into ${new Set(moving.map((m) => m.targetFolder)).size} folder(s) · ${plan.untouched} stay where they are`
                    : 'Analyzing folder…'}
                </p>
              </div>
              {analyzing && <LoaderCircle size={15} className="animate-spin text-subtle" />}
            </div>
            {error ? (
              <EmptyState icon={FolderTree} title="Could not analyze this folder" description={error} />
            ) : plan && plan.moves.length === 0 ? (
              <EmptyState icon={FolderTree} title="Nothing to organize" description="There are no files at the top level of this folder that match the current rules." />
            ) : plan ? (
              <div className="flex max-h-[640px] flex-col gap-2 overflow-y-auto p-3">
                {plan.folders.map((folder) => (
                  <FolderGroup
                    key={folder.name}
                    name={folder.name}
                    moves={plan.moves.filter((m) => m.targetFolder === folder.name)}
                    excluded={excluded}
                    onToggle={(path, include) =>
                      s.set({ excluded: include ? s.excluded.filter((p) => p.toLowerCase() !== path.toLowerCase()) : [...s.excluded, path] })
                    }
                  />
                ))}
              </div>
            ) : null}
          </Card>
        </div>
      </div>
    </div>
  )
}

function FolderGroup({
  name,
  moves,
  excluded,
  onToggle
}: {
  name: string
  moves: OrganizePlan['moves']
  excluded: Set<string>
  onToggle: (path: string, include: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const included = moves.filter((m) => !excluded.has(m.from.toLowerCase()))
  const size = included.reduce((n, m) => n + m.size, 0)
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-surface">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-hover">
        <Folder size={16} className="shrink-0 text-warning" />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">{name.split('/').join(' / ')}</span>
        <span className="text-xs text-muted tabular">
          {included.length} of {moves.length} file{moves.length === 1 ? '' : 's'}
        </span>
        <span className="w-16 text-right text-xs text-subtle tabular">{formatBytes(size)}</span>
        <ChevronDown size={14} className={cn('text-subtle transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <ul className="divide-y divide-line border-t border-line">
          {moves.slice(0, 500).map((move) => {
            const include = !excluded.has(move.from.toLowerCase())
            return (
              <li key={move.from} className={cn('flex items-center gap-3 px-3 py-1.5 text-xs', !include && 'opacity-50')}>
                <Checkbox checked={include} onChange={(v) => onToggle(move.from, v)} ariaLabel={`Move ${move.name}`} />
                <span className="min-w-0 flex-1 truncate text-fg">{move.name}</span>
                {move.finalName !== move.name && <span className="shrink-0 text-warning">→ {move.finalName}</span>}
                <span className="w-16 text-right text-subtle tabular">{formatBytes(move.size)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

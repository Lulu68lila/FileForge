import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { create } from 'zustand'
import { Archive, FileArchive, Folder, File as FileGeneric, Lock, PackageOpen, Search } from 'lucide-react'
import type { FileEntry, ZipInspection } from '@shared/types'
import { splitName } from '@shared/fileName'
import { dirname, formatBytes, formatDateTime } from '@shared/format'
import { cn } from '@/lib/cn'
import { api, errorMessage } from '@/lib/api'
import { useT } from '@/i18n'
import { useJob, useJobs } from '@/stores/jobs'
import { Card, CardHeader, EmptyState, PageHeader } from '@/components/ui/Surface'
import { Button } from '@/components/ui/Button'
import { Field, Segmented, Switch, TextInput } from '@/components/ui/Controls'
import { DropZone } from '@/components/processing/DropZone'
import { FileList, mergeEntries } from '@/components/processing/FileList'
import { OutputFolderField } from '@/components/processing/OutputFolder'
import { JobPanel } from '@/components/processing/JobPanel'

type Tab = 'create' | 'extract'

const LEVELS = [
  { value: '0', label: 'Store', level: 0, hint: 'No compression, fastest' },
  { value: '1', label: 'Fast', level: 1, hint: 'Quick, larger archive' },
  { value: '6', label: 'Normal', level: 6, hint: 'Balanced (recommended)' },
  { value: '9', label: 'Maximum', level: 9, hint: 'Smallest, slowest' }
] as const

interface CompressionState {
  sources: FileEntry[]
  archiveName: string
  level: '0' | '1' | '6' | '9'
  createOut: string | null
  createJob: string | null
  archive: FileEntry | null
  extractOut: string | null
  subfolder: boolean
  extractJob: string | null
  set(patch: Partial<Omit<CompressionState, 'set'>>): void
}

const useCompression = create<CompressionState>((set) => ({
  sources: [],
  archiveName: '',
  level: '6',
  createOut: null,
  createJob: null,
  archive: null,
  extractOut: null,
  subfolder: true,
  extractJob: null,
  set: (patch) => set(patch)
}))

export default function CompressionPage() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab | null) ?? 'create'
  return (
    <div>
      <PageHeader
        icon={Archive}
        title={t('nav.compression')}
        description={t('tool.compression.description')}
        actions={
          <Segmented<Tab>
            value={tab}
            onChange={(next) => setParams({ tab: next }, { replace: true })}
            ariaLabel="Compression mode"
            options={[
              { value: 'create', label: 'Create archive', icon: <FileArchive size={14} /> },
              { value: 'extract', label: 'Inspect & extract', icon: <PackageOpen size={14} /> }
            ]}
          />
        }
      />
      {tab === 'create' ? <CreateTab /> : <ExtractTab />}
    </div>
  )
}

function CreateTab() {
  const s = useCompression()
  const start = useJobs((st) => st.start)
  const job = useJob(s.createJob)
  const running = job?.status === 'running'
  const defaultName = s.sources.length === 1 ? splitName(s.sources[0].name).base : 'Archive'
  // Default destination: next to the first selected item (always writable).
  const outputDir = s.createOut ?? (s.sources[0] ? dirname(s.sources[0].path) : null)
  const fileCount = s.sources.filter((x) => !x.isDirectory).length
  const folderCount = s.sources.length - fileCount
  const knownSize = s.sources.reduce((n, f) => n + f.size, 0)

  const create = async () => {
    if (!outputDir) return
    try {
      const id = await start({
        kind: 'zip.create',
        sources: s.sources.map((f) => f.path),
        compressionLevel: Number(s.level),
        outputDir,
        outputName: (s.archiveName.trim() || defaultName).replace(/\.zip$/i, '')
      })
      s.set({ createJob: id })
    } catch {
      /* toast shown */
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-4">
        <DropZone
          accept={[]}
          filter="any"
          allowFolders
          compact={s.sources.length > 0}
          title={s.sources.length ? 'Add more files or folders' : 'Drop files and folders to compress'}
          hint="Folders are added with everything inside them, keeping their structure."
          onFiles={(files) => s.set({ sources: mergeEntries(s.sources, files) })}
        />
        {s.sources.length > 0 && (
          <FileList
            files={s.sources}
            title="Items"
            disabled={running}
            onClear={() => s.set({ sources: [], createOut: null })}
            onRemove={(f) => s.set({ sources: s.sources.filter((x) => x.path !== f.path) })}
          />
        )}
        <JobPanel jobId={s.createJob} onDismiss={() => s.set({ createJob: null })} showSizes />
      </div>
      <Card className="lg:sticky lg:top-0 lg:self-start">
        <CardHeader title="Archive settings" />
        <div className="flex flex-col gap-4">
          <Field label="Archive name">
            <div className="relative">
              <TextInput value={s.archiveName} placeholder={defaultName} onChange={(e) => s.set({ archiveName: e.target.value })} className="pr-12" />
              <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-subtle">.zip</span>
            </div>
          </Field>
          <Field label="Compression" hint={LEVELS.find((l) => l.value === s.level)?.hint}>
            <Segmented block size="sm" value={s.level} onChange={(level) => s.set({ level })} options={LEVELS.map((l) => ({ value: l.value, label: l.label }))} />
          </Field>
          <OutputFolderField value={outputDir} onChange={(dir) => s.set({ createOut: dir })} allowSource={false} sourceLabel="Add files first" label="Save archive to" />
          {s.sources.length > 0 && (
            <p className="text-xs text-subtle tabular">
              {fileCount > 0 && `${fileCount} file${fileCount === 1 ? '' : 's'}`}
              {fileCount > 0 && folderCount > 0 && ' and '}
              {folderCount > 0 && `${folderCount} folder${folderCount === 1 ? '' : 's'}`}
              {knownSize > 0 && ` · ${formatBytes(knownSize)}${folderCount ? ' + folder contents' : ''}`}
            </p>
          )}
          <Button variant="primary" size="lg" block disabled={s.sources.length === 0 || !outputDir || running} onClick={() => void create()}>
            {s.sources.length ? 'Create ZIP archive' : 'Add files to compress'}
          </Button>
        </div>
      </Card>
    </div>
  )
}

function ExtractTab() {
  const s = useCompression()
  const start = useJobs((st) => st.start)
  const job = useJob(s.extractJob)
  const running = job?.status === 'running'
  const [inspection, setInspection] = useState<ZipInspection | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')

  useEffect(() => {
    setInspection(null)
    setError(null)
    if (!s.archive) return
    let cancelled = false
    api.zip.inspect(s.archive.path).then(
      (i) => !cancelled && setInspection(i),
      (e) => !cancelled && setError(errorMessage(e))
    )
    return () => {
      cancelled = true
    }
  }, [s.archive?.path])

  const entries = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const list = inspection?.entries ?? []
    return q ? list.filter((e) => e.name.toLowerCase().includes(q)) : list
  }, [inspection, filter])

  if (!s.archive) {
    return (
      <DropZone
        accept={['zip']}
        filter="zip"
        multiple={false}
        title="Drop a ZIP archive to inspect or extract"
        hint="See what's inside before extracting. Existing files are never overwritten."
        className="py-20"
        onFiles={([file]) => s.set({ archive: file, extractJob: null })}
      />
    )
  }

  const ratio = inspection && inspection.totalUncompressed > 0 ? (1 - inspection.totalCompressed / inspection.totalUncompressed) * 100 : null
  const extract = async () => {
    if (!s.archive) return
    try {
      const id = await start({ kind: 'zip.extract', archive: s.archive.path, outputDir: s.extractOut, createSubfolder: s.subfolder })
      s.set({ extractJob: id })
    } catch {
      /* toast shown */
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-4">
        <Card padded={false} className="overflow-hidden">
          <div className="flex items-center gap-3 border-b border-line px-4 py-3">
            <FileArchive size={18} className="text-accent-text" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-fg">{s.archive.name}</p>
              <p className="truncate text-xs text-subtle">{s.archive.path}</p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => s.set({ archive: null, extractJob: null })}>
              Change archive
            </Button>
          </div>
          {error ? (
            <EmptyState icon={FileArchive} title="Could not read this archive" description={error} />
          ) : !inspection ? (
            <p className="px-4 py-8 text-center text-[13px] text-subtle">Reading archive…</p>
          ) : (
            <>
              <div className="grid grid-cols-4 divide-x divide-line border-b border-line">
                {[
                  ['Files', inspection.files.toLocaleString()],
                  ['Archive size', formatBytes(inspection.archiveSize)],
                  ['Uncompressed', formatBytes(inspection.totalUncompressed)],
                  ['Space saved', ratio === null ? '—' : `${ratio.toFixed(1)}%`]
                ].map(([label, value]) => (
                  <div key={label} className="px-4 py-3">
                    <p className="text-xs text-subtle">{label}</p>
                    <p className="mt-0.5 font-display text-[17px] font-semibold text-fg tabular">{value}</p>
                  </div>
                ))}
              </div>
              {inspection.encryptedEntries > 0 && (
                <div className="flex items-center gap-2 border-b border-line bg-warning-soft px-4 py-2 text-xs text-warning">
                  <Lock size={13} /> {inspection.encryptedEntries} encrypted entr{inspection.encryptedEntries === 1 ? 'y' : 'ies'} — password-protected archives cannot be extracted.
                </div>
              )}
              <div className="border-b border-line p-2">
                <div className="relative">
                  <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-subtle" />
                  <TextInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter entries" className="h-7 pl-8 text-xs" aria-label="Filter archive entries" />
                </div>
              </div>
              <div className="max-h-[420px] overflow-y-auto">
                <table className="w-full table-fixed text-xs">
                  <thead className="sticky top-0 bg-raised">
                    <tr className="border-b border-line text-left text-subtle">
                      <th className="px-4 py-2 font-medium">Name</th>
                      <th className="w-24 px-3 py-2 text-right font-medium">Size</th>
                      <th className="w-24 px-3 py-2 text-right font-medium">Packed</th>
                      <th className="w-40 px-4 py-2 text-right font-medium">Modified</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {entries.slice(0, 1500).map((entry) => (
                      <tr key={entry.name} className="hover:bg-hover">
                        <td className="px-4 py-1.5">
                          <span className="flex min-w-0 items-center gap-2">
                            {entry.isDirectory ? <Folder size={13} className="shrink-0 text-warning" /> : <FileGeneric size={13} className="shrink-0 text-subtle" />}
                            <span className={cn('truncate', entry.isDirectory ? 'text-muted' : 'text-fg')} title={entry.name}>
                              {entry.name}
                            </span>
                            {entry.encrypted && <Lock size={11} className="shrink-0 text-warning" />}
                          </span>
                        </td>
                        <td className="px-3 py-1.5 text-right text-muted tabular">{entry.isDirectory ? '' : formatBytes(entry.uncompressedSize)}</td>
                        <td className="px-3 py-1.5 text-right text-subtle tabular">{entry.isDirectory ? '' : formatBytes(entry.compressedSize)}</td>
                        <td className="px-4 py-1.5 text-right text-subtle tabular">{formatDateTime(entry.modified)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {(inspection.truncated || entries.length > 1500) && <p className="px-4 py-2 text-xs text-subtle">Only the first entries are listed. All entries will be extracted.</p>}
              </div>
            </>
          )}
        </Card>
        <JobPanel jobId={s.extractJob} onDismiss={() => s.set({ extractJob: null })} />
      </div>
      <Card className="lg:sticky lg:top-0 lg:self-start">
        <CardHeader title="Extract" />
        <div className="flex flex-col gap-4">
          <OutputFolderField value={s.extractOut} onChange={(dir) => s.set({ extractOut: dir })} sourceLabel="Same folder as the archive" label="Extract to" />
          <Switch label="Create a folder for the contents" description={`Extract into “${splitName(s.archive.name).base}”`} checked={s.subfolder} onChange={(subfolder) => s.set({ subfolder })} />
          {!s.subfolder && !s.extractOut && (
            <p className="text-xs text-warning">Without a sub-folder, choose the destination with Change — FileForge only extracts loose files into a folder you picked.</p>
          )}
          <p className="text-xs text-subtle">Files that already exist are kept; extracted copies get a number instead of overwriting.</p>
          <Button variant="primary" size="lg" block disabled={!inspection || running || inspection.encryptedEntries > 0} onClick={() => void extract()}>
            Extract {inspection ? `${inspection.files.toLocaleString()} file${inspection.files === 1 ? '' : 's'}` : ''}
          </Button>
        </div>
      </Card>
    </div>
  )
}

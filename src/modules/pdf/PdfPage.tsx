import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { create } from 'zustand'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Combine,
  Eye,
  FileText,
  FolderOutput,
  Gauge,
  Info,
  LayoutGrid,
  Lock,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash,
  Undo2
} from 'lucide-react'
import type { FileEntry, PdfInfo } from '@shared/types'
import { splitName } from '@shared/fileName'
import { describePages, parsePageRanges } from '@shared/pageRanges'
import { formatBytes, formatDateTime } from '@shared/format'
import { cn } from '@/lib/cn'
import { api, errorMessage } from '@/lib/api'
import { useT } from '@/i18n'
import { useJob, useJobs } from '@/stores/jobs'
import { Badge, Card, CardHeader, EmptyState, KeyValue, PageHeader } from '@/components/ui/Surface'
import { Button, IconButton } from '@/components/ui/Button'
import { Checkbox, Field, NumberInput, Segmented, TextInput } from '@/components/ui/Controls'
import { Dialog } from '@/components/ui/Dialog'
import { DropZone } from '@/components/processing/DropZone'
import { FileList, mergeEntries } from '@/components/processing/FileList'
import { OutputFolderField, useOutputDir } from '@/components/processing/OutputFolder'
import { JobPanel } from '@/components/processing/JobPanel'
import { loadPdfDocument } from './pdfjs'
import { PdfThumbnail } from './PdfThumbnail'

type Tab = 'organize' | 'merge' | 'split' | 'compress' | 'info'
type Rotation = 0 | 90 | 180 | 270

interface PageItem {
  key: string
  index: number
  rotation: Rotation
}

interface PdfState {
  organizeFile: FileEntry | null
  pages: PageItem[]
  selected: string[]
  organizeJob: string | null
  mergeFiles: FileEntry[]
  mergeName: string
  mergeJob: string | null
  splitFile: FileEntry | null
  splitMode: 'each' | 'every' | 'ranges'
  splitEvery: number
  splitRanges: string
  splitJob: string | null
  compressFiles: FileEntry[]
  compressJob: string | null
  infoFile: FileEntry | null
  set(patch: Partial<Omit<PdfState, 'set'>>): void
}

const usePdf = create<PdfState>((set) => ({
  organizeFile: null,
  pages: [],
  selected: [],
  organizeJob: null,
  mergeFiles: [],
  mergeName: 'Merged',
  mergeJob: null,
  splitFile: null,
  splitMode: 'ranges',
  splitEvery: 1,
  splitRanges: '',
  splitJob: null,
  compressFiles: [],
  compressJob: null,
  infoFile: null,
  set: (patch) => set(patch)
}))

const rotate = (r: Rotation, delta: 90 | -90): Rotation => ((((r + delta) % 360) + 360) % 360) as Rotation

/** Loads PdfInfo (main process) for a path, tracking loading/error state. */
function usePdfInfo(path: string | null | undefined) {
  const [info, setInfo] = useState<PdfInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setInfo(null)
    setError(null)
    if (!path) return
    let cancelled = false
    api.pdf.info(path).then(
      (i) => !cancelled && setInfo(i),
      (e) => !cancelled && setError(errorMessage(e))
    )
    return () => {
      cancelled = true
    }
  }, [path])
  return { info, error }
}

function usePdfDoc(path: string | null | undefined, enabled = true) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  useEffect(() => {
    setDoc(null)
    if (!path || !enabled) return
    let cancelled = false
    loadPdfDocument(path).then(
      (d) => !cancelled && setDoc(d),
      () => undefined
    )
    return () => {
      cancelled = true
    }
  }, [path, enabled])
  return doc
}

export default function PdfPage() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab | null) ?? 'organize'

  return (
    <div>
      <PageHeader
        icon={FileText}
        title={t('nav.pdf')}
        description={t('tool.pdf.description')}
        actions={
          <Segmented<Tab>
            value={tab}
            onChange={(next) => setParams({ tab: next }, { replace: true })}
            ariaLabel="PDF tool"
            options={[
              { value: 'organize', label: 'Pages', icon: <LayoutGrid size={14} /> },
              { value: 'merge', label: 'Merge', icon: <Combine size={14} /> },
              { value: 'split', label: 'Split', icon: <Scissors size={14} /> },
              { value: 'compress', label: 'Compress', icon: <Gauge size={14} /> },
              { value: 'info', label: 'Info', icon: <Info size={14} /> }
            ]}
          />
        }
      />
      {tab === 'organize' && <OrganizeTab />}
      {tab === 'merge' && <MergeTab />}
      {tab === 'split' && <SplitTab />}
      {tab === 'compress' && <CompressTab />}
      {tab === 'info' && <InfoTab />}
    </div>
  )
}

function EncryptedNotice() {
  return (
    <EmptyState
      icon={Lock}
      title="This PDF is password-protected"
      description="FileForge cannot open encrypted PDFs. Remove the password in the application that created it, then try again."
    />
  )
}

/* ------------------------------------------------------------------ */
/* Organize: reorder, rotate, delete, extract                          */
/* ------------------------------------------------------------------ */

function OrganizeTab() {
  const s = usePdf()
  const start = useJobs((st) => st.start)
  const job = useJob(s.organizeJob)
  const { info, error } = usePdfInfo(s.organizeFile?.path)
  const doc = usePdfDoc(s.organizeFile?.path, Boolean(info && !info.encrypted))
  const [outputDir, setOutputDir] = useOutputDir()
  const [dragKey, setDragKey] = useState<string | null>(null)
  const [overKey, setOverKey] = useState<string | null>(null)
  const [lastClicked, setLastClicked] = useState<string | null>(null)
  const [previewPage, setPreviewPage] = useState<PageItem | null>(null)
  const [name, setName] = useState('')

  // Initialise the page list when a document is opened.
  useEffect(() => {
    if (info && !info.encrypted && s.pages.length === 0) {
      s.set({ pages: Array.from({ length: info.pageCount }, (_, i) => ({ key: `p${i}`, index: i, rotation: 0 as Rotation })) })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info])

  const base = s.organizeFile ? splitName(s.organizeFile.name).base : ''
  const selected = new Set(s.selected)
  const changed = info ? s.pages.length !== info.pageCount || s.pages.some((p, i) => p.index !== i || p.rotation !== 0) : false
  const running = job?.status === 'running'

  if (!s.organizeFile) {
    return (
      <DropZone
        accept={['pdf']}
        filter="pdf"
        multiple={false}
        title="Drop a PDF to view and rearrange its pages"
        hint="Reorder by dragging, rotate, delete or extract pages — the original file is never modified"
        className="py-20"
        onFiles={([file]) => s.set({ organizeFile: file, pages: [], selected: [], organizeJob: null })}
      />
    )
  }

  const toggle = (key: string, shift: boolean) => {
    if (shift && lastClicked) {
      const a = s.pages.findIndex((p) => p.key === lastClicked)
      const b = s.pages.findIndex((p) => p.key === key)
      const [lo, hi] = a < b ? [a, b] : [b, a]
      const range = s.pages.slice(lo, hi + 1).map((p) => p.key)
      s.set({ selected: [...new Set([...s.selected, ...range])] })
    } else {
      s.set({ selected: selected.has(key) ? s.selected.filter((k) => k !== key) : [...s.selected, key] })
    }
    setLastClicked(key)
  }

  const targets = (key?: string) => (key ? [key] : s.selected.length ? s.selected : s.pages.map((p) => p.key))
  const rotatePages = (delta: 90 | -90, key?: string) => {
    const keys = new Set(targets(key))
    s.set({ pages: s.pages.map((p) => (keys.has(p.key) ? { ...p, rotation: rotate(p.rotation, delta) } : p)) })
  }
  const deletePages = (key?: string) => {
    const keys = new Set(key ? [key] : s.selected)
    const remaining = s.pages.filter((p) => !keys.has(p.key))
    if (remaining.length === 0) return
    s.set({ pages: remaining, selected: s.selected.filter((k) => !keys.has(k)) })
  }
  const move = (from: string, to: string) => {
    if (from === to) return
    const pages = [...s.pages]
    const fromIndex = pages.findIndex((p) => p.key === from)
    const [item] = pages.splice(fromIndex, 1)
    const toIndex = pages.findIndex((p) => p.key === to)
    pages.splice(fromIndex <= toIndex ? toIndex + 1 : toIndex, 0, item)
    s.set({ pages })
  }
  /** Keyboard-accessible alternative to drag-and-drop. */
  const moveBy = (key: string, delta: -1 | 1) => {
    const pages = [...s.pages]
    const index = pages.findIndex((p) => p.key === key)
    const target = index + delta
    if (target < 0 || target >= pages.length) return
    ;[pages[index], pages[target]] = [pages[target], pages[index]]
    s.set({ pages })
  }
  const reset = () => info && s.set({ pages: Array.from({ length: info.pageCount }, (_, i) => ({ key: `p${i}`, index: i, rotation: 0 as Rotation })), selected: [] })

  const exportPages = async (mode: 'edit' | 'extract') => {
    const pages = mode === 'extract' ? s.pages.filter((p) => selected.has(p.key)) : s.pages
    if (pages.length === 0 || !s.organizeFile) return
    try {
      const id = await start({
        kind: 'pdf.build',
        file: s.organizeFile.path,
        pages: pages.map((p) => ({ index: p.index, rotation: p.rotation })),
        outputDir,
        outputName: name.trim() || `${base}-${mode === 'extract' ? 'extract' : 'edited'}`,
        label: mode
      })
      s.set({ organizeJob: id })
    } catch {
      /* toast shown */
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <FileText size={16} className="text-danger" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium text-fg">{s.organizeFile.name}</p>
            <p className="text-xs text-subtle tabular">
              {info ? `${info.pageCount} pages · ${formatBytes(info.size)}` : error ? 'Could not read file' : 'Reading…'}
              {changed && ` · edited: ${s.pages.length} pages`}
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={() => s.set({ organizeFile: null, pages: [], selected: [], organizeJob: null })}>
            Close
          </Button>
        </div>
        {error ? (
          <EmptyState icon={FileText} title="Could not open this PDF" description={error} />
        ) : info?.encrypted ? (
          <EncryptedNotice />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-3 py-2">
              <Checkbox
                checked={s.selected.length > 0 && s.selected.length === s.pages.length}
                indeterminate={s.selected.length > 0 && s.selected.length < s.pages.length}
                onChange={(v) => s.set({ selected: v ? s.pages.map((p) => p.key) : [] })}
                label={<span className="text-xs text-muted">{s.selected.length ? `${s.selected.length} selected` : 'Select all'}</span>}
                className="mr-2 ml-1"
              />
              <IconButton icon={RotateCcw} size="sm" label={s.selected.length ? 'Rotate selected left' : 'Rotate all left'} onClick={() => rotatePages(-90)} />
              <IconButton icon={RotateCw} size="sm" label={s.selected.length ? 'Rotate selected right' : 'Rotate all right'} onClick={() => rotatePages(90)} />
              <IconButton
                icon={Trash}
                size="sm"
                tone="danger"
                label="Remove selected pages from the new PDF"
                disabled={s.selected.length === 0 || s.selected.length === s.pages.length}
                onClick={() => deletePages()}
              />
              <IconButton icon={Undo2} size="sm" label="Reset all changes" disabled={!changed} onClick={reset} />
              <span className="ml-auto text-xs text-subtle">Drag or use the arrow buttons to reorder · Shift-click selects a range</span>
            </div>
            <div className="grid max-h-[560px] grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 overflow-y-auto p-4">
              {s.pages.map((page, position) => {
                const isSelected = selected.has(page.key)
                return (
                  <div
                    key={page.key}
                    draggable
                    onDragStart={(e) => {
                      setDragKey(page.key)
                      e.dataTransfer.effectAllowed = 'move'
                    }}
                    onDragOver={(e) => {
                      if (!dragKey) return
                      e.preventDefault()
                      e.stopPropagation()
                      setOverKey(page.key)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      if (dragKey) move(dragKey, page.key)
                      setDragKey(null)
                      setOverKey(null)
                    }}
                    onDragEnd={() => {
                      setDragKey(null)
                      setOverKey(null)
                    }}
                    onClick={(e) => toggle(page.key, e.shiftKey)}
                    onDoubleClick={() => setPreviewPage(page)}
                    className={cn(
                      'group relative flex flex-col items-center gap-2 rounded-lg border p-2.5 transition-colors',
                      isSelected ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-strong',
                      overKey === page.key && dragKey !== page.key && 'ring-2 ring-accent',
                      dragKey === page.key && 'opacity-40'
                    )}
                  >
                    <div className="absolute top-2 left-2 z-10">
                      <Checkbox checked={isSelected} onChange={() => toggle(page.key, false)} ariaLabel={`Select page ${page.index + 1}`} />
                    </div>
                    {/* Shown on hover and whenever keyboard focus is inside the card. */}
                    <div className="absolute top-1.5 right-1.5 z-10 hidden gap-0.5 rounded-md border border-line bg-raised p-0.5 shadow-card group-focus-within:flex group-hover:flex">
                      <IconButton icon={ArrowLeft} size="sm" label="Move earlier" disabled={position === 0} onClick={(e) => { e.stopPropagation(); moveBy(page.key, -1) }} />
                      <IconButton icon={ArrowRight} size="sm" label="Move later" disabled={position === s.pages.length - 1} onClick={(e) => { e.stopPropagation(); moveBy(page.key, 1) }} />
                      <IconButton icon={RotateCcw} size="sm" label="Rotate left" onClick={(e) => { e.stopPropagation(); rotatePages(-90, page.key) }} />
                      <IconButton icon={RotateCw} size="sm" label="Rotate right" onClick={(e) => { e.stopPropagation(); rotatePages(90, page.key) }} />
                      <IconButton icon={Eye} size="sm" label="Preview" onClick={(e) => { e.stopPropagation(); setPreviewPage(page) }} />
                      <IconButton icon={Trash} size="sm" tone="danger" label="Remove from new PDF" disabled={s.pages.length === 1} onClick={(e) => { e.stopPropagation(); deletePages(page.key) }} />
                    </div>
                    <PdfThumbnail doc={doc} pageNumber={page.index + 1} width={124} height={160} rotation={page.rotation} />
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="font-medium text-fg tabular">{position + 1}</span>
                      {page.index !== position && <span className="text-subtle tabular">(was {page.index + 1})</span>}
                      {page.rotation !== 0 && <span className="font-mono text-[11px] text-muted">{page.rotation}°</span>}
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}
      </Card>

      {info && !info.encrypted && (
        <Card>
          <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-[1fr_1.4fr_auto]">
            <Field label="File name">
              <TextInput value={name} placeholder={`${base}-edited`} onChange={(e) => setName(e.target.value)} />
            </Field>
            <OutputFolderField value={outputDir} onChange={setOutputDir} sourceLabel="Same folder as the PDF" />
            <div className="flex gap-2">
              <Button variant="secondary" icon={FolderOutput} disabled={s.selected.length === 0 || running} onClick={() => void exportPages('extract')}>
                Extract {s.selected.length || ''} selected
              </Button>
              <Button variant="primary" disabled={running} onClick={() => void exportPages('edit')}>
                Save as new PDF
              </Button>
            </div>
          </div>
          <p className="mt-3 text-xs text-subtle">
            {s.selected.length > 0 ? `Selected: pages ${describePages(s.pages.filter((p) => selected.has(p.key)).map((p) => p.index))} (original numbering). ` : ''}
            A new file is created; the original PDF stays untouched.
          </p>
        </Card>
      )}

      <JobPanel jobId={s.organizeJob} onDismiss={() => s.set({ organizeJob: null })} />

      <Dialog open={Boolean(previewPage)} onClose={() => setPreviewPage(null)} title={previewPage ? `Page ${previewPage.index + 1}` : ''} width={760}>
        {previewPage && (
          <div className="flex justify-center rounded-lg bg-sunken p-4">
            <PdfThumbnail doc={doc} pageNumber={previewPage.index + 1} width={620} height={640} rotation={previewPage.rotation} />
          </div>
        )}
      </Dialog>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Merge                                                               */
/* ------------------------------------------------------------------ */

function PageCount({ path }: { path: string }) {
  const { info, error } = usePdfInfo(path)
  if (error) return <Badge tone="danger">Unreadable</Badge>
  if (!info) return <span className="w-16 text-right text-xs text-subtle">…</span>
  if (info.encrypted) return <Badge tone="warning" icon={Lock}>Encrypted</Badge>
  return <span className="w-16 shrink-0 text-right text-xs text-muted tabular">{info.pageCount} pages</span>
}

function MergeTab() {
  const s = usePdf()
  const start = useJobs((st) => st.start)
  const job = useJob(s.mergeJob)
  const [outputDir, setOutputDir] = useOutputDir()
  const running = job?.status === 'running'

  const moveFile = (index: number, delta: -1 | 1) => {
    const files = [...s.mergeFiles]
    const [item] = files.splice(index, 1)
    files.splice(index + delta, 0, item)
    s.set({ mergeFiles: files })
  }

  const merge = async () => {
    try {
      const id = await start({ kind: 'pdf.merge', files: s.mergeFiles.map((f) => f.path), outputDir, outputName: s.mergeName.trim() || 'Merged' })
      s.set({ mergeJob: id })
    } catch {
      /* toast shown */
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-4">
        <DropZone
          accept={['pdf']}
          filter="pdf"
          expandFolders
          compact={s.mergeFiles.length > 0}
          title={s.mergeFiles.length ? 'Add more PDFs' : 'Drop the PDFs you want to combine'}
          hint="Documents are merged in the order shown below"
          onFiles={(files) => s.set({ mergeFiles: mergeEntries(s.mergeFiles, files) })}
        />
        {s.mergeFiles.length > 0 && (
          <Card padded={false} className="overflow-hidden">
            <div className="flex h-10 items-center justify-between border-b border-line px-3 text-xs text-muted">
              <span>
                <span className="font-medium text-fg">{s.mergeFiles.length} documents</span> · in merge order
              </span>
              <Button size="sm" variant="ghost" onClick={() => s.set({ mergeFiles: [] })} disabled={running}>
                Clear all
              </Button>
            </div>
            <ol className="divide-y divide-line">
              {s.mergeFiles.map((file, index) => (
                <li key={file.path} className="flex items-center gap-3 px-3 py-2">
                  <span className="w-5 text-center text-xs text-subtle tabular">{index + 1}</span>
                  <FileText size={16} className="shrink-0 text-danger" />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-fg" title={file.path}>
                    {file.name}
                  </span>
                  <PageCount path={file.path} />
                  <span className="w-16 text-right text-xs text-muted tabular">{formatBytes(file.size)}</span>
                  <div className="flex">
                    <IconButton icon={ArrowUp} size="sm" label="Move up" disabled={index === 0} onClick={() => moveFile(index, -1)} />
                    <IconButton icon={ArrowDown} size="sm" label="Move down" disabled={index === s.mergeFiles.length - 1} onClick={() => moveFile(index, 1)} />
                    <IconButton icon={Trash} size="sm" tone="danger" label="Remove" onClick={() => s.set({ mergeFiles: s.mergeFiles.filter((f) => f.path !== file.path) })} />
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        )}
        <JobPanel jobId={s.mergeJob} onDismiss={() => s.set({ mergeJob: null })} />
      </div>
      <Card className="lg:sticky lg:top-0 lg:self-start">
        <CardHeader title="Merge settings" />
        <div className="flex flex-col gap-4">
          <Field label="File name">
            <TextInput value={s.mergeName} onChange={(e) => s.set({ mergeName: e.target.value })} />
          </Field>
          <OutputFolderField value={outputDir} onChange={setOutputDir} sourceLabel="Folder of the first PDF" />
          <Button variant="primary" size="lg" block disabled={s.mergeFiles.length < 2 || running} onClick={() => void merge()}>
            {s.mergeFiles.length < 2 ? 'Add at least two PDFs' : `Merge ${s.mergeFiles.length} PDFs`}
          </Button>
          <p className="text-xs text-subtle">Bookmarks and form fields from the source documents are not carried over.</p>
        </div>
      </Card>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Split                                                               */
/* ------------------------------------------------------------------ */

function SplitTab() {
  const s = usePdf()
  const start = useJobs((st) => st.start)
  const job = useJob(s.splitJob)
  const { info, error } = usePdfInfo(s.splitFile?.path)
  const [outputDir, setOutputDir] = useOutputDir()
  const running = job?.status === 'running'

  const plan = useMemo((): { groups: number[][] | null; problem: string | null } => {
    if (!info || info.encrypted) return { groups: null, problem: null }
    if (s.splitMode === 'each') return { groups: Array.from({ length: info.pageCount }, (_, i) => [i]), problem: null }
    if (s.splitMode === 'every') {
      const groups: number[][] = []
      for (let i = 0; i < info.pageCount; i += s.splitEvery) groups.push(Array.from({ length: Math.min(s.splitEvery, info.pageCount - i) }, (_, k) => i + k))
      return { groups, problem: null }
    }
    if (!s.splitRanges.trim()) return { groups: null, problem: null }
    try {
      return { groups: parsePageRanges(s.splitRanges, info.pageCount), problem: null }
    } catch (e) {
      return { groups: null, problem: errorMessage(e) }
    }
  }, [info, s.splitMode, s.splitEvery, s.splitRanges])

  const split = async () => {
    if (!s.splitFile) return
    try {
      const id = await start({ kind: 'pdf.split', file: s.splitFile.path, mode: s.splitMode, everyN: s.splitEvery, ranges: s.splitRanges, outputDir })
      s.set({ splitJob: id })
    } catch {
      /* toast shown */
    }
  }

  if (!s.splitFile) {
    return (
      <DropZone
        accept={['pdf']}
        filter="pdf"
        multiple={false}
        title="Drop a PDF to split"
        hint="Split into single pages, fixed-size chunks or custom page ranges"
        className="py-20"
        onFiles={([file]) => s.set({ splitFile: file, splitJob: null })}
      />
    )
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-4">
        <Card>
          <div className="flex items-center gap-3">
            <FileText size={18} className="text-danger" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-fg">{s.splitFile.name}</p>
              <p className="text-xs text-subtle">{info ? `${info.pageCount} pages · ${formatBytes(info.size)}` : error ?? 'Reading…'}</p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => s.set({ splitFile: null, splitJob: null })}>
              Change file
            </Button>
          </div>
        </Card>
        {info?.encrypted ? (
          <Card>
            <EncryptedNotice />
          </Card>
        ) : (
          <Card>
            <CardHeader title="Result preview" description={plan.groups ? `${plan.groups.length} file${plan.groups.length === 1 ? '' : 's'} will be created` : 'Choose how to split the document'} />
            {plan.problem ? (
              <p className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">{plan.problem}</p>
            ) : plan.groups ? (
              <ol className="grid max-h-72 grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-2 overflow-y-auto">
                {plan.groups.slice(0, 300).map((group, i) => (
                  <li key={i} className="flex items-center gap-2.5 rounded-lg border border-line bg-surface px-3 py-2">
                    <FileText size={14} className="shrink-0 text-danger" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-fg">
                        {splitName(s.splitFile?.name ?? '').base}_{s.splitMode === 'each' ? 'page' : 'part'}-{String(i + 1).padStart(s.splitMode === 'each' ? 3 : 2, '0')}.pdf
                      </p>
                      <p className="text-[11px] text-subtle">Pages {describePages(group)}</p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-xs text-subtle">Enter page ranges such as 1-3, 5, 8- to see the files that will be created.</p>
            )}
          </Card>
        )}
        <JobPanel jobId={s.splitJob} onDismiss={() => s.set({ splitJob: null })} />
      </div>
      <Card className="lg:sticky lg:top-0 lg:self-start">
        <CardHeader title="Split settings" />
        <div className="flex flex-col gap-4">
          <Segmented
            block
            value={s.splitMode}
            onChange={(splitMode) => s.set({ splitMode })}
            options={[
              { value: 'ranges', label: 'Ranges' },
              { value: 'every', label: 'Every N' },
              { value: 'each', label: 'Each page' }
            ]}
          />
          {s.splitMode === 'ranges' && (
            <Field label="Page ranges" hint="Each comma-separated range becomes one file" error={plan.problem ?? undefined}>
              <TextInput value={s.splitRanges} placeholder="e.g. 1-3, 4-7, 8-" invalid={Boolean(plan.problem)} onChange={(e) => s.set({ splitRanges: e.target.value })} />
            </Field>
          )}
          {s.splitMode === 'every' && (
            <Field label="Pages per file">
              <NumberInput value={s.splitEvery} min={1} max={info?.pageCount ?? 100000} onChange={(v) => s.set({ splitEvery: v ?? 1 })} />
            </Field>
          )}
          <OutputFolderField value={outputDir} onChange={setOutputDir} sourceLabel="Same folder as the PDF" />
          <Button variant="primary" size="lg" block disabled={!plan.groups || running || info?.encrypted} onClick={() => void split()}>
            {plan.groups ? `Split into ${plan.groups.length} file${plan.groups.length === 1 ? '' : 's'}` : 'Split'}
          </Button>
        </div>
      </Card>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Compress                                                            */
/* ------------------------------------------------------------------ */

function CompressTab() {
  const s = usePdf()
  const start = useJobs((st) => st.start)
  const job = useJob(s.compressJob)
  const [outputDir, setOutputDir] = useOutputDir()
  const running = job?.status === 'running'

  const compress = async () => {
    try {
      const id = await start({ kind: 'pdf.compress', files: s.compressFiles.map((f) => f.path), outputDir })
      s.set({ compressJob: id })
    } catch {
      /* toast shown */
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-4">
        <DropZone
          accept={['pdf']}
          filter="pdf"
          expandFolders
          compact={s.compressFiles.length > 0}
          title={s.compressFiles.length ? 'Add more PDFs' : 'Drop PDFs to optimize'}
          onFiles={(files) => s.set({ compressFiles: mergeEntries(s.compressFiles, files) })}
        />
        {s.compressFiles.length > 0 && (
          <FileList
            files={s.compressFiles}
            title="Documents"
            disabled={running}
            onClear={() => s.set({ compressFiles: [] })}
            onRemove={(f) => s.set({ compressFiles: s.compressFiles.filter((x) => x.path !== f.path) })}
            renderExtra={(f) => <PageCount path={f.path} />}
          />
        )}
        <JobPanel
          jobId={s.compressJob}
          onDismiss={() => s.set({ compressJob: null })}
          showSizes
          successNote={(j) => (j.results.some((r) => r.status === 'skipped') ? 'Files that could not be made smaller were left as they are' : null)}
        />
      </div>
      <Card className="lg:sticky lg:top-0 lg:self-start">
        <CardHeader title="How compression works" icon={Gauge} />
        <div className="flex flex-col gap-4">
          <p className="text-xs leading-relaxed text-muted">
            FileForge rewrites the PDF structure losslessly: objects are packed into compressed streams and unused data is dropped. Text and images keep their exact quality.
          </p>
          <p className="text-xs leading-relaxed text-subtle">
            Savings vary — scanned documents made of large images usually shrink little, because images are not re-encoded. If no smaller file can be produced, the original is kept and no copy is written.
          </p>
          <OutputFolderField value={outputDir} onChange={setOutputDir} />
          <Button variant="primary" size="lg" block disabled={s.compressFiles.length === 0 || running} onClick={() => void compress()}>
            {s.compressFiles.length ? `Optimize ${s.compressFiles.length} PDF${s.compressFiles.length === 1 ? '' : 's'}` : 'Add PDFs to optimize'}
          </Button>
        </div>
      </Card>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Info                                                                */
/* ------------------------------------------------------------------ */

function InfoTab() {
  const s = usePdf()
  const { info, error } = usePdfInfo(s.infoFile?.path)
  const doc = usePdfDoc(s.infoFile?.path, Boolean(info && !info.encrypted))

  if (!s.infoFile) {
    return (
      <DropZone accept={['pdf']} filter="pdf" multiple={false} title="Drop a PDF to inspect" hint="See page count, sizes, metadata and a preview" className="py-20" onFiles={([file]) => s.set({ infoFile: file })} />
    )
  }

  const sizes = info ? [...new Set(info.pages.map((p) => `${Math.round(p.width)} × ${Math.round(p.height)} pt`))] : []
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <Card>
        <CardHeader
          title={s.infoFile.name}
          description={s.infoFile.path}
          icon={FileText}
          actions={
            <Button size="sm" variant="ghost" onClick={() => s.set({ infoFile: null })}>
              Change file
            </Button>
          }
        />
        {error ? (
          <p className="text-[13px] text-danger">{error}</p>
        ) : !info ? (
          <p className="text-[13px] text-subtle">Reading document…</p>
        ) : (
          <KeyValue
            rows={[
              ['Pages', info.pageCount.toLocaleString()],
              ['File size', formatBytes(info.size)],
              ['PDF version', info.version ?? '—'],
              ['Encrypted', info.encrypted ? 'Yes — password protected' : 'No'],
              ['Title', info.title || '—'],
              ['Author', info.author || '—'],
              ['Subject', info.subject || '—'],
              ['Creator', info.creator || '—'],
              ['Producer', info.producer || '—'],
              ['Created', info.created ? formatDateTime(info.created) : '—'],
              ['Modified', info.modified ? formatDateTime(info.modified) : '—'],
              ['Page sizes', sizes.length ? (sizes.length > 3 ? `${sizes.slice(0, 3).join(', ')} +${sizes.length - 3} more` : sizes.join(', ')) : '—']
            ]}
          />
        )}
      </Card>
      <Card className="flex flex-col items-center">
        <CardHeader title="First page" className="self-stretch" />
        {info?.encrypted ? <EncryptedNotice /> : <PdfThumbnail doc={doc} pageNumber={1} width={240} height={320} />}
      </Card>
    </div>
  )
}

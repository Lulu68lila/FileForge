import { useState } from 'react'
import { create } from 'zustand'
import { ArrowLeftRight, Clapperboard, FileText, Image as ImageIcon, Table2 } from 'lucide-react'
import type { FileEntry, FileFilterId } from '@shared/types'
import type { ImageFormat } from '@shared/schemas'
import { IMAGE_INPUT_EXTENSIONS } from '@shared/fileTypes'
import {
  AUDIO_INPUTS,
  DATA_INPUTS,
  DOCUMENT_INPUTS,
  VIDEO_INPUTS,
  dataTargetsFor,
  documentTargetsFor,
  mediaTargetsFor,
  targetLabel as labelFor,
  type DataTarget,
  type DocumentTarget,
  type MediaTarget
} from '@shared/conversions'
import { cn } from '@/lib/cn'
import { useT } from '@/i18n'
import { useJobs, useJob } from '@/stores/jobs'
import { useSettings } from '@/stores/settings'
import { Card, CardHeader, PageHeader } from '@/components/ui/Surface'
import { TransformTag } from '@/components/ui/TransformTag'
import { Button } from '@/components/ui/Button'
import { Field, NumberInput, Segmented, Slider, Switch, TextInput } from '@/components/ui/Controls'
import { DropZone } from '@/components/processing/DropZone'
import { FileList, mergeEntries } from '@/components/processing/FileList'
import { OutputFolderField, useOutputDir } from '@/components/processing/OutputFolder'
import { JobPanel } from '@/components/processing/JobPanel'

type Category = 'images' | 'documents' | 'data' | 'media'
type ImageTarget = ImageFormat | 'pdf'
type AnyTarget = ImageTarget | DocumentTarget | DataTarget | MediaTarget

interface TargetOption<T extends string> {
  value: T
  label: string
  description: string
}

const IMAGE_TARGETS: TargetOption<ImageTarget>[] = [
  { value: 'jpeg', label: 'JPG', description: 'Photos, smallest' },
  { value: 'png', label: 'PNG', description: 'Lossless, transparency' },
  { value: 'webp', label: 'WebP', description: 'Modern, compact' },
  { value: 'avif', label: 'AVIF', description: 'Best compression' },
  { value: 'tiff', label: 'TIFF', description: 'Archival, lossless' },
  { value: 'gif', label: 'GIF', description: 'Legacy, 256 colours' },
  { value: 'pdf', label: 'PDF', description: 'One document' }
]

const DOCUMENT_TARGET_OPTIONS: TargetOption<DocumentTarget>[] = [
  { value: 'pdf', label: 'PDF', description: 'Ready to print or share' },
  { value: 'html', label: 'HTML', description: 'Opens in any browser' },
  { value: 'txt', label: 'Text', description: 'Words only, no layout' },
  { value: 'png', label: 'PNG', description: 'PDF pages as images' },
  { value: 'jpeg', label: 'JPG', description: 'PDF pages, smaller' }
]

const DATA_TARGET_OPTIONS: TargetOption<DataTarget>[] = [
  { value: 'xlsx', label: 'Excel', description: 'Opens in Excel' },
  { value: 'csv', label: 'CSV', description: 'Comma-separated' },
  { value: 'tsv', label: 'TSV', description: 'Tab-separated' },
  { value: 'json', label: 'JSON', description: 'For apps and code' }
]

const MEDIA_TARGET_OPTIONS: TargetOption<MediaTarget>[] = [
  { value: 'mp4', label: 'MP4', description: 'Video, plays everywhere' },
  { value: 'webm', label: 'WebM', description: 'Video for the web' },
  { value: 'mkv', label: 'MKV', description: 'Same quality, new box' },
  { value: 'gif', label: 'GIF', description: 'Short animated clip' },
  { value: 'mp3', label: 'MP3', description: 'Audio, universal' },
  { value: 'm4a', label: 'M4A', description: 'Audio, Apple devices' },
  { value: 'wav', label: 'WAV', description: 'Audio, uncompressed' },
  { value: 'flac', label: 'FLAC', description: 'Audio, lossless' },
  { value: 'ogg', label: 'OGG', description: 'Audio, open format' }
]

const CATEGORY: Record<Category, { accept: string[]; filter: FileFilterId; noun: string; hint: string; empty: string }> = {
  images: {
    accept: [...IMAGE_INPUT_EXTENSIONS],
    filter: 'images',
    noun: 'image',
    hint: 'PNG, JPG, WebP, TIFF, AVIF and GIF · batches of any size',
    empty: 'Drop images or a folder here'
  },
  documents: {
    accept: Object.keys(DOCUMENT_INPUTS),
    filter: 'documents',
    noun: 'document',
    hint: 'Word (.docx), PDF, Markdown, HTML and text files',
    empty: 'Drop documents or a folder here'
  },
  data: {
    accept: [...DATA_INPUTS],
    filter: 'data',
    noun: 'file',
    hint: 'Excel (.xlsx), CSV, TSV and JSON · the first sheet of a workbook is used',
    empty: 'Drop spreadsheets or data files here'
  },
  media: {
    accept: [...VIDEO_INPUTS, ...AUDIO_INPUTS],
    filter: 'media',
    noun: 'file',
    hint: 'MP4, MOV, MKV, AVI, WebM, MP3, WAV, FLAC, M4A and more',
    empty: 'Drop audio or video files here'
  }
}

const LOSSY = new Set<ImageTarget>(['jpeg', 'webp', 'avif'])

interface ConverterState {
  category: Category
  files: Record<Category, FileEntry[]>
  imageTarget: ImageTarget
  documentTarget: DocumentTarget
  dataTarget: DataTarget
  mediaTarget: MediaTarget
  quality: number | null
  lossless: boolean
  keepMetadata: boolean | null
  pageSize: 'image' | 'a4' | 'letter'
  margin: number
  pdfName: string
  dpi: number
  mediaQuality: 'high' | 'balanced' | 'small'
  jobId: string | null
  set(patch: Partial<Omit<ConverterState, 'set'>>): void
}

const useConverter = create<ConverterState>((set) => ({
  category: 'images',
  files: { images: [], documents: [], data: [], media: [] },
  imageTarget: 'webp',
  documentTarget: 'pdf',
  dataTarget: 'xlsx',
  mediaTarget: 'mp4',
  quality: null,
  lossless: false,
  keepMetadata: null,
  pageSize: 'a4',
  margin: 24,
  pdfName: 'Images',
  dpi: 150,
  mediaQuality: 'balanced',
  jobId: null,
  set: (patch) => set(patch)
}))

function sourceLabel(ext: string): string {
  return ext === 'jpeg' ? 'JPG' : ext === 'tif' ? 'TIFF' : ext.toUpperCase()
}

/** Whether a file of this extension can go to the selected target in this category. */
function supports(category: Category, ext: string, target: AnyTarget): boolean {
  switch (category) {
    case 'images':
      return true
    case 'documents':
      return documentTargetsFor(ext).includes(target as DocumentTarget)
    case 'data':
      return dataTargetsFor(ext).includes(target as DataTarget)
    case 'media':
      return mediaTargetsFor(ext).includes(target as MediaTarget)
  }
}

function TargetGrid<T extends string>({ options, value, onChange, columns = 3 }: { options: TargetOption<T>[]; value: T; onChange: (v: T) => void; columns?: number }) {
  return (
    <div className={cn('grid gap-1.5', columns === 2 ? 'grid-cols-2' : 'grid-cols-3')} role="radiogroup" aria-label="Output format">
      {options.map((option) => {
        const active = value === option.value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              'flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors duration-100',
              active ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-strong hover:bg-hover'
            )}
          >
            <span className={cn('text-[13px] font-medium', active ? 'text-accent-text' : 'text-fg')}>{option.label}</span>
            <span className="mt-0.5 text-[11px] leading-tight text-subtle">{option.description}</span>
          </button>
        )
      })}
    </div>
  )
}

export default function ConverterPage() {
  const t = useT()
  const s = useConverter()
  const defaults = useSettings((st) => st.settings?.processing)
  const start = useJobs((st) => st.start)
  const job = useJob(s.jobId)
  const [outputDir, setOutputDir] = useOutputDir()
  const [starting, setStarting] = useState(false)

  const category = s.category
  const meta = CATEGORY[category]
  const files = s.files[category]
  const setFiles = (next: FileEntry[]) => s.set({ files: { ...s.files, [category]: next } })
  const quality = s.quality ?? defaults?.defaultQuality ?? 82
  const keepMetadata = s.keepMetadata ?? defaults?.keepMetadata ?? false
  const running = job?.status === 'running'

  const target: AnyTarget =
    category === 'images' ? s.imageTarget : category === 'documents' ? s.documentTarget : category === 'data' ? s.dataTarget : s.mediaTarget
  const options: TargetOption<AnyTarget>[] =
    category === 'images' ? IMAGE_TARGETS : category === 'documents' ? DOCUMENT_TARGET_OPTIONS : category === 'data' ? DATA_TARGET_OPTIONS : MEDIA_TARGET_OPTIONS
  const label = options.find((o) => o.value === target)?.label ?? labelFor(target)
  const supported = files.filter((f) => supports(category, f.ext, target))
  const unsupported = files.length - supported.length

  const convert = async () => {
    if (supported.length === 0) return
    setStarting(true)
    try {
      const paths = supported.map((f) => f.path)
      let id: string
      if (category === 'images') {
        id =
          s.imageTarget === 'pdf'
            ? await start({ kind: 'convert.imagesToPdf', files: paths, pageSize: s.pageSize, margin: s.margin, outputDir, outputName: s.pdfName.trim() || 'Images' })
            : await start({ kind: 'convert.images', files: paths, format: s.imageTarget, quality, lossless: s.lossless, keepMetadata, outputDir })
      } else if (category === 'documents') {
        id = await start({ kind: 'convert.documents', files: paths, target: s.documentTarget, scale: s.dpi / 72, outputDir })
      } else if (category === 'data') {
        id = await start({ kind: 'convert.data', files: paths, target: s.dataTarget, outputDir })
      } else {
        id = await start({ kind: 'convert.media', files: paths, target: s.mediaTarget, quality: s.mediaQuality, outputDir })
      }
      s.set({ jobId: id })
    } catch {
      /* toast already shown */
    } finally {
      setStarting(false)
    }
  }

  const count = supported.length
  const buttonLabel =
    files.length === 0
      ? `Add ${meta.noun}s to convert`
      : count === 0
        ? `None of these files can become ${label}`
        : category === 'images' && s.imageTarget === 'pdf'
          ? `Create PDF from ${count} image${count === 1 ? '' : 's'}`
          : `Convert ${count} ${meta.noun}${count === 1 ? '' : 's'} to ${label}`

  return (
    <div>
      <PageHeader
        icon={ArrowLeftRight}
        title={t('nav.converter')}
        description={t('tool.converter.description')}
        actions={
          <Segmented<Category>
            value={category}
            onChange={(next) => s.set({ category: next })}
            ariaLabel="File type"
            options={[
              { value: 'images', label: 'Images', icon: <ImageIcon size={14} /> },
              { value: 'documents', label: 'Documents', icon: <FileText size={14} /> },
              { value: 'data', label: 'Data', icon: <Table2 size={14} /> },
              { value: 'media', label: 'Audio & video', icon: <Clapperboard size={14} /> }
            ]}
          />
        }
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          <DropZone
            key={category}
            accept={meta.accept}
            filter={meta.filter}
            expandFolders
            compact={files.length > 0}
            title={files.length > 0 ? `Add more ${meta.noun}s` : meta.empty}
            hint={meta.hint}
            onFiles={(added) => setFiles(mergeEntries(files, added))}
          />
          {files.length > 0 && (
            <FileList
              files={files}
              disabled={running}
              onClear={() => setFiles([])}
              onRemove={(entry) => setFiles(files.filter((f) => f.path !== entry.path))}
              renderExtra={(entry) =>
                supports(category, entry.ext, target) ? (
                  <TransformTag from={sourceLabel(entry.ext)} to={label} className="hidden sm:inline-flex" />
                ) : (
                  <span className="hidden shrink-0 text-[11px] text-warning sm:inline">Not convertible to {label}</span>
                )
              }
            />
          )}
          {unsupported > 0 && count > 0 && (
            <p className="text-xs text-warning">
              {unsupported} file{unsupported === 1 ? '' : 's'} can't become {label} and will be skipped
            </p>
          )}
          <JobPanel jobId={s.jobId} onDismiss={() => s.set({ jobId: null })} showSizes={category === 'images' && s.imageTarget !== 'pdf'} />
        </div>

        <div className="flex flex-col gap-4 lg:sticky lg:top-0 lg:self-start">
          <Card>
            <CardHeader title="Convert to" description="Choose the output format" />
            {category === 'images' && <TargetGrid options={IMAGE_TARGETS} value={s.imageTarget} onChange={(v) => s.set({ imageTarget: v })} />}
            {category === 'documents' && <TargetGrid options={DOCUMENT_TARGET_OPTIONS} value={s.documentTarget} onChange={(v) => s.set({ documentTarget: v })} />}
            {category === 'data' && <TargetGrid options={DATA_TARGET_OPTIONS} value={s.dataTarget} onChange={(v) => s.set({ dataTarget: v })} columns={2} />}
            {category === 'media' && <TargetGrid options={MEDIA_TARGET_OPTIONS} value={s.mediaTarget} onChange={(v) => s.set({ mediaTarget: v })} />}
          </Card>

          <Card>
            <CardHeader title="Options" />
            <div className="flex flex-col gap-4">
              {category === 'images' && s.imageTarget === 'pdf' && (
                <>
                  <Field label="Page size">
                    <Segmented
                      block
                      value={s.pageSize}
                      onChange={(pageSize) => s.set({ pageSize })}
                      options={[
                        { value: 'a4', label: 'A4' },
                        { value: 'letter', label: 'Letter' },
                        { value: 'image', label: 'Fit image' }
                      ]}
                    />
                  </Field>
                  <Field label="Margin" hint="In points (72 pt = 1 inch)">
                    <NumberInput value={s.margin} min={0} max={144} suffix="pt" onChange={(v) => s.set({ margin: v ?? 0 })} />
                  </Field>
                  <Field label="File name">
                    <TextInput value={s.pdfName} onChange={(e) => s.set({ pdfName: e.target.value })} placeholder="Images" />
                  </Field>
                  <p className="text-xs text-subtle">Images are added in list order, one per page</p>
                </>
              )}
              {category === 'images' && s.imageTarget !== 'pdf' && (
                <>
                  {LOSSY.has(s.imageTarget) && !(s.lossless && s.imageTarget !== 'jpeg') && (
                    <Field label="Quality" aside={quality}>
                      <Slider min={1} max={100} value={quality} onChange={(v) => s.set({ quality: v })} ariaLabel="Quality" />
                    </Field>
                  )}
                  {(s.imageTarget === 'webp' || s.imageTarget === 'avif') && (
                    <Switch label="Lossless" description="Pixel-perfect, larger files" checked={s.lossless} onChange={(lossless) => s.set({ lossless })} />
                  )}
                  {s.imageTarget === 'png' && <p className="text-xs text-subtle">PNG is lossless and written with maximum compression</p>}
                  {s.imageTarget === 'tiff' && <p className="text-xs text-subtle">TIFF is written losslessly with LZW compression</p>}
                  {s.imageTarget === 'gif' && <p className="text-xs text-subtle">GIF supports 256 colours; animated inputs keep their frames</p>}
                  <Switch label="Keep metadata" description="Camera, date and location (EXIF)" checked={keepMetadata} onChange={(v) => s.set({ keepMetadata: v })} />
                </>
              )}
              {category === 'documents' && (s.documentTarget === 'png' || s.documentTarget === 'jpeg') && (
                <Field label="Resolution" hint="One image per PDF page">
                  <Segmented
                    block
                    value={String(s.dpi)}
                    onChange={(v) => s.set({ dpi: Number(v) })}
                    options={[
                      { value: '96', label: 'Screen' },
                      { value: '150', label: 'Standard' },
                      { value: '300', label: 'Print' }
                    ]}
                  />
                </Field>
              )}
              {category === 'documents' && s.documentTarget === 'pdf' && (
                <p className="text-xs text-subtle">Word, Markdown, HTML and text become A4 pages. Complex Word layouts are simplified</p>
              )}
              {category === 'documents' && s.documentTarget === 'txt' && <p className="text-xs text-subtle">Keeps the words and paragraphs, drops formatting and images</p>}
              {category === 'data' && <p className="text-xs text-subtle">The first row is used as column names. Excel files use their first sheet</p>}
              {category === 'media' && (
                <>
                  {s.mediaTarget !== 'mkv' && s.mediaTarget !== 'wav' && s.mediaTarget !== 'flac' && (
                    <Field label="Quality">
                      <Segmented
                        block
                        value={s.mediaQuality}
                        onChange={(mediaQuality) => s.set({ mediaQuality })}
                        options={[
                          { value: 'high', label: 'High' },
                          { value: 'balanced', label: 'Balanced' },
                          { value: 'small', label: 'Small file' }
                        ]}
                      />
                    </Field>
                  )}
                  {s.mediaTarget === 'mkv' && <p className="text-xs text-subtle">Copies the streams into an MKV container without re-encoding, so it's fast and lossless</p>}
                  {['mp3', 'm4a', 'wav', 'flac', 'ogg'].includes(s.mediaTarget) && <p className="text-xs text-subtle">From a video, only the soundtrack is kept</p>}
                </>
              )}
              <OutputFolderField value={outputDir} onChange={setOutputDir} />
              <Button variant="primary" size="lg" block disabled={count === 0 || running} loading={starting} onClick={() => void convert()}>
                {buttonLabel}
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}

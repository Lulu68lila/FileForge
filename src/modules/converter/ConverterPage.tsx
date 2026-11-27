import { useState } from 'react'
import { create } from 'zustand'
import { ArrowLeftRight, ArrowRight } from 'lucide-react'
import type { FileEntry } from '@shared/types'
import type { ImageFormat } from '@shared/schemas'
import { IMAGE_INPUT_EXTENSIONS } from '@shared/fileTypes'
import { cn } from '@/lib/cn'
import { useT } from '@/i18n'
import { useJobs, useJob } from '@/stores/jobs'
import { useSettings } from '@/stores/settings'
import { Badge, Card, CardHeader, PageHeader } from '@/components/ui/Surface'
import { Button } from '@/components/ui/Button'
import { Field, NumberInput, Segmented, Slider, Switch, TextInput } from '@/components/ui/Controls'
import { DropZone } from '@/components/processing/DropZone'
import { FileList, mergeEntries } from '@/components/processing/FileList'
import { OutputFolderField, useOutputDir } from '@/components/processing/OutputFolder'
import { JobPanel } from '@/components/processing/JobPanel'

type Target = ImageFormat | 'pdf'

const TARGETS: { value: Target; label: string; description: string }[] = [
  { value: 'jpeg', label: 'JPG', description: 'Photos, smallest' },
  { value: 'png', label: 'PNG', description: 'Lossless, transparency' },
  { value: 'webp', label: 'WebP', description: 'Modern, compact' },
  { value: 'avif', label: 'AVIF', description: 'Best compression' },
  { value: 'tiff', label: 'TIFF', description: 'Archival, lossless' },
  { value: 'gif', label: 'GIF', description: 'Legacy, 256 colours' },
  { value: 'pdf', label: 'PDF', description: 'One document' }
]

const LOSSY = new Set<Target>(['jpeg', 'webp', 'avif'])

interface ConverterState {
  files: FileEntry[]
  target: Target
  quality: number | null
  lossless: boolean
  keepMetadata: boolean | null
  pageSize: 'image' | 'a4' | 'letter'
  margin: number
  pdfName: string
  jobId: string | null
  set(patch: Partial<Omit<ConverterState, 'set'>>): void
}

const useConverter = create<ConverterState>((set) => ({
  files: [],
  target: 'webp',
  quality: null,
  lossless: false,
  keepMetadata: null,
  pageSize: 'a4',
  margin: 24,
  pdfName: 'Images',
  jobId: null,
  set: (patch) => set(patch)
}))

function sourceLabel(ext: string): string {
  return ext === 'jpeg' ? 'JPG' : ext === 'tif' ? 'TIFF' : ext.toUpperCase()
}

export default function ConverterPage() {
  const t = useT()
  const s = useConverter()
  const defaults = useSettings((st) => st.settings?.processing)
  const start = useJobs((st) => st.start)
  const job = useJob(s.jobId)
  const [outputDir, setOutputDir] = useOutputDir()
  const [starting, setStarting] = useState(false)

  const quality = s.quality ?? defaults?.defaultQuality ?? 82
  const keepMetadata = s.keepMetadata ?? defaults?.keepMetadata ?? false
  const running = job?.status === 'running'
  const targetLabel = TARGETS.find((x) => x.value === s.target)?.label ?? ''

  const convert = async () => {
    if (s.files.length === 0) return
    setStarting(true)
    try {
      const files = s.files.map((f) => f.path)
      const id =
        s.target === 'pdf'
          ? await start({ kind: 'convert.imagesToPdf', files, pageSize: s.pageSize, margin: s.margin, outputDir, outputName: s.pdfName.trim() || 'Images' })
          : await start({ kind: 'convert.images', files, format: s.target, quality, lossless: s.lossless, keepMetadata, outputDir })
      s.set({ jobId: id })
    } catch {
      /* toast already shown */
    } finally {
      setStarting(false)
    }
  }

  return (
    <div>
      <PageHeader icon={ArrowLeftRight} title={t('nav.converter')} description={t('tool.converter.description')} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          <DropZone
            accept={[...IMAGE_INPUT_EXTENSIONS]}
            filter="images"
            expandFolders
            compact={s.files.length > 0}
            title={s.files.length > 0 ? 'Add more images' : 'Drop images or a folder here'}
            hint="PNG, JPG, WebP, TIFF, AVIF and GIF · batches of any size"
            onFiles={(files) => s.set({ files: mergeEntries(s.files, files) })}
          />
          {s.files.length > 0 && (
            <FileList
              files={s.files}
              disabled={running}
              onClear={() => s.set({ files: [] })}
              onRemove={(entry) => s.set({ files: s.files.filter((f) => f.path !== entry.path) })}
              renderExtra={(entry) => (
                <span className="hidden shrink-0 items-center gap-1.5 text-[11px] text-subtle sm:flex">
                  <Badge>{sourceLabel(entry.ext)}</Badge>
                  <ArrowRight size={11} />
                  <Badge tone="accent">{targetLabel}</Badge>
                </span>
              )}
            />
          )}
          <JobPanel jobId={s.jobId} onDismiss={() => s.set({ jobId: null })} showSizes={s.target !== 'pdf'} />
        </div>

        <div className="flex flex-col gap-4 lg:sticky lg:top-0 lg:self-start">
          <Card>
            <CardHeader title="Convert to" description="Choose the output format" />
            <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Output format">
              {TARGETS.map((target) => {
                const active = s.target === target.value
                return (
                  <button
                    key={target.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => s.set({ target: target.value })}
                    className={cn(
                      'flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors duration-100',
                      active ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-strong hover:bg-hover'
                    )}
                  >
                    <span className={cn('text-[13px] font-semibold', active ? 'text-accent-text' : 'text-fg')}>{target.label}</span>
                    <span className="mt-0.5 text-[11px] leading-tight text-subtle">{target.description}</span>
                  </button>
                )
              })}
            </div>
          </Card>

          <Card>
            <CardHeader title="Options" />
            <div className="flex flex-col gap-4">
              {s.target === 'pdf' ? (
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
                  <p className="text-xs text-subtle">Images are added in list order, one per page. Photos are rotated according to their EXIF orientation.</p>
                </>
              ) : (
                <>
                  {LOSSY.has(s.target) && !(s.lossless && s.target !== 'jpeg') && (
                    <Field label="Quality" aside={quality}>
                      <Slider min={1} max={100} value={quality} onChange={(v) => s.set({ quality: v })} ariaLabel="Quality" />
                    </Field>
                  )}
                  {(s.target === 'webp' || s.target === 'avif') && (
                    <Switch label="Lossless" description="Pixel-perfect, larger files" checked={s.lossless} onChange={(lossless) => s.set({ lossless })} />
                  )}
                  {s.target === 'png' && <p className="text-xs text-subtle">PNG is lossless. Files are written with maximum compression.</p>}
                  {s.target === 'tiff' && <p className="text-xs text-subtle">TIFF is written losslessly with LZW compression.</p>}
                  {s.target === 'gif' && <p className="text-xs text-subtle">GIF supports 256 colours. Animated GIF and WebP inputs keep their frames.</p>}
                  <Switch label="Keep metadata" description="Camera, date and location (EXIF)" checked={keepMetadata} onChange={(v) => s.set({ keepMetadata: v })} />
                </>
              )}
              <OutputFolderField value={outputDir} onChange={setOutputDir} />
              <Button variant="primary" size="lg" block disabled={s.files.length === 0 || running} loading={starting} onClick={() => void convert()}>
                {s.files.length === 0
                  ? 'Add images to convert'
                  : s.target === 'pdf'
                    ? `Create PDF from ${s.files.length} image${s.files.length === 1 ? '' : 's'}`
                    : `Convert ${s.files.length} image${s.files.length === 1 ? '' : 's'} to ${targetLabel}`}
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}

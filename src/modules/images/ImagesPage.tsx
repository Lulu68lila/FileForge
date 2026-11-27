import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import {
  ArrowLeftRight,
  ArrowUpDown,
  Crop,
  Image as ImageIcon,
  Info,
  LoaderCircle,
  Plus,
  RotateCcw,
  RotateCw,
  SplitSquareHorizontal,
  X
} from 'lucide-react'
import type { FileEntry, ImageMetadata, ImagePreview } from '@shared/types'
import { defaultImageOps, type ImageOps } from '@shared/schemas'
import { IMAGE_INPUT_EXTENSIONS } from '@shared/fileTypes'
import { formatBytes, savingsPercent } from '@shared/format'
import { cn } from '@/lib/cn'
import { api, errorMessage } from '@/lib/api'
import { useT } from '@/i18n'
import { useJob, useJobs } from '@/stores/jobs'
import { useSettings } from '@/stores/settings'
import { toast } from '@/stores/toasts'
import { Card, CardHeader, Divider, EmptyState, KeyValue, PageHeader } from '@/components/ui/Surface'
import { Button, IconButton } from '@/components/ui/Button'
import { Field, NumberInput, Segmented, Select, Slider, Switch, TextInput } from '@/components/ui/Controls'
import { DropZone } from '@/components/processing/DropZone'
import { mergeEntries } from '@/components/processing/FileList'
import { OutputFolderField, useOutputDir } from '@/components/processing/OutputFolder'
import { JobPanel } from '@/components/processing/JobPanel'
import { CompareView } from './CompareView'
import { CropEditor, centeredCrop } from './CropEditor'

type View = 'compare' | 'crop' | 'info'

const RATIOS: { value: string; label: string; ratio: number | null }[] = [
  { value: 'free', label: 'Free', ratio: null },
  { value: '1:1', label: '1:1', ratio: 1 },
  { value: '4:3', label: '4:3', ratio: 4 / 3 },
  { value: '3:2', label: '3:2', ratio: 3 / 2 },
  { value: '16:9', label: '16:9', ratio: 16 / 9 },
  { value: '3:4', label: '3:4', ratio: 3 / 4 }
]

interface ImagesState {
  files: FileEntry[]
  selected: string | null
  ops: ImageOps | null
  ratio: string
  suffix: string
  view: View
  jobId: string | null
  set(patch: Partial<Omit<ImagesState, 'set'>>): void
}

const useImages = create<ImagesState>((set) => ({
  files: [],
  selected: null,
  ops: null,
  ratio: 'free',
  suffix: '-edited',
  view: 'compare',
  jobId: null,
  set: (patch) => set(patch)
}))

const LOSSY = new Set(['jpeg', 'webp', 'avif'])

function effectiveFormat(ops: ImageOps, ext: string): string {
  if (ops.format !== 'original') return ops.format
  if (ext === 'jpg') return 'jpeg'
  if (ext === 'tif') return 'tiff'
  return ext
}

export default function ImagesPage() {
  const t = useT()
  const s = useImages()
  const processing = useSettings((st) => st.settings?.processing)
  const start = useJobs((st) => st.start)
  const job = useJob(s.jobId)
  const [outputDir, setOutputDir] = useOutputDir()
  const [meta, setMeta] = useState<ImageMetadata | null>(null)
  const [preview, setPreview] = useState<ImagePreview | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const requestId = useRef(0)

  const ops: ImageOps = s.ops ?? {
    ...defaultImageOps,
    quality: processing?.defaultQuality ?? defaultImageOps.quality,
    keepMetadata: processing?.keepMetadata ?? false
  }
  const setOps = (patch: Partial<ImageOps>) => s.set({ ops: { ...ops, ...patch } })
  const selected = s.files.find((f) => f.path === s.selected) ?? s.files[0] ?? null
  const format = selected ? effectiveFormat(ops, selected.ext) : 'jpeg'
  const running = job?.status === 'running'

  // Metadata for the selected image (dimensions drive the preview/crop geometry).
  useEffect(() => {
    setMeta(null)
    if (!selected) return
    let cancelled = false
    api.image.metadata(selected.path).then(
      (m) => !cancelled && setMeta(m),
      (error) => !cancelled && setPreviewError(errorMessage(error))
    )
    return () => {
      cancelled = true
    }
  }, [selected?.path])

  // Debounced live preview of the current settings on the selected image.
  const opsKey = JSON.stringify(ops)
  useEffect(() => {
    if (!selected || s.view === 'info') return
    const id = ++requestId.current
    setPreviewing(true)
    setPreviewError(null)
    const timer = window.setTimeout(() => {
      api.image.preview(selected.path, ops).then(
        (result) => {
          if (id === requestId.current) {
            setPreview(result)
            setPreviewing(false)
          }
        },
        (error) => {
          if (id === requestId.current) {
            setPreview(null)
            setPreviewError(errorMessage(error))
            setPreviewing(false)
          }
        }
      )
    }, 350)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.path, opsKey, s.view])

  const aspect = meta ? meta.orientedWidth / Math.max(1, meta.orientedHeight) : 1
  const aligned = !ops.crop && ops.rotate.angle === 0 && !ops.rotate.flipH && !ops.rotate.flipV && ops.resize.mode !== 'cover'
  const originalSrc = selected ? api.files.mediaUrl(selected.path, 1600) : ''
  const savings = preview && selected ? savingsPercent(selected.size, preview.size) : null

  const ratioValue = RATIOS.find((r) => r.value === s.ratio)?.ratio ?? null

  const run = async () => {
    if (s.files.length === 0) return
    try {
      const id = await start({ kind: 'image.process', files: s.files.map((f) => f.path), ops, suffix: s.suffix, outputDir })
      s.set({ jobId: id })
    } catch {
      /* toast shown */
    }
  }

  const summary = useMemo(() => {
    const parts: string[] = []
    if (ops.format !== 'original') parts.push(`→ ${ops.format.toUpperCase()}`)
    if (ops.resize.mode !== 'none') parts.push('resize')
    if (ops.crop) parts.push('crop')
    if (ops.rotate.angle || ops.rotate.flipH || ops.rotate.flipV) parts.push('rotate/flip')
    return parts.join(' · ')
  }, [ops])

  if (s.files.length === 0) {
    return (
      <div>
        <PageHeader icon={ImageIcon} title={t('nav.images')} description={t('tool.images.description')} />
        <DropZone
          accept={[...IMAGE_INPUT_EXTENSIONS]}
          filter="images"
          expandFolders
          title="Drop images to compress, resize, crop or rotate"
          hint="Settings apply to every image in the batch; the preview shows the selected one."
          className="py-20"
          onFiles={(files) => s.set({ files: mergeEntries(s.files, files), selected: files[0]?.path ?? null })}
        />
      </div>
    )
  }

  return (
    <div>
      <PageHeader icon={ImageIcon} title={t('nav.images')} description={t('tool.images.description')} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card padded={false} className="overflow-hidden">
            <div className="flex h-12 items-center justify-between gap-3 border-b border-line px-4">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium text-fg">{selected?.name}</p>
                <p className="text-[11px] text-subtle tabular">
                  {meta ? `${meta.orientedWidth} × ${meta.orientedHeight} px · ${meta.format.toUpperCase()} · ` : ''}
                  {selected && formatBytes(selected.size)}
                </p>
              </div>
              <Segmented<View>
                size="sm"
                value={s.view}
                onChange={(view) => {
                  if (view === 'crop' && !ops.crop) setOps({ crop: centeredCrop(ratioValue, aspect) })
                  s.set({ view })
                }}
                options={[
                  { value: 'compare', label: 'Compare', icon: <SplitSquareHorizontal size={13} /> },
                  { value: 'crop', label: 'Crop', icon: <Crop size={13} /> },
                  { value: 'info', label: 'Info', icon: <Info size={13} /> }
                ]}
              />
            </div>
            <div className="relative h-[440px] bg-sunken p-4">
              {s.view === 'info' ? (
                <MetadataView meta={meta} />
              ) : s.view === 'crop' && ops.crop ? (
                <CropEditor src={originalSrc} aspect={aspect} crop={ops.crop} ratio={ratioValue} onChange={(crop) => setOps({ crop })} />
              ) : (
                <CompareView
                  originalSrc={originalSrc}
                  resultSrc={preview ? api.files.mediaUrl(preview.path) : null}
                  aspect={aspect}
                  resultAspect={preview ? preview.width / Math.max(1, preview.height) : null}
                  aligned={aligned}
                  originalLabel={`Original · ${selected ? formatBytes(selected.size) : ''}`}
                  resultLabel={preview ? `Result · ${formatBytes(preview.size)}` : 'Result'}
                />
              )}
              {previewing && s.view === 'compare' && (
                <div className="absolute right-6 bottom-6 flex items-center gap-2 rounded-md bg-black/60 px-2.5 py-1.5 text-[11px] text-white">
                  <LoaderCircle size={12} className="animate-spin" /> Updating preview
                </div>
              )}
              {previewError && s.view !== 'info' && (
                <div className="absolute inset-x-6 bottom-6 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">{previewError}</div>
              )}
            </div>
            <div className="flex items-center justify-between gap-4 border-t border-line px-4 py-3 text-xs tabular">
              <div className="flex items-center gap-5">
                <span className="text-muted">
                  Original <span className="font-medium text-fg">{selected ? formatBytes(selected.size) : '—'}</span>
                </span>
                <span className="text-muted">
                  Result <span className="font-medium text-fg">{preview ? formatBytes(preview.size) : '—'}</span>
                </span>
                {preview && <span className="text-muted">{`${preview.width} × ${preview.height} px`}</span>}
              </div>
              {savings !== null && (
                <span className={cn('font-medium', savings >= 0 ? 'text-success' : 'text-warning')}>
                  {savings >= 0 ? `${savings.toFixed(1)}% smaller` : `${Math.abs(savings).toFixed(1)}% larger — try a lower quality or another format`}
                </span>
              )}
            </div>
          </Card>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {s.files.slice(0, 300).map((file) => (
              <div key={file.path} className="group relative shrink-0">
                <button
                  type="button"
                  onClick={() => s.set({ selected: file.path })}
                  title={file.name}
                  className={cn(
                    'block overflow-hidden rounded-lg border-2 transition-colors',
                    file.path === selected?.path ? 'border-accent' : 'border-transparent hover:border-line-strong'
                  )}
                >
                  <img src={api.files.mediaUrl(file.path, 120)} alt={file.name} className="checkerboard h-14 w-14 object-cover" loading="lazy" />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${file.name}`}
                  disabled={running}
                  onClick={() => {
                    const files = s.files.filter((f) => f.path !== file.path)
                    s.set({ files, selected: s.selected === file.path ? (files[0]?.path ?? null) : s.selected })
                  }}
                  className="absolute -top-1.5 -right-1.5 hidden h-5 w-5 items-center justify-center rounded-full border border-line-strong bg-raised text-muted group-focus-within:flex group-hover:flex hover:text-fg"
                >
                  <X size={11} />
                </button>
              </div>
            ))}
            <AddMore onFiles={(files) => s.set({ files: mergeEntries(s.files, files) })} />
            <span className="ml-2 shrink-0 text-xs text-subtle">
              {s.files.length} image{s.files.length === 1 ? '' : 's'}
            </span>
            <Button size="sm" variant="ghost" className="ml-auto" disabled={running} onClick={() => s.set({ files: [], selected: null, jobId: null })}>
              Clear all
            </Button>
          </div>

          <JobPanel jobId={s.jobId} onDismiss={() => s.set({ jobId: null })} showSizes />
        </div>

        <div className="flex flex-col gap-4 lg:sticky lg:top-0 lg:self-start">
          <Card>
            <CardHeader title="Format & compression" />
            <div className="flex flex-col gap-4">
              <Field label="Output format">
                <Select
                  value={ops.format}
                  onChange={(v) => setOps({ format: v })}
                  options={[
                    { value: 'original', label: 'Keep original format' },
                    { value: 'jpeg', label: 'JPG' },
                    { value: 'png', label: 'PNG' },
                    { value: 'webp', label: 'WebP' },
                    { value: 'avif', label: 'AVIF' },
                    { value: 'tiff', label: 'TIFF' },
                    { value: 'gif', label: 'GIF' }
                  ]}
                  ariaLabel="Output format"
                />
              </Field>
              {LOSSY.has(format) && !(ops.lossless && format !== 'jpeg') && (
                <Field label="Quality" aside={ops.quality} hint="80–85 is visually lossless for most photos.">
                  <Slider min={1} max={100} value={ops.quality} onChange={(quality) => setOps({ quality })} ariaLabel="Quality" />
                </Field>
              )}
              {(format === 'webp' || format === 'avif') && <Switch label="Lossless" checked={ops.lossless} onChange={(lossless) => setOps({ lossless })} />}
              {format === 'png' && (
                <>
                  <Switch label="Reduce colours" description="Palette PNG — much smaller, ideal for graphics" checked={ops.pngPalette} onChange={(pngPalette) => setOps({ pngPalette })} />
                  {ops.pngPalette && (
                    <Field label="Palette quality" aside={ops.quality}>
                      <Slider min={1} max={100} value={ops.quality} onChange={(quality) => setOps({ quality })} ariaLabel="Palette quality" />
                    </Field>
                  )}
                </>
              )}
              <Switch label="Keep metadata" description="EXIF camera, date and GPS data" checked={ops.keepMetadata} onChange={(keepMetadata) => setOps({ keepMetadata })} />
            </div>
          </Card>

          <Card>
            <CardHeader title="Resize" />
            <div className="flex flex-col gap-3">
              <Segmented
                block
                size="sm"
                value={ops.resize.mode}
                onChange={(mode) => setOps({ resize: { ...ops.resize, mode } })}
                options={[
                  { value: 'none', label: 'Original' },
                  { value: 'percent', label: 'Percent' },
                  { value: 'fit', label: 'Fit' },
                  { value: 'cover', label: 'Fill' }
                ]}
              />
              {ops.resize.mode === 'percent' && (
                <Field label="Scale" aside={`${ops.resize.percent}%`}>
                  <Slider min={5} max={200} value={ops.resize.percent} onChange={(percent) => setOps({ resize: { ...ops.resize, percent } })} ariaLabel="Scale percent" />
                </Field>
              )}
              {(ops.resize.mode === 'fit' || ops.resize.mode === 'cover') && (
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Max width">
                    <NumberInput value={ops.resize.width} allowEmpty placeholder="Auto" min={1} max={65535} suffix="px" onChange={(width) => setOps({ resize: { ...ops.resize, width } })} />
                  </Field>
                  <Field label="Max height">
                    <NumberInput value={ops.resize.height} allowEmpty placeholder="Auto" min={1} max={65535} suffix="px" onChange={(height) => setOps({ resize: { ...ops.resize, height } })} />
                  </Field>
                </div>
              )}
              {ops.resize.mode !== 'none' && (
                <Switch label="Never enlarge" checked={ops.resize.withoutEnlargement} onChange={(withoutEnlargement) => setOps({ resize: { ...ops.resize, withoutEnlargement } })} />
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Rotate, flip & crop" />
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-1">
                <IconButton icon={RotateCcw} label="Rotate left" onClick={() => setOps({ rotate: { ...ops.rotate, angle: (((ops.rotate.angle + 270) % 360) as 0 | 90 | 180 | 270) } })} />
                <IconButton icon={RotateCw} label="Rotate right" onClick={() => setOps({ rotate: { ...ops.rotate, angle: (((ops.rotate.angle + 90) % 360) as 0 | 90 | 180 | 270) } })} />
                <IconButton icon={ArrowLeftRight} label="Flip horizontally" active={ops.rotate.flipH} onClick={() => setOps({ rotate: { ...ops.rotate, flipH: !ops.rotate.flipH } })} />
                <IconButton icon={ArrowUpDown} label="Flip vertically" active={ops.rotate.flipV} onClick={() => setOps({ rotate: { ...ops.rotate, flipV: !ops.rotate.flipV } })} />
                <span className="ml-auto text-xs text-subtle tabular">{ops.rotate.angle}°</span>
              </div>
              <Divider />
              <Field label="Crop aspect ratio">
                <Select
                  value={s.ratio}
                  onChange={(ratio) => {
                    s.set({ ratio })
                    const r = RATIOS.find((x) => x.value === ratio)?.ratio ?? null
                    setOps({ crop: centeredCrop(r, aspect) })
                    s.set({ view: 'crop', ratio })
                  }}
                  options={RATIOS.map((r) => ({ value: r.value, label: r.label }))}
                  ariaLabel="Crop aspect ratio"
                />
              </Field>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  icon={Crop}
                  onClick={() => {
                    if (!ops.crop) setOps({ crop: centeredCrop(ratioValue, aspect) })
                    s.set({ view: 'crop' })
                  }}
                >
                  {ops.crop ? 'Edit crop' : 'Crop'}
                </Button>
                {ops.crop && (
                  <Button size="sm" variant="ghost" onClick={() => { setOps({ crop: null }); s.set({ view: 'compare' }) }}>
                    Remove crop
                  </Button>
                )}
              </div>
              {ops.crop && <p className="text-xs text-subtle">The crop is relative, so it applies proportionally to every image in the batch.</p>}
            </div>
          </Card>

          <Card>
            <div className="flex flex-col gap-4">
              <Field label="File name suffix" hint={`photo.jpg → photo${s.suffix}.${format === 'jpeg' ? 'jpg' : format === 'tiff' ? 'tiff' : format}`}>
                <TextInput value={s.suffix} onChange={(e) => s.set({ suffix: e.target.value.replace(/[<>:"/\\|?*]/g, '') })} />
              </Field>
              <OutputFolderField value={outputDir} onChange={setOutputDir} />
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => s.set({ ops: null, ratio: 'free', view: 'compare' })}>
                  Reset
                </Button>
                <Button variant="primary" size="lg" className="flex-1" disabled={running} onClick={() => void run()}>
                  Save {s.files.length} edited image{s.files.length === 1 ? '' : 's'}
                </Button>
              </div>
              {summary && <p className="-mt-2 text-center text-[11px] text-subtle">{summary}</p>}
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}

function AddMore({ onFiles }: { onFiles: (files: FileEntry[]) => void }) {
  return (
    <button
      type="button"
      aria-label="Add images"
      onClick={async () => {
        try {
          onFiles(await api.dialog.openFiles({ filter: 'images', multiple: true }))
        } catch (error) {
          toast.error('Could not add images', errorMessage(error))
        }
      }}
      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-dashed border-line-strong text-subtle hover:border-muted hover:text-fg"
    >
      <Plus size={18} />
    </button>
  )
}

function MetadataView({ meta }: { meta: ImageMetadata | null }) {
  if (!meta) {
    return (
      <div className="flex h-full items-center justify-center text-subtle">
        <LoaderCircle size={18} className="animate-spin" />
      </div>
    )
  }
  const rows: [string, string][] = [
    ['Format', meta.format.toUpperCase()],
    ['Dimensions', `${meta.width} × ${meta.height} px`],
    ['File size', formatBytes(meta.size)],
    ['Colour space', meta.space ?? '—'],
    ['Channels', `${meta.channels}${meta.hasAlpha ? ' (with transparency)' : ''}`],
    ['Bit depth', meta.depth ?? '—'],
    ['Resolution', meta.density ? `${meta.density} DPI` : '—'],
    ['Orientation', meta.orientation ? `EXIF ${meta.orientation}` : 'Normal'],
    ['ICC profile', meta.hasProfile ? 'Embedded' : 'None'],
    ['Progressive', meta.isProgressive ? 'Yes' : 'No'],
    ['Frames', String(meta.pages)]
  ]
  const exif = meta.exif ? Object.entries(meta.exif) : []
  return (
    <div className="grid h-full grid-cols-2 gap-6 overflow-y-auto">
      <div>
        <p className="mb-3 text-xs font-medium text-muted">Image</p>
        <KeyValue rows={rows} />
      </div>
      <div>
        <p className="mb-3 text-xs font-medium text-muted">EXIF metadata</p>
        {exif.length > 0 ? (
          <KeyValue rows={exif} />
        ) : (
          <EmptyState compact icon={Info} title={meta.exif === null ? 'No EXIF data' : 'No common EXIF fields'} description="Camera, date and location details appear here when present." />
        )}
      </div>
    </div>
  )
}

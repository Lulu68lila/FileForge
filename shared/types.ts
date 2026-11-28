/**
 * Domain and transport types shared by main, preload and renderer.
 * Request shapes are inferred from zod schemas in ./schemas.
 */
import type {
  FileFilterId,
  JobKind,
  JobRequest,
  OrganizerConfig,
  Settings,
  SettingsPatch,
  ImageOps
} from './schemas'

export type { JobKind, JobRequest, Settings, SettingsPatch, ImageOps, OrganizerConfig, FileFilterId }

/** A file or folder the user granted access to (via dialog or drag-and-drop). */
export interface FileEntry {
  path: string
  name: string
  /** Lower-case extension without dot, '' for none. */
  ext: string
  size: number
  modified: number
  created: number
  isDirectory: boolean
}

/* ------------------------------------------------------------------ */
/* Jobs                                                                */
/* ------------------------------------------------------------------ */

export type JobStatus = 'running' | 'success' | 'partial' | 'failed' | 'cancelled'
export type ItemStatus = 'success' | 'failed' | 'skipped'

export interface ItemResult {
  input: string
  output?: string
  status: ItemStatus
  error?: string
  inputSize?: number
  outputSize?: number
  note?: string
}

export interface JobUpdate {
  id: string
  kind: JobKind
  title: string
  status: JobStatus
  /** 0..1, or null when indeterminate. */
  progress: number | null
  message: string | null
  total: number
  completed: number
  startedAt: number
  finishedAt: number | null
  /** Results added since the previous update (delta). */
  newResults: ItemResult[]
  outputDir: string | null
  /** Kind-specific final payload, only on the final update. */
  data?: JobData
  error?: string
}

export type JobData =
  | { type: 'duplicates'; result: DuplicateScanResult }
  | { type: 'zip.create'; result: ZipCreateResult }
  | { type: 'zip.extract'; result: ZipExtractResult }
  | { type: 'rename'; historyId: string | null; renamed: number }
  | { type: 'organize'; historyId: string | null; moved: number }
  | { type: 'trash'; trashed: string[] }

/* ------------------------------------------------------------------ */
/* Duplicate finder                                                    */
/* ------------------------------------------------------------------ */

export interface DuplicateFile {
  path: string
  modified: number
}

export interface DuplicateGroup {
  hash: string
  size: number
  files: DuplicateFile[]
}

export interface DuplicateScanResult {
  groups: DuplicateGroup[]
  filesScanned: number
  bytesScanned: number
  candidates: number
  wastedBytes: number
  unreadable: number
}

/* ------------------------------------------------------------------ */
/* Compression                                                         */
/* ------------------------------------------------------------------ */

export interface ZipCreateResult {
  archive: string
  files: number
  originalSize: number
  compressedSize: number
}

export interface ZipExtractResult {
  destination: string
  files: number
  bytes: number
  skipped: number
  renamed: number
}

export interface ZipEntryInfo {
  name: string
  isDirectory: boolean
  compressedSize: number
  uncompressedSize: number
  modified: number
  encrypted: boolean
}

export interface ZipInspection {
  path: string
  archiveSize: number
  entryCount: number
  files: number
  directories: number
  totalUncompressed: number
  totalCompressed: number
  encryptedEntries: number
  entries: ZipEntryInfo[]
  truncated: boolean
}

/* ------------------------------------------------------------------ */
/* PDF / image                                                         */
/* ------------------------------------------------------------------ */

export interface PdfPageInfo {
  width: number
  height: number
  rotation: number
}

export interface PdfInfo {
  path: string
  size: number
  pageCount: number
  encrypted: boolean
  title: string | null
  author: string | null
  subject: string | null
  creator: string | null
  producer: string | null
  created: number | null
  modified: number | null
  version: string | null
  pages: PdfPageInfo[]
}

export interface ImageMetadata {
  path: string
  size: number
  format: string
  width: number
  height: number
  /** Display dimensions after EXIF orientation. */
  orientedWidth: number
  orientedHeight: number
  channels: number
  space: string | null
  depth: string | null
  density: number | null
  hasAlpha: boolean
  hasProfile: boolean
  isProgressive: boolean
  orientation: number | null
  pages: number
  exif: Record<string, string> | null
}

export interface ImagePreview {
  path: string
  size: number
  width: number
  height: number
  format: string
}

/* ------------------------------------------------------------------ */
/* Organizer                                                           */
/* ------------------------------------------------------------------ */

export interface OrganizeMove {
  from: string
  name: string
  size: number
  targetFolder: string
  finalName: string
}

export interface OrganizePlan {
  folder: string
  moves: OrganizeMove[]
  untouched: number
  folders: { name: string; count: number; size: number }[]
}

/* ------------------------------------------------------------------ */
/* History                                                             */
/* ------------------------------------------------------------------ */

export interface UndoInfo {
  type: 'rename' | 'organize'
  pairs: { from: string; to: string }[]
  undone: boolean
}

export interface HistoryEntry {
  id: string
  kind: JobKind
  title: string
  status: JobStatus
  startedAt: number
  durationMs: number
  inputs: string[]
  outputs: string[]
  outputDir: string | null
  summary: {
    total: number
    succeeded: number
    failed: number
    skipped: number
    bytesIn: number
    bytesOut: number
  }
  errors: string[]
  undo?: UndoInfo
}

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */

export interface AppInfo {
  name: string
  version: string
  electron: string
  chrome: string
  node: string
  platform: string
  osRelease: string
  arch: string
  supportsMica: boolean
  isPackaged: boolean
  userDataPath: string
}

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'installing' | 'error' | 'unsupported'
  currentVersion: string
  version?: string
  notes?: string | null
  progress?: number
  error?: string
  checkedAt?: number
}

export interface StorageInfo {
  label: string
  path: string
  total: number
  free: number
}

export interface RenameDirListing {
  dir: string
  names: string[]
}

/** Error envelope returned by every IPC call. */
export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: { code: string; message: string } }

/** Shape of the API exposed on window.fileforge by the preload script. */
export interface FileForgeApi {
  app: {
    info(): Promise<AppInfo>
    /** The interface has rendered: the main window can replace the startup screen. */
    ready(): Promise<void>
    openExternal(url: 'github' | 'license' | 'issues'): Promise<void>
  }
  window: {
    setTitleBarTheme(theme: 'dark' | 'light'): Promise<void>
  }
  dialog: {
    openFiles(options: { filter: FileFilterId; multiple: boolean; title?: string }): Promise<FileEntry[]>
    openFolder(options: { title?: string; purpose: 'input' | 'output' }): Promise<FileEntry | null>
  }
  files: {
    fromDrop(files: File[]): Promise<FileEntry[]>
    expand(paths: string[], options: { extensions: string[]; recursive: boolean }): Promise<FileEntry[]>
    listNames(dirs: string[]): Promise<RenameDirListing[]>
    mediaUrl(path: string, thumbnailWidth?: number): string
  }
  jobs: {
    start(request: JobRequest): Promise<{ id: string }>
    cancel(id: string): Promise<void>
    onUpdate(listener: (update: JobUpdate) => void): () => void
  }
  pdf: { info(path: string): Promise<PdfInfo> }
  image: {
    metadata(path: string): Promise<ImageMetadata>
    preview(path: string, ops: ImageOps): Promise<ImagePreview>
  }
  zip: { inspect(path: string): Promise<ZipInspection> }
  organizer: { analyze(folder: string, config: OrganizerConfig): Promise<OrganizePlan> }
  storage: { info(): Promise<StorageInfo[]> }
  settings: {
    get(): Promise<Settings>
    update(patch: SettingsPatch): Promise<Settings>
    reset(): Promise<Settings>
    onChange(listener: (settings: Settings) => void): () => void
  }
  history: {
    list(): Promise<HistoryEntry[]>
    remove(id: string): Promise<void>
    clear(): Promise<void>
    openOutput(id: string): Promise<void>
    onChange(listener: () => void): () => void
  }
  shell: {
    reveal(path: string): Promise<void>
    openFolder(path: string): Promise<void>
  }
  updates: {
    status(): Promise<UpdateStatus>
    check(): Promise<UpdateStatus>
    install(): Promise<void>
    onChange(listener: (status: UpdateStatus) => void): () => void
  }
}

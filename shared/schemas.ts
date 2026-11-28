/**
 * Single source of truth for every structure that crosses the IPC boundary.
 *
 * The main process validates every incoming request against these schemas;
 * the renderer only imports the inferred types. Keep schemas strict: unknown
 * keys are rejected so a compromised renderer cannot smuggle extra options.
 */
import { z } from 'zod'
import { DATA_TARGETS, DOCUMENT_TARGETS, MEDIA_TARGETS } from './conversions'

/* ------------------------------------------------------------------ */
/* Primitives                                                          */
/* ------------------------------------------------------------------ */

/** A raw path string. Semantic checks (absolute, traversal, access) live in pathGuard. */
export const pathString = z.string().min(1).max(32_000)
export const pathList = z.array(pathString).min(1).max(20_000)
/** Bulk operations on scan results can legitimately involve very many files. */
export const largePathList = z.array(pathString).min(1).max(500_000)

export const imageFormats = ['png', 'jpeg', 'webp', 'avif', 'tiff', 'gif'] as const
export const imageFormatSchema = z.enum(imageFormats)
export type ImageFormat = z.infer<typeof imageFormatSchema>

export const conflictPolicySchema = z.enum(['rename', 'skip'])
export type ConflictPolicy = z.infer<typeof conflictPolicySchema>

export const toolIds = [
  'converter',
  'pdf',
  'images',
  'compression',
  'renamer',
  'duplicates',
  'organizer'
] as const
export const toolIdSchema = z.enum(toolIds)
export type ToolId = z.infer<typeof toolIdSchema>

/* ------------------------------------------------------------------ */
/* Image operations                                                    */
/* ------------------------------------------------------------------ */

/** Crop rectangle expressed as fractions (0..1) of the auto-oriented image, so it applies to batches. */
export const normalizedCropSchema = z
  .object({
    left: z.number().min(0).max(1),
    top: z.number().min(0).max(1),
    width: z.number().gt(0).max(1),
    height: z.number().gt(0).max(1)
  })
  .strict()
  .refine((c) => c.left + c.width <= 1.000001 && c.top + c.height <= 1.000001, {
    message: 'Crop rectangle must lie inside the image'
  })
export type NormalizedCrop = z.infer<typeof normalizedCropSchema>

export const resizeSchema = z
  .object({
    mode: z.enum(['none', 'percent', 'fit', 'cover']),
    percent: z.number().min(1).max(1000),
    width: z.number().int().min(1).max(65_535).nullable(),
    height: z.number().int().min(1).max(65_535).nullable(),
    withoutEnlargement: z.boolean()
  })
  .strict()

export const imageOpsSchema = z
  .object({
    format: z.union([z.literal('original'), imageFormatSchema]),
    quality: z.number().int().min(1).max(100),
    lossless: z.boolean(),
    pngPalette: z.boolean(),
    resize: resizeSchema,
    rotate: z
      .object({
        angle: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
        flipH: z.boolean(),
        flipV: z.boolean()
      })
      .strict(),
    crop: normalizedCropSchema.nullable(),
    keepMetadata: z.boolean(),
    autoOrient: z.boolean()
  })
  .strict()
export type ImageOps = z.infer<typeof imageOpsSchema>

export const defaultImageOps: ImageOps = {
  format: 'original',
  quality: 82,
  lossless: false,
  pngPalette: false,
  resize: { mode: 'none', percent: 100, width: null, height: null, withoutEnlargement: true },
  rotate: { angle: 0, flipH: false, flipV: false },
  crop: null,
  keepMetadata: false,
  autoOrient: true
}

/* ------------------------------------------------------------------ */
/* Rename rules                                                        */
/* ------------------------------------------------------------------ */

const ruleBase = { id: z.string().min(1).max(64), enabled: z.boolean() }
const shortText = z.string().max(255)

export const renameRuleSchema = z.discriminatedUnion('type', [
  z.object({ ...ruleBase, type: z.literal('prefix'), text: shortText }).strict(),
  z.object({ ...ruleBase, type: z.literal('suffix'), text: shortText }).strict(),
  z
    .object({
      ...ruleBase,
      type: z.literal('replace'),
      find: shortText,
      replace: shortText,
      matchCase: z.boolean(),
      useRegex: z.boolean()
    })
    .strict(),
  z
    .object({
      ...ruleBase,
      type: z.literal('remove'),
      mode: z.enum(['text', 'first', 'last', 'range', 'digits', 'symbols', 'spaces']),
      text: shortText,
      count: z.number().int().min(0).max(255),
      from: z.number().int().min(1).max(255),
      to: z.number().int().min(1).max(255)
    })
    .strict(),
  z
    .object({
      ...ruleBase,
      type: z.literal('numbering'),
      start: z.number().int().min(0).max(1_000_000_000),
      step: z.number().int().min(1).max(1_000_000),
      padding: z.number().int().min(0).max(12),
      position: z.enum(['prefix', 'suffix']),
      separator: z.string().max(10)
    })
    .strict(),
  z
    .object({
      ...ruleBase,
      type: z.literal('date'),
      source: z.enum(['modified', 'created', 'today']),
      format: z.enum(['YYYY-MM-DD', 'YYYYMMDD', 'YYYY-MM-DD_HH-mm-ss', 'DD-MM-YYYY', 'YYYY-MM']),
      position: z.enum(['prefix', 'suffix']),
      separator: z.string().max(10)
    })
    .strict(),
  z
    .object({
      ...ruleBase,
      type: z.literal('case'),
      mode: z.enum(['lower', 'upper', 'title', 'sentence', 'kebab', 'snake'])
    })
    .strict(),
  z.object({ ...ruleBase, type: z.literal('pattern'), pattern: shortText.min(1) }).strict(),
  z
    .object({
      ...ruleBase,
      type: z.literal('extension'),
      mode: z.enum(['lower', 'upper', 'set']),
      value: z.string().max(32)
    })
    .strict()
])
export type RenameRule = z.infer<typeof renameRuleSchema>
export type RenameRuleType = RenameRule['type']

/* ------------------------------------------------------------------ */
/* Organizer                                                           */
/* ------------------------------------------------------------------ */

export const organizerCustomRuleSchema = z
  .object({
    id: z.string().min(1).max(64),
    enabled: z.boolean(),
    match: z.enum(['extension', 'nameContains', 'nameStartsWith']),
    value: z.string().min(1).max(255),
    folder: z.string().min(1).max(200)
  })
  .strict()
export type OrganizerCustomRule = z.infer<typeof organizerCustomRuleSchema>

export const organizerConfigSchema = z
  .object({
    mode: z.enum(['category', 'extension', 'modified', 'created']),
    dateFormat: z.enum(['YYYY', 'YYYY-MM', 'YYYY/MM']),
    customRules: z.array(organizerCustomRuleSchema).max(100),
    unmatched: z.enum(['leave', 'other']),
    includeHidden: z.boolean()
  })
  .strict()
export type OrganizerConfig = z.infer<typeof organizerConfigSchema>

/* ------------------------------------------------------------------ */
/* Jobs                                                                */
/* ------------------------------------------------------------------ */

const outputDir = pathString.nullable() // null => next to each source file
const outputName = z.string().min(1).max(200)

export const jobRequestSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('convert.images'),
      files: pathList,
      format: imageFormatSchema,
      quality: z.number().int().min(1).max(100),
      lossless: z.boolean(),
      keepMetadata: z.boolean(),
      outputDir
    })
    .strict(),
  z
    .object({
      kind: z.literal('convert.imagesToPdf'),
      files: pathList,
      pageSize: z.enum(['image', 'a4', 'letter']),
      margin: z.number().min(0).max(144),
      outputDir,
      outputName
    })
    .strict(),
  z
    .object({
      kind: z.literal('convert.documents'),
      files: pathList,
      target: z.enum(DOCUMENT_TARGETS),
      /** Rendering scale for PDF pages to images: 1 = 72 dpi. */
      scale: z.number().min(0.5).max(6),
      outputDir
    })
    .strict(),
  z.object({ kind: z.literal('convert.data'), files: pathList, target: z.enum(DATA_TARGETS), outputDir }).strict(),
  z
    .object({
      kind: z.literal('convert.media'),
      files: pathList,
      target: z.enum(MEDIA_TARGETS),
      quality: z.enum(['high', 'balanced', 'small']),
      outputDir
    })
    .strict(),
  z
    .object({
      kind: z.literal('image.process'),
      files: pathList,
      ops: imageOpsSchema,
      suffix: z.string().max(64),
      outputDir
    })
    .strict(),
  z.object({ kind: z.literal('pdf.merge'), files: pathList, outputDir, outputName }).strict(),
  z
    .object({
      kind: z.literal('pdf.split'),
      file: pathString,
      mode: z.enum(['each', 'every', 'ranges']),
      everyN: z.number().int().min(1).max(100_000),
      ranges: z.string().max(4000),
      outputDir
    })
    .strict(),
  z
    .object({
      kind: z.literal('pdf.build'),
      file: pathString,
      pages: z
        .array(
          z
            .object({
              index: z.number().int().min(0).max(1_000_000),
              rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])
            })
            .strict()
        )
        .min(1)
        .max(100_000),
      outputDir,
      outputName,
      label: z.enum(['edit', 'extract'])
    })
    .strict(),
  z.object({ kind: z.literal('pdf.compress'), files: pathList, outputDir }).strict(),
  z
    .object({
      kind: z.literal('zip.create'),
      sources: pathList,
      compressionLevel: z.number().int().min(0).max(9),
      outputDir: pathString,
      outputName
    })
    .strict(),
  z
    .object({
      kind: z.literal('zip.extract'),
      archive: pathString,
      outputDir,
      createSubfolder: z.boolean()
    })
    .strict(),
  z
    .object({
      kind: z.literal('rename.apply'),
      items: z
        .array(z.object({ path: pathString, newName: z.string().min(1).max(255) }).strict())
        .min(1)
        .max(20_000)
    })
    .strict(),
  z
    .object({
      kind: z.literal('duplicates.scan'),
      folders: pathList,
      minSize: z.number().int().min(0),
      includeHidden: z.boolean(),
      extensions: z.array(z.string().max(32)).max(200)
    })
    .strict(),
  z
    .object({
      kind: z.literal('duplicates.trash'),
      paths: largePathList,
      confirmed: z.literal(true)
    })
    .strict(),
  z
    .object({
      kind: z.literal('organize.apply'),
      folder: pathString,
      config: organizerConfigSchema,
      exclude: z.array(pathString).max(100_000),
      confirmed: z.literal(true)
    })
    .strict(),
  z.object({ kind: z.literal('history.undo'), historyId: z.string().min(1).max(64) }).strict()
])
export type JobRequest = z.infer<typeof jobRequestSchema>
export type JobKind = JobRequest['kind']

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export const settingsSchema = z
  .object({
    version: z.literal(1),
    theme: z.enum(['dark', 'light', 'system']),
    windowMaterial: z.enum(['mica', 'solid']),
    reduceMotion: z.boolean(),
    language: z.enum(['en']),
    defaultOutputDir: pathString.nullable(),
    rememberLastFolders: z.boolean(),
    lastFolders: z.record(z.string().max(64), pathString),
    notifications: z
      .object({
        inApp: z.boolean(),
        system: z.boolean()
      })
      .strict(),
    processing: z
      .object({
        concurrency: z.number().int().min(1).max(8),
        conflictPolicy: conflictPolicySchema,
        defaultQuality: z.number().int().min(1).max(100),
        keepMetadata: z.boolean(),
        openOutputWhenDone: z.boolean()
      })
      .strict(),
    history: z
      .object({
        enabled: z.boolean(),
        maxEntries: z.number().int().min(10).max(5000)
      })
      .strict(),
    favorites: z.array(toolIdSchema).max(toolIds.length),
    onboardingCompleted: z.boolean(),
    updates: z.object({ checkOnStartup: z.boolean() }).strict()
  })
  .strict()
export type Settings = z.infer<typeof settingsSchema>

/** Patch accepted by settings:update — any subset of top-level keys; nested objects are merged. */
export const settingsPatchSchema = z
  .object({
    theme: settingsSchema.shape.theme,
    windowMaterial: settingsSchema.shape.windowMaterial,
    reduceMotion: z.boolean(),
    language: settingsSchema.shape.language,
    defaultOutputDir: settingsSchema.shape.defaultOutputDir,
    rememberLastFolders: z.boolean(),
    lastFolders: settingsSchema.shape.lastFolders,
    notifications: settingsSchema.shape.notifications.partial(),
    processing: settingsSchema.shape.processing.partial(),
    history: settingsSchema.shape.history.partial(),
    favorites: settingsSchema.shape.favorites,
    onboardingCompleted: z.boolean(),
    updates: settingsSchema.shape.updates.partial()
  })
  .partial()
  .strict()
export type SettingsPatch = z.infer<typeof settingsPatchSchema>

/* ------------------------------------------------------------------ */
/* Misc request schemas                                                */
/* ------------------------------------------------------------------ */

export const fileFilterIds = ['images', 'pdf', 'zip', 'documents', 'data', 'media', 'any'] as const
export const fileFilterSchema = z.enum(fileFilterIds)
export type FileFilterId = z.infer<typeof fileFilterSchema>

export const openFilesOptionsSchema = z
  .object({
    filter: fileFilterSchema,
    multiple: z.boolean(),
    title: z.string().max(120).optional()
  })
  .strict()

export const openFolderOptionsSchema = z
  .object({
    title: z.string().max(120).optional(),
    purpose: z.enum(['input', 'output'])
  })
  .strict()

export const expandOptionsSchema = z
  .object({
    extensions: z.array(z.string().max(32)).max(100),
    recursive: z.boolean()
  })
  .strict()

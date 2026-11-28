import { randomUUID } from 'node:crypto'
import { readdir, stat, statfs, unlink } from 'node:fs/promises'
import { homedir, release } from 'node:os'
import { basename, dirname, join, parse as parsePath } from 'node:path'
import { app, dialog, shell, type BrowserWindow } from 'electron'
import { z } from 'zod'
import {
  expandOptionsSchema,
  imageOpsSchema,
  jobRequestSchema,
  openFilesOptionsSchema,
  openFolderOptionsSchema,
  organizerConfigSchema,
  pathString,
  settingsPatchSchema
} from '@shared/schemas'
import { IPC } from '@shared/ipc'
import { FILE_FILTERS, extensionOf } from '@shared/fileTypes'
import type { AppInfo, FileEntry, StorageInfo } from '@shared/types'
import { readImageMetadata, renderPreview } from '@services/imageService'
import { inspectZip } from '@services/zipService'
import { analyzeFolder } from '@services/organizerService'
import { listNames } from '@services/renameService'
import { walkFiles } from '@services/fsUtils'
import { handle, UserFacingError } from './handle'
import type { AccessRegistry } from '../security/accessRegistry'
import { hasShellNamespaceSegment, isDriveRoot, normalizeUserPath } from '../security/pathGuard'
import type { SettingsStore } from '../stores/settingsStore'
import type { HistoryStore } from '../stores/historyStore'
import type { JobManager } from '../jobs/jobManager'
import { prepareJob, type RunnerDeps } from '../jobs/runners'
import { runPdfTask } from '../workers/pdfClient'
import type { UpdateService } from '../updater'

export interface IpcContext {
  registry: AccessRegistry
  settings: SettingsStore
  history: HistoryStore
  jobs: JobManager
  runnerDeps: RunnerDeps
  previewDir: string
  getWindow: () => BrowserWindow | null
  applyTitleBarTheme: (theme: 'dark' | 'light') => void
  /** Called once the renderer has drawn its first screen. */
  onRendererReady: () => void
  updates: UpdateService
}

const EXTERNAL_LINKS = {
  github: 'https://github.com/Lulu68lila/FileForge',
  license: 'https://opensource.org/license/mit',
  issues: 'https://github.com/Lulu68lila/FileForge/issues'
} as const

const MAX_EXPANDED = 20_000

export async function toFileEntry(path: string): Promise<FileEntry> {
  const info = await stat(path)
  return {
    path,
    name: basename(path) || path,
    ext: info.isDirectory() ? '' : extensionOf(basename(path)),
    size: info.isDirectory() ? 0 : info.size,
    modified: info.mtimeMs,
    created: info.birthtimeMs || info.ctimeMs,
    isDirectory: info.isDirectory()
  }
}

async function rememberFolder(ctx: IpcContext, key: string, folder: string): Promise<void> {
  const settings = ctx.settings.get()
  if (!settings.rememberLastFolders) return
  await ctx.settings.update({ lastFolders: { ...settings.lastFolders, [key]: folder } })
}

async function prunePreviews(dir: string, keep: number): Promise<void> {
  try {
    const names = await readdir(dir)
    if (names.length <= keep) return
    const stats = await Promise.all(names.map(async (n) => ({ n, t: (await stat(join(dir, n))).mtimeMs })))
    stats.sort((a, b) => a.t - b.t)
    for (const { n } of stats.slice(0, stats.length - keep)) await unlink(join(dir, n)).catch(() => undefined)
  } catch {
    /* preview dir missing */
  }
}

export function registerIpc(ctx: IpcContext): void {
  const { registry } = ctx

  /* ---------------------------- app / window ---------------------------- */

  handle(IPC.appInfo, z.tuple([]), (): AppInfo => {
    const build = Number(release().split('.')[2] ?? 0)
    return {
      name: app.getName(),
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      platform: process.platform,
      osRelease: release(),
      arch: process.arch,
      supportsMica: process.platform === 'win32' && build >= 22000,
      isPackaged: app.isPackaged,
      userDataPath: app.getPath('userData')
    }
  })

  handle(IPC.appReady, z.tuple([]), () => ctx.onRendererReady())

  handle(IPC.appOpenExternal, z.tuple([z.enum(['github', 'license', 'issues'])]), async ([key]) => {
    await shell.openExternal(EXTERNAL_LINKS[key])
  })

  handle(IPC.windowTitleBarTheme, z.tuple([z.enum(['dark', 'light'])]), ([theme]) => ctx.applyTitleBarTheme(theme))

  /* ------------------------------- dialogs ------------------------------- */

  handle(IPC.dialogOpenFiles, z.tuple([openFilesOptionsSchema]), async ([options]) => {
    const win = ctx.getWindow()
    const settings = ctx.settings.get()
    const lastKey = `files:${options.filter}`
    const dialogOptions: Electron.OpenDialogOptions = {
      title: options.title ?? 'Select files',
      defaultPath: settings.rememberLastFolders ? settings.lastFolders[lastKey] : undefined,
      filters: [...FILE_FILTERS[options.filter], ...(options.filter === 'any' ? [] : FILE_FILTERS.any)],
      properties: options.multiple ? ['openFile', 'multiSelections'] : ['openFile']
    }
    const result = win ? await dialog.showOpenDialog(win, dialogOptions) : await dialog.showOpenDialog(dialogOptions)
    if (result.canceled || result.filePaths.length === 0) return []
    const entries: FileEntry[] = []
    for (const p of result.filePaths) {
      const normalized = await registry.grantFile(p)
      entries.push(await toFileEntry(normalized))
    }
    await rememberFolder(ctx, lastKey, dirname(entries[0].path))
    return entries
  })

  handle(IPC.dialogOpenFolder, z.tuple([openFolderOptionsSchema]), async ([options]) => {
    const win = ctx.getWindow()
    const settings = ctx.settings.get()
    const lastKey = `folder:${options.purpose}`
    const dialogOptions: Electron.OpenDialogOptions = {
      title: options.title ?? (options.purpose === 'output' ? 'Choose output folder' : 'Select folder'),
      defaultPath: settings.rememberLastFolders ? settings.lastFolders[lastKey] : undefined,
      properties: ['openDirectory', 'createDirectory']
    }
    const result = win ? await dialog.showOpenDialog(win, dialogOptions) : await dialog.showOpenDialog(dialogOptions)
    if (result.canceled || result.filePaths.length === 0) return null
    const normalized = await registry.grantDir(result.filePaths[0])
    await rememberFolder(ctx, lastKey, normalized)
    return toFileEntry(normalized)
  })

  /* -------------------------------- files -------------------------------- */

  // Only reachable through the preload's fromDrop(), which derives these paths from
  // genuine dropped File objects via webUtils.getPathForFile.
  handle(IPC.filesRegisterDropped, z.tuple([z.array(pathString).max(10_000)]), async ([paths]) => {
    const entries: FileEntry[] = []
    for (const p of paths) {
      try {
        const normalized = normalizeUserPath(p)
        // A whole drive is never granted from a drop (pick it in the dialog if intended).
        if (isDriveRoot(normalized)) continue
        const info = await stat(normalized)
        if (info.isDirectory()) await registry.grantDir(normalized)
        else await registry.grantFile(normalized)
        entries.push(await toFileEntry(normalized))
      } catch {
        /* skip unreadable drops */
      }
    }
    return entries
  })

  handle(IPC.filesExpand, z.tuple([z.array(pathString).max(10_000), expandOptionsSchema]), async ([paths, options]) => {
    const extensions = new Set(options.extensions.map((e) => e.toLowerCase().replace(/^\./, '')))
    const accept = (name: string) => extensions.size === 0 || extensions.has(extensionOf(name))
    const out: FileEntry[] = []
    for (const p of paths) {
      const path = await registry.assertReadable(p)
      const info = await stat(path)
      if (info.isFile()) {
        if (accept(basename(path))) out.push(await toFileEntry(path))
        continue
      }
      for await (const entry of walkFiles(path, { recursive: options.recursive, includeHidden: false })) {
        if (!accept(entry.name)) continue
        try {
          out.push(await toFileEntry(entry.path))
        } catch {
          /* vanished */
        }
        if (out.length >= MAX_EXPANDED) return out
      }
    }
    return out
  })

  // Names only (no contents), for collision checks next to files the user picked.
  handle(IPC.filesListNames, z.tuple([z.array(pathString).max(1000)]), async ([dirs]) => {
    const out = []
    for (const d of dirs) {
      const dir = await registry.assertWritableDir(d)
      out.push({ dir: d, names: await listNames(dir) })
    }
    return out
  })

  /* --------------------------------- jobs -------------------------------- */

  handle(IPC.jobsStart, z.tuple([jobRequestSchema]), async ([request]) => {
    const prepared = await prepareJob(request, ctx.runnerDeps)
    const id = ctx.jobs.start(prepared.kind, prepared.title, prepared.total, prepared.runner)
    return { id }
  })

  handle(IPC.jobsCancel, z.tuple([z.string().uuid()]), ([id]) => {
    ctx.jobs.cancel(id)
  })

  /* ---------------------------- inspection ------------------------------ */

  handle(IPC.pdfInfo, z.tuple([pathString]), async ([p]) => {
    const path = await registry.assertReadable(p)
    return runPdfTask({ op: 'info', path })
  })

  handle(IPC.imageMetadata, z.tuple([pathString]), async ([p]) => {
    const path = await registry.assertReadable(p)
    return readImageMetadata(path)
  })

  handle(IPC.imagePreview, z.tuple([pathString, imageOpsSchema]), async ([p, ops]) => {
    const path = await registry.assertReadable(p)
    const { mkdir } = await import('node:fs/promises')
    await mkdir(ctx.previewDir, { recursive: true })
    await prunePreviews(ctx.previewDir, 24)
    const preview = await renderPreview(path, ops, ctx.previewDir, randomUUID())
    await registry.grantFile(preview.path)
    return preview
  })

  handle(IPC.zipInspect, z.tuple([pathString]), async ([p]) => {
    const path = await registry.assertReadable(p)
    return inspectZip(path)
  })

  handle(IPC.organizerAnalyze, z.tuple([pathString, organizerConfigSchema]), async ([p, config]) => {
    const folder = await registry.assertModifiable(p)
    const info = await stat(folder)
    if (!info.isDirectory()) throw new UserFacingError('Select a folder to organize')
    return analyzeFolder(folder, config)
  })

  handle(IPC.storageInfo, z.tuple([]), async (): Promise<StorageInfo[]> => {
    const roots = new Set<string>([parsePath(homedir()).root])
    const settings = ctx.settings.get()
    if (settings.defaultOutputDir) roots.add(parsePath(settings.defaultOutputDir).root)
    const out: StorageInfo[] = []
    for (const root of roots) {
      try {
        const fs = await statfs(root)
        const total = Number(fs.blocks) * Number(fs.bsize)
        const free = Number(fs.bavail) * Number(fs.bsize)
        out.push({ label: `Local Disk (${root.replace(/\\$/, '')})`, path: root, total, free })
      } catch {
        /* not supported for this volume */
      }
    }
    return out
  })

  /* ------------------------------- settings ------------------------------ */

  handle(IPC.settingsGet, z.tuple([]), () => ctx.settings.get())

  handle(IPC.settingsUpdate, z.tuple([settingsPatchSchema]), async ([patch]) => {
    // lastFolders is maintained by the main process from dialog results only.
    const { lastFolders: _ignored, ...safePatch } = patch
    void _ignored
    if (safePatch.defaultOutputDir) {
      // Persisted and re-granted at every start, so it must be a folder the user picked.
      const dir = normalizeUserPath(safePatch.defaultOutputDir)
      if (!registry.isGrantedDirectory(dir)) throw new UserFacingError('Choose the default output folder with the folder picker', 'ACCESS_DENIED')
      safePatch.defaultOutputDir = dir
    }
    if (safePatch.rememberLastFolders === false) Object.assign(safePatch, { lastFolders: {} })
    const updated = await ctx.settings.update(safePatch)
    if (patch.history?.maxEntries) await ctx.history.setMaxEntries(updated.history.maxEntries)
    return updated
  })

  handle(IPC.settingsReset, z.tuple([]), () => ctx.settings.reset())

  /* ------------------------------- history ------------------------------- */

  handle(IPC.historyList, z.tuple([]), () => ctx.history.list())
  handle(IPC.historyRemove, z.tuple([z.string().max(64)]), ([id]) => ctx.history.remove(id))
  handle(IPC.historyClear, z.tuple([]), () => ctx.history.clear())

  handle(IPC.historyOpenOutput, z.tuple([z.string().max(64)]), async ([id]) => {
    const entry = ctx.history.get(id)
    if (!entry) throw new UserFacingError('History entry not found')
    // Paths come from FileForge's own history file, not from the renderer.
    for (const output of entry.outputs) {
      try {
        await stat(output)
        shell.showItemInFolder(output)
        return
      } catch {
        /* try next */
      }
    }
    if (entry.outputDir && !hasShellNamespaceSegment(entry.outputDir)) {
      try {
        if ((await stat(entry.outputDir)).isDirectory()) {
          await shell.openPath(entry.outputDir)
          return
        }
      } catch {
        /* missing */
      }
    }
    throw new UserFacingError('The output files no longer exist')
  })

  /* ------------------------------- updates ------------------------------- */

  handle(IPC.updatesStatus, z.tuple([]), () => ctx.updates.get())
  handle(IPC.updatesCheck, z.tuple([]), () => ctx.updates.check())
  // Only ever triggered by a click in the UI; downloads, then opens the visible installer.
  handle(IPC.updatesInstall, z.tuple([]), () => ctx.updates.install())

  /* -------------------------------- shell -------------------------------- */

  handle(IPC.shellReveal, z.tuple([pathString]), async ([p]) => {
    const path = normalizeUserPath(p)
    if (!registry.isReadable(path)) throw new UserFacingError('This location is not accessible', 'ACCESS_DENIED')
    shell.showItemInFolder(path)
  })

  handle(IPC.shellOpenFolder, z.tuple([pathString]), async ([p]) => {
    const dir = await registry.assertWritableDir(p)
    // Never shell-open a file: that would launch it with its default program.
    const info = await stat(dir)
    if (!info.isDirectory() || hasShellNamespaceSegment(dir)) throw new UserFacingError('Not a plain folder')
    const error = await shell.openPath(dir)
    if (error) throw new UserFacingError(error)
  })
}

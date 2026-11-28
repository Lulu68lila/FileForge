/**
 * FileForge main process: application lifecycle, window, security policy, wiring of
 * stores, jobs and IPC. Processing logic lives in electron/services.
 */
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  BrowserWindow,
  Menu,
  Notification,
  app,
  nativeTheme,
  session,
  shell,
  type IpcMainInvokeEvent
} from 'electron'
import { APP_HOST, APP_SCHEME, IPC_EVENTS } from '@shared/ipc'
import type { JobUpdate, Settings } from '@shared/types'
import { safeRemoveDir } from '@services/fsUtils'
import { AccessRegistry } from './security/accessRegistry'
import { hasShellNamespaceSegment } from './security/pathGuard'
import { SettingsStore } from './stores/settingsStore'
import { HistoryStore } from './stores/historyStore'
import { JobManager, type FinishedJob } from './jobs/jobManager'
import { registerIpc } from './ipc/registerIpc'
import { setSenderValidator } from './ipc/handle'
import { registerAppProtocol, registerMediaProtocol, registerSchemesAsPrivileged } from './protocols'
import { runPdfTask } from './workers/pdfClient'
import { toHistoryEntry } from './historyRecorder'
import { UPDATE_HOSTS, UpdateService, canSelfUpdate, createSplash, type Splash } from './updater'
import { printHtmlFile, printHtmlString } from './documents/printToPdf'

/** The bundled FFmpeg executable (unpacked from the asar archive in packaged builds). */
function ffmpegPath(): string {
  if (app.isPackaged) return join(process.resourcesPath, 'ffmpeg', 'ffmpeg.exe')
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('ffmpeg-static') as string
}
import type { RunnerDeps } from './jobs/runners'

const isDev = !app.isPackaged && Boolean(process.env.ELECTRON_RENDERER_URL)
const PROD_ORIGIN = `${APP_SCHEME}://${APP_HOST}`
const TITLE_BAR_HEIGHT = 44

// Allow automated tests to run against an isolated profile.
if (process.env.FILEFORGE_USER_DATA) app.setPath('userData', process.env.FILEFORGE_USER_DATA)

// Development and test runs use the stock electron.exe; giving them their own ID keeps
// Windows from caching Electron's icon for the installed app's taskbar entry.
app.setAppUserModelId(app.isPackaged ? 'com.fileforge.desktop' : 'com.fileforge.desktop.dev')
// FileForge never needs the network. Make DNS resolution fail for everything except the
// local dev server, so no request type (including ones webRequest cannot see, such as
// WebRTC/STUN or DNS prefetch) can reach the outside world.
app.commandLine.appendSwitch(
  'host-resolver-rules',
  ['MAP * ~NOTFOUND', 'EXCLUDE localhost', 'EXCLUDE 127.0.0.1', ...UPDATE_HOSTS.map((h) => `EXCLUDE ${h}`)].join(', ')
)
registerSchemesAsPrivileged()

const hasInstanceLock = app.requestSingleInstanceLock()
if (!hasInstanceLock) app.quit()

let mainWindow: BrowserWindow | null = null
let startupSplash: Splash | null = null
let revealTimer: NodeJS.Timeout | null = null
const REVEAL_FALLBACK_MS = 8000

function revealMainWindow(): void {
  if (revealTimer) clearTimeout(revealTimer)
  revealTimer = null
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isVisible()) return
  mainWindow.show()
  startupSplash?.close()
  startupSplash = null
}
const registry = new AccessRegistry()
const settingsStore = new SettingsStore(app.getPath('userData'))
const historyStore = new HistoryStore(app.getPath('userData'))
const previewDir = join(tmpdir(), `fileforge-previews-${process.pid}`)
const sessionUndo: RunnerDeps['sessionUndo'] = new Map()
let updates: UpdateService

/**
 * scheme://host of a URL. URL.origin is "null" for custom schemes such as app://,
 * so origins are compared on protocol + host instead.
 */
function originOf(url: string): string | null {
  try {
    const parsed = new URL(url)
    return `${parsed.protocol}//${parsed.host}`
  } catch {
    return null
  }
}

function rendererOrigin(): string {
  return isDev ? (originOf(process.env.ELECTRON_RENDERER_URL as string) as string) : PROD_ORIGIN
}

function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame
  if (!frame || !mainWindow || event.sender !== mainWindow.webContents) return false
  if (frame !== mainWindow.webContents.mainFrame) return false
  return originOf(frame.url) === rendererOrigin()
}

function sendToRenderer(channel: string, payload?: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload)
}

function resolvedTheme(settings: Settings): 'dark' | 'light' {
  if (settings.theme === 'system') return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
  return settings.theme
}

function useMica(settings: Settings): boolean {
  if (process.platform !== 'win32' || settings.windowMaterial !== 'mica') return false
  const build = Number(process.getSystemVersion().split('.')[2] ?? 0)
  return build >= 22000
}

function titleBarOverlay(theme: 'dark' | 'light', mica: boolean): Electron.TitleBarOverlayOptions {
  const solid = theme === 'dark' ? '#14161a' : '#f3f4f6'
  return {
    color: mica ? '#00000000' : solid,
    symbolColor: theme === 'dark' ? '#e6e8eb' : '#1f2328',
    height: TITLE_BAR_HEIGHT
  }
}

function applyAppearance(settings: Settings): void {
  nativeTheme.themeSource = settings.theme
  if (!mainWindow || mainWindow.isDestroyed()) return
  const theme = resolvedTheme(settings)
  const mica = useMica(settings)
  if (process.platform === 'win32') {
    mainWindow.setBackgroundMaterial(mica ? 'mica' : 'none')
    mainWindow.setTitleBarOverlay(titleBarOverlay(theme, mica))
  }
  mainWindow.setBackgroundColor(mica ? '#00000000' : theme === 'dark' ? '#101114' : '#f6f7f9')
}

async function createWindow(): Promise<void> {
  const settings = settingsStore.get()
  const theme = resolvedTheme(settings)
  const mica = useMica(settings)

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1040,
    minHeight: 680,
    show: false,
    title: 'FileForge',
    backgroundColor: mica ? '#00000000' : theme === 'dark' ? '#101114' : '#f6f7f9',
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBarOverlay(theme, mica),
    backgroundMaterial: mica ? 'mica' : undefined,
    icon: app.isPackaged ? join(process.resourcesPath, 'icon.ico') : join(__dirname, '../../build/icon.ico'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged
    }
  })

  // The startup screen stays until the interface has rendered (the renderer calls
  // app.ready), so people see one loading screen, not two. If that signal never comes,
  // the window is shown anyway so an error is never hidden behind the splash.
  mainWindow.once('ready-to-show', () => {
    revealTimer = setTimeout(revealMainWindow, REVEAL_FALLBACK_MS)
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  const contents = mainWindow.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  contents.on('will-navigate', (event, url) => {
    // The renderer is a single-page app: block every navigation (including dropped files).
    if (originOf(url) !== rendererOrigin()) event.preventDefault()
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())

  if (isDev) await mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL as string)
  else await mainWindow.loadURL(`${PROD_ORIGIN}/index.html`)
}

async function onJobFinished(job: FinishedJob): Promise<void> {
  const settings = settingsStore.get()
  if (job.undo) sessionUndo.set(job.id, { title: job.title, undo: job.undo })
  if (settings.history.enabled) await historyStore.add(toHistoryEntry(job))

  if (settings.notifications.system && Notification.isSupported() && mainWindow && !mainWindow.isFocused()) {
    const body =
      job.status === 'success'
        ? 'Completed successfully'
        : job.status === 'partial'
          ? 'Completed with some errors'
          : job.status === 'cancelled'
            ? 'Cancelled'
            : 'Failed'
    const note = new Notification({ title: job.title, body, silent: false })
    note.on('click', () => {
      mainWindow?.show()
      mainWindow?.focus()
    })
    note.show()
  }

  if (settings.processing.openOutputWhenDone && job.status === 'success' && job.outputDir && !hasShellNamespaceSegment(job.outputDir)) {
    try {
      if ((await stat(job.outputDir)).isDirectory()) await shell.openPath(job.outputDir)
    } catch {
      /* ignore */
    }
  }
}

function hardenSession(): void {
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
  // Belt and braces: no remote content is ever loaded.
  const devHost = isDev ? new URL(process.env.ELECTRON_RENDERER_URL as string).host : null
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => {
    let host = ''
    try {
      host = new URL(details.url).host
    } catch {
      /* malformed */
    }
    callback({ cancel: !(devHost && host === devHost) })
  })
}

app.on('second-instance', () => {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
})

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
})

app.whenReady().then(async () => {
  if (!hasInstanceLock) return
  Menu.setApplicationMenu(null)
  await safeRemoveDir(previewDir)

  const settings = await settingsStore.load()
  await historyStore.load(settings.history.maxEntries)
  if (settings.defaultOutputDir) {
    try {
      await registry.grantDir(settings.defaultOutputDir)
    } catch {
      /* folder from a previous session is no longer valid */
    }
  }

  updates = new UpdateService()
  hardenSession()
  if (!isDev) registerAppProtocol(join(__dirname, '../renderer'))
  registerMediaProtocol(registry, rendererOrigin, (path) => historyStore.hasOutput(path))
  setSenderValidator(isTrustedSender)

  const jobs = new JobManager(
    (update: JobUpdate) => sendToRenderer(IPC_EVENTS.jobUpdate, update),
    onJobFinished
  )

  registerIpc({
    registry,
    settings: settingsStore,
    history: historyStore,
    jobs,
    previewDir,
    getWindow: () => mainWindow,
    updates,
    onRendererReady: revealMainWindow,
    applyTitleBarTheme: (theme) => {
      if (mainWindow && process.platform === 'win32') {
        mainWindow.setTitleBarOverlay(titleBarOverlay(theme, useMica(settingsStore.get())))
      }
    },
    runnerDeps: {
      registry,
      settings: () => settingsStore.get(),
      history: historyStore,
      runPdf: runPdfTask,
      trash: (path) => shell.trashItem(path),
      duplicateCandidates: new Set(),
      sessionUndo,
      renderPdf: { file: printHtmlFile, html: printHtmlString },
      ffmpegPath
    }
  })

  settingsStore.onChange((s) => {
    applyAppearance(s)
    sendToRenderer(IPC_EVENTS.settingsChanged, s)
  })
  historyStore.onChange(() => sendToRenderer(IPC_EVENTS.historyChanged))
  updates.onChange((status) => sendToRenderer(IPC_EVENTS.updateStatus, status))
  nativeTheme.on('updated', () => applyAppearance(settingsStore.get()))

  app.on('before-quit', () => jobs.cancelAll())

  const startup = settingsStore.get()
  nativeTheme.themeSource = startup.theme
  startupSplash = createSplash(isDev ? `${rendererOrigin()}/splash.html` : `${PROD_ORIGIN}/splash.html`, resolvedTheme(startup) === 'dark', startup.reduceMotion)
  if (canSelfUpdate() && startup.updates.checkOnStartup) {
    // Check only. If a version is available the app offers it; nothing installs by itself.
    startupSplash.set('Checking for updates')
    await updates.check()
  }
  startupSplash.set('Starting FileForge')
  await createWindow()
  applyAppearance(settingsStore.get())
})

app.on('window-all-closed', () => {
  app.quit()
})

app.on('will-quit', () => {
  void safeRemoveDir(previewDir)
})

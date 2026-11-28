/**
 * Startup screen and updates.
 *
 * FileForge never installs anything on its own. At launch it only *checks* GitHub
 * Releases for a newer version. If one exists, the app shows it; the download and the
 * installer start only when the user clicks "Install", and the installer runs with its
 * normal, visible window. (A silent "download an exe and run it" chain is exactly what
 * antivirus behaviour monitors treat as malware, and it takes the decision away from
 * the user.) Settings and history live in %APPDATA%\FileForge and survive updates.
 *
 * Only the update requests use the network, from their own session; the app window
 * stays offline. Offline or failed checks never block startup.
 */
import { BrowserWindow, app } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateStatus } from '@shared/types'

/** Hosts the updater may resolve; everything else is blocked by host-resolver-rules. */
export const UPDATE_HOSTS = ['github.com', 'api.github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']

const CHECK_TIMEOUT_MS = 10_000

export interface Splash {
  set(status: string, progress?: number): void
  close(): void
  window: BrowserWindow
}

export function createSplash(pageUrl: string, dark: boolean, reduceMotion = false): Splash {
  const win = new BrowserWindow({
    width: 520,
    height: 300,
    frame: false,
    resizable: false,
    show: false,
    center: true,
    title: 'FileForge',
    backgroundColor: dark ? '#0f1013' : '#f6f7f9',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.once('ready-to-show', () => win.show())
  void win.loadURL(`${pageUrl}?v=${encodeURIComponent(app.getVersion())}${reduceMotion ? '&still=1' : ''}`)
  return {
    window: win,
    set(status, progress) {
      if (win.isDestroyed()) return
      const args = `${JSON.stringify(status)}, ${typeof progress === 'number' ? progress : 'undefined'}`
      void win.webContents.executeJavaScript(`window.fileforgeSplash && window.fileforgeSplash.set(${args})`).catch(() => undefined)
    },
    close() {
      if (!win.isDestroyed()) win.close()
    }
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))])
}

/** True when this build can update itself (installed build, not dev or portable). */
export function canSelfUpdate(): boolean {
  return app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR
}

/** Check / download / install, each step explicit. Status changes are pushed to the UI. */
export class UpdateService {
  private status: UpdateStatus = { state: 'idle', currentVersion: app.getVersion() }
  private listeners = new Set<(s: UpdateStatus) => void>()

  constructor() {
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.logger = null
    // Test hook: a local feed (http://127.0.0.1 or localhost only) instead of GitHub.
    const testFeed = process.env.FILEFORGE_UPDATE_URL
    if (testFeed && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(testFeed)) {
      autoUpdater.setFeedURL({ provider: 'generic', url: testFeed })
    }
    autoUpdater.on('download-progress', (p) => this.set({ state: 'downloading', progress: p.percent / 100 }))
  }

  get(): UpdateStatus {
    return this.status
  }

  onChange(listener: (s: UpdateStatus) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private set(patch: Partial<UpdateStatus>): void {
    this.status = { ...this.status, ...patch }
    for (const l of this.listeners) l(this.status)
  }

  /** Asks the release feed whether a newer version exists. Never downloads. */
  async check(): Promise<UpdateStatus> {
    if (!canSelfUpdate()) {
      this.set({ state: 'unsupported' })
      return this.status
    }
    if (this.status.state === 'downloading' || this.status.state === 'checking') return this.status
    this.set({ state: 'checking', error: undefined })
    try {
      const result = await withTimeout(autoUpdater.checkForUpdates(), CHECK_TIMEOUT_MS)
      if (!result) this.set({ state: 'error', error: 'The update server did not answer in time', checkedAt: Date.now() })
      else if (result.isUpdateAvailable) {
        const notes = typeof result.updateInfo.releaseNotes === 'string' ? result.updateInfo.releaseNotes : null
        this.set({ state: 'available', version: result.updateInfo.version, notes: notes?.slice(0, 4000) ?? null, checkedAt: Date.now() })
      } else this.set({ state: 'up-to-date', checkedAt: Date.now() })
    } catch (error) {
      this.set({ state: 'error', error: friendlyError(error), checkedAt: Date.now() })
    }
    return this.status
  }

  /** User-initiated: downloads the update, then opens the normal (visible) installer. */
  async install(): Promise<void> {
    if (this.status.state !== 'available') throw new Error('No update is ready to install')
    this.set({ state: 'downloading', progress: 0 })
    try {
      await autoUpdater.downloadUpdate()
      this.set({ state: 'installing' })
      // isSilent = false: the user sees and drives the installer; it restarts FileForge.
      setImmediate(() => autoUpdater.quitAndInstall(false, true))
    } catch (error) {
      this.set({ state: 'available', error: friendlyError(error) })
      throw new Error(friendlyError(error))
    }
  }
}

function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/404|Cannot find latest|No published versions/i.test(message)) return 'No published release was found'
  if (/ENOTFOUND|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ECONNREFUSED|ETIMEDOUT/i.test(message)) return 'You appear to be offline'
  if (/sha512 checksum mismatch/i.test(message)) return 'The download was corrupted; please try again'
  return message.split('\n')[0].slice(0, 200)
}

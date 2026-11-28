/**
 * Startup screen and update check.
 *
 * At launch FileForge shows a small splash window, asks the release feed (GitHub
 * Releases) whether a newer version exists and, if so, downloads it, verifies its
 * SHA-512 checksum and installs it silently before restarting. Settings and history
 * live in %APPDATA%\FileForge and are untouched by updates.
 *
 * Only the update check talks to the network, from its own session; the app window
 * itself stays offline. Offline, slow or failed checks never block startup.
 */
import { BrowserWindow, app } from 'electron'
import { autoUpdater } from 'electron-updater'

/** Hosts the updater may resolve; everything else is blocked by host-resolver-rules. */
export const UPDATE_HOSTS = ['github.com', 'api.github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']

const CHECK_TIMEOUT_MS = 10_000

export interface Splash {
  set(status: string, progress?: number): void
  close(): void
  window: BrowserWindow
}

export function createSplash(pageUrl: string, dark: boolean): Splash {
  const win = new BrowserWindow({
    width: 380,
    height: 260,
    frame: false,
    resizable: false,
    movable: true,
    show: false,
    center: true,
    skipTaskbar: false,
    title: 'FileForge',
    backgroundColor: dark ? '#121316' : '#f6f7f9',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.once('ready-to-show', () => win.show())
  void win.loadURL(`${pageUrl}?v=${encodeURIComponent(app.getVersion())}`)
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

/** True when this build can update itself (installed NSIS build, not dev or portable). */
export function canSelfUpdate(): boolean {
  return app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR
}

/**
 * Checks for an update and installs it. Resolves 'installing' when the app is about to
 * quit for the installer, otherwise 'continue'.
 */
export async function checkAndInstallUpdate(splash: Splash): Promise<'continue' | 'installing'> {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.logger = null
  // Test hook: a local feed (http://127.0.0.1 or localhost only) instead of GitHub.
  const testFeed = process.env.FILEFORGE_UPDATE_URL
  if (testFeed && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(testFeed)) {
    autoUpdater.setFeedURL({ provider: 'generic', url: testFeed })
  }

  splash.set('Checking for updates')
  try {
    const result = await withTimeout(autoUpdater.checkForUpdates(), CHECK_TIMEOUT_MS)
    if (!result || !result.isUpdateAvailable) return 'continue'
    const version = result.updateInfo.version
    splash.set(`Downloading version ${version}`, 0)
    autoUpdater.on('download-progress', (p) => splash.set(`Downloading version ${version} · ${Math.round(p.percent)}%`, p.percent / 100))
    await autoUpdater.downloadUpdate()
    splash.set(`Installing version ${version}`)
    // Silent install, then FileForge starts again on the new version.
    setImmediate(() => autoUpdater.quitAndInstall(true, true))
    return 'installing'
  } catch {
    // Offline, feed unavailable or download failed: start the current version.
    return 'continue'
  }
}

/**
 * Renders HTML to PDF with Chromium's print engine, in a hidden window that:
 * - runs no JavaScript and has no preload (so it can never reach FileForge's IPC),
 * - uses its own session that only loads file:, data: and blob: resources,
 * - cannot navigate, open windows or request permissions.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BrowserWindow, session, type Session } from 'electron'

let renderSession: Session | null = null

function getSession(): Session {
  if (renderSession) return renderSession
  const ses = session.fromPartition('fileforge-render')
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    callback({ cancel: !/^(file|data|blob|about|devtools):/i.test(details.url) })
  })
  renderSession = ses
  return ses
}

const LOAD_TIMEOUT_MS = 30_000

/** Prints an HTML file to PDF bytes. */
export async function printHtmlFile(htmlPath: string): Promise<Buffer> {
  const win = new BrowserWindow({
    show: false,
    width: 1024,
    height: 1400,
    webPreferences: {
      session: getSession(),
      javascript: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false
    }
  })
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    await Promise.race([
      win.loadURL(pathToFileURL(htmlPath).href),
      new Promise((_, reject) => setTimeout(() => reject(new Error('The document took too long to render')), LOAD_TIMEOUT_MS))
    ])
    return await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true })
  } finally {
    win.destroy()
  }
}

/** Prints generated HTML (resolving relative images against `baseDir`) to PDF bytes. */
export async function printHtmlString(html: string, baseDir: string): Promise<Buffer> {
  const dir = join(tmpdir(), 'fileforge-render')
  await mkdir(dir, { recursive: true })
  const file = join(dir, `${randomUUID()}.html`)
  const base = `<base href="${pathToFileURL(`${baseDir}\\`).href}">`
  const withBase = /<head[^>]*>/i.test(html) ? html.replace(/<head([^>]*)>/i, `<head$1>${base}`) : `${base}${html}`
  await writeFile(file, withBase, 'utf8')
  try {
    return await printHtmlFile(file)
  } finally {
    await unlink(file).catch(() => undefined)
  }
}

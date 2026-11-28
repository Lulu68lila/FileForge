/**
 * Preload bridge. Exposes a narrow, typed API on window.fileforge. The renderer never
 * sees ipcRenderer, Node APIs or arbitrary channels — only these functions.
 */
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { IPC, IPC_EVENTS, MEDIA_SCHEME, encodeMediaPath } from '@shared/ipc'
import type { FileForgeApi, IpcResult, JobUpdate, Settings, UpdateStatus } from '@shared/types'

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>
  if (result.ok) return result.value
  // contextBridge only carries an Error's message into the page, so the message is
  // what the UI shows. (The structured code is used inside the main process.)
  throw new Error(result.error.message)
}

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, payload: T) => listener(payload)
  ipcRenderer.on(channel, wrapped)
  return () => ipcRenderer.removeListener(channel, wrapped)
}

const api: FileForgeApi = {
  app: {
    info: () => invoke(IPC.appInfo),
    ready: () => invoke(IPC.appReady),
    openExternal: (url) => invoke(IPC.appOpenExternal, url)
  },
  window: {
    setTitleBarTheme: (theme) => invoke(IPC.windowTitleBarTheme, theme)
  },
  dialog: {
    openFiles: (options) => invoke(IPC.dialogOpenFiles, options),
    openFolder: (options) => invoke(IPC.dialogOpenFolder, options)
  },
  files: {
    fromDrop: (files) => {
      // Only real files dropped by the user have a filesystem path.
      const paths = Array.from(files)
        .map((file) => {
          try {
            return webUtils.getPathForFile(file)
          } catch {
            return ''
          }
        })
        .filter((p) => typeof p === 'string' && p.length > 0)
      return paths.length > 0 ? invoke(IPC.filesRegisterDropped, paths) : Promise.resolve([])
    },
    expand: (paths, options) => invoke(IPC.filesExpand, paths, options),
    listNames: (dirs) => invoke(IPC.filesListNames, dirs),
    mediaUrl: (path, thumbnailWidth) =>
      thumbnailWidth
        ? `${MEDIA_SCHEME}://thumb/${encodeMediaPath(path)}?w=${Math.round(thumbnailWidth)}`
        : `${MEDIA_SCHEME}://file/${encodeMediaPath(path)}`
  },
  jobs: {
    start: (request) => invoke(IPC.jobsStart, request),
    cancel: (id) => invoke(IPC.jobsCancel, id),
    onUpdate: (listener) => subscribe<JobUpdate>(IPC_EVENTS.jobUpdate, listener)
  },
  pdf: { info: (path) => invoke(IPC.pdfInfo, path) },
  image: {
    metadata: (path) => invoke(IPC.imageMetadata, path),
    preview: (path, ops) => invoke(IPC.imagePreview, path, ops)
  },
  zip: { inspect: (path) => invoke(IPC.zipInspect, path) },
  organizer: { analyze: (folder, config) => invoke(IPC.organizerAnalyze, folder, config) },
  storage: { info: () => invoke(IPC.storageInfo) },
  settings: {
    get: () => invoke(IPC.settingsGet),
    update: (patch) => invoke(IPC.settingsUpdate, patch),
    reset: () => invoke(IPC.settingsReset),
    onChange: (listener) => subscribe<Settings>(IPC_EVENTS.settingsChanged, listener)
  },
  history: {
    list: () => invoke(IPC.historyList),
    remove: (id) => invoke(IPC.historyRemove, id),
    clear: () => invoke(IPC.historyClear),
    openOutput: (id) => invoke(IPC.historyOpenOutput, id),
    onChange: (listener) => subscribe<void>(IPC_EVENTS.historyChanged, () => listener())
  },
  shell: {
    reveal: (path) => invoke(IPC.shellReveal, path),
    openFolder: (path) => invoke(IPC.shellOpenFolder, path)
  },
  updates: {
    status: () => invoke(IPC.updatesStatus),
    check: () => invoke(IPC.updatesCheck),
    install: () => invoke(IPC.updatesInstall),
    onChange: (listener) => subscribe<UpdateStatus>(IPC_EVENTS.updateStatus, listener)
  }
}

contextBridge.exposeInMainWorld('fileforge', api)

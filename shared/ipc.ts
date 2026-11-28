/** IPC channel names. Invoke channels return IpcResult<T>; event channels are main -> renderer only. */
export const IPC = {
  appInfo: 'app:info',
  appReady: 'app:ready',
  appOpenExternal: 'app:openExternal',
  windowTitleBarTheme: 'window:titleBarTheme',
  dialogOpenFiles: 'dialog:openFiles',
  dialogOpenFolder: 'dialog:openFolder',
  filesRegisterDropped: 'files:registerDropped',
  filesExpand: 'files:expand',
  filesListNames: 'files:listNames',
  jobsStart: 'jobs:start',
  jobsCancel: 'jobs:cancel',
  pdfInfo: 'pdf:info',
  imageMetadata: 'image:metadata',
  imagePreview: 'image:preview',
  zipInspect: 'zip:inspect',
  organizerAnalyze: 'organizer:analyze',
  storageInfo: 'storage:info',
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  settingsReset: 'settings:reset',
  historyList: 'history:list',
  historyRemove: 'history:remove',
  historyClear: 'history:clear',
  historyOpenOutput: 'history:openOutput',
  shellReveal: 'shell:reveal',
  shellOpenFolder: 'shell:openFolder',
  updatesStatus: 'updates:status',
  updatesCheck: 'updates:check',
  updatesInstall: 'updates:install'
} as const

export const IPC_EVENTS = {
  jobUpdate: 'event:jobUpdate',
  settingsChanged: 'event:settingsChanged',
  historyChanged: 'event:historyChanged',
  updateStatus: 'event:updateStatus'
} as const

/** Custom protocol used to show user-granted files (previews, thumbnails) in the renderer. */
export const MEDIA_SCHEME = 'ffmedia'
/** Custom protocol used to serve the bundled renderer in production. */
export const APP_SCHEME = 'app'
export const APP_HOST = 'fileforge'

export function encodeMediaPath(path: string): string {
  const bytes = new TextEncoder().encode(path)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodeMediaPath(token: string): string {
  const b64 = token.replace(/-/g, '+').replace(/_/g, '/')
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

/**
 * Custom protocols.
 *
 * app://fileforge/...   serves the bundled renderer in production with a strict CSP.
 *                       Using a privileged standard scheme instead of file:// gives the
 *                       renderer a real origin (needed for module workers like PDF.js).
 * ffmedia://file/<id>   streams a user-granted file for previews (image/PDF).
 * ffmedia://thumb/<id>  returns a small WebP thumbnail of a granted image.
 *
 * Both handlers refuse anything outside their allowed roots.
 */
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { net, protocol } from 'electron'
import { APP_HOST, APP_SCHEME, MEDIA_SCHEME, decodeMediaPath } from '@shared/ipc'
import { renderThumbnail } from '@services/imageService'
import type { AccessRegistry } from './security/accessRegistry'

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${MEDIA_SCHEME}:`,
  `connect-src 'self' ${MEDIA_SCHEME}:`,
  "worker-src 'self' blob:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join('; ')

export function registerSchemesAsPrivileged(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
    { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }
  ])
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.map': 'application/json',
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
  '.ttf': 'font/ttf'
}

export function registerAppProtocol(rendererRoot: string): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const url = new URL(request.url)
    if (url.host !== APP_HOST) return new Response('Not found', { status: 404 })
    const pathname = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)
    const target = normalize(join(rendererRoot, pathname))
    const rel = relative(rendererRoot, target)
    if (rel.startsWith('..') || rel.includes(':')) return new Response('Forbidden', { status: 403 })
    try {
      const body = await readFile(target)
      const headers: Record<string, string> = {
        'Content-Type': MIME[extname(target).toLowerCase()] ?? 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff'
      }
      if (target.endsWith('.html')) headers['Content-Security-Policy'] = CONTENT_SECURITY_POLICY
      return new Response(body, { headers })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

const thumbnailCache = new Map<string, Buffer>()
const MAX_THUMBNAIL_BYTES = 64 * 1024 * 1024
let thumbnailBytes = 0

/**
 * @param thumbnailAllowed extra paths whose small preview (never the full file) may be
 *   shown, i.e. outputs FileForge recorded in its own history in earlier sessions.
 */
export function registerMediaProtocol(registry: AccessRegistry, allowedOrigin: () => string, thumbnailAllowed: (path: string) => boolean = () => false): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    const cors = { 'Access-Control-Allow-Origin': allowedOrigin(), 'X-Content-Type-Options': 'nosniff' }
    let path: string
    try {
      const url = new URL(request.url)
      path = decodeMediaPath(url.pathname.replace(/^\/+/, ''))
      try {
        // Full check including the real path, so links inside granted folders can't escape.
        path = await registry.assertReadable(path)
      } catch {
        if (!(url.host === 'thumb' && thumbnailAllowed(path))) return new Response('Forbidden', { status: 403, headers: cors })
      }
      if (url.host === 'thumb') {
        const width = Math.min(2048, Math.max(32, Number(url.searchParams.get('w')) || 160))
        const key = `${path.toLowerCase()}|${width}`
        let thumb = thumbnailCache.get(key)
        if (!thumb) {
          thumb = await renderThumbnail(path, width)
          thumbnailCache.set(key, thumb)
          thumbnailBytes += thumb.length
          // Evict oldest entries (Map preserves insertion order) to bound memory use.
          for (const [oldKey, oldValue] of thumbnailCache) {
            if (thumbnailBytes <= MAX_THUMBNAIL_BYTES) break
            thumbnailCache.delete(oldKey)
            thumbnailBytes -= oldValue.length
          }
        }
        return new Response(new Uint8Array(thumb), { headers: { ...cors, 'Content-Type': 'image/webp', 'Cache-Control': 'no-store' } })
      }
      if (url.host !== 'file') return new Response('Not found', { status: 404, headers: cors })
    } catch {
      return new Response('Bad request', { status: 400, headers: cors })
    }
    const response = await net.fetch(pathToFileURL(path).toString())
    const headers = new Headers(response.headers)
    for (const [k, v] of Object.entries(cors)) headers.set(k, v)
    headers.set('Cache-Control', 'no-store')
    return new Response(response.body, { status: response.status, headers })
  })
}

export function clearThumbnailCache(): void {
  thumbnailCache.clear()
  thumbnailBytes = 0
}

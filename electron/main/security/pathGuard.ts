/**
 * Path validation for every path that arrives over IPC.
 *
 * Paths are only accepted when they are absolute, contain no NUL bytes and do not use
 * Win32 device namespaces (\\?\, \\.\) that bypass normal path parsing. They are then
 * normalized with path.resolve so ".." segments cannot be used to escape a granted
 * folder — containment is always checked on the normalized form.
 */
import { isAbsolute, relative, resolve } from 'node:path'

export class PathValidationError extends Error {
  readonly code = 'INVALID_PATH'
  constructor(message: string) {
    super(message)
    this.name = 'PathValidationError'
  }
}

export class AccessDeniedError extends Error {
  readonly code = 'ACCESS_DENIED'
  constructor(message = 'FileForge has not been given access to this location. Select it again with the file picker.') {
    super(message)
    this.name = 'AccessDeniedError'
  }
}

const DEVICE_NAMESPACE = /^[\\/]{2}[?.][\\/]/

export function normalizeUserPath(input: unknown): string {
  if (typeof input !== 'string' || input.length === 0) throw new PathValidationError('Path must be a non-empty string')
  if (input.length > 32_000) throw new PathValidationError('Path is too long')
  if (input.includes('\0')) throw new PathValidationError('Path contains a NUL byte')
  if (DEVICE_NAMESPACE.test(input)) throw new PathValidationError('Device namespace paths are not allowed')
  if (!isAbsolute(input)) throw new PathValidationError('Path must be absolute')
  return resolve(input)
}

const caseInsensitive = process.platform === 'win32' || process.platform === 'darwin'

export function samePath(a: string, b: string): boolean {
  return caseInsensitive ? a.toLowerCase() === b.toLowerCase() : a === b
}

/** True when `child` equals `parent` or is located inside it (after normalization). */
export function isWithin(parent: string, child: string): boolean {
  const p = caseInsensitive ? parent.toLowerCase() : parent
  const c = caseInsensitive ? child.toLowerCase() : child
  const rel = relative(p, c)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/**
 * Folder names like "name.{CLSID}" are opened by Windows shell extensions instead of as
 * plain folders, so FileForge never asks the shell to open them.
 */
export function hasShellNamespaceSegment(path: string): boolean {
  return path.split(/[\\/]/).some((segment) => /\.\{[0-9a-f-]+\}$/i.test(segment.trim()))
}

export function isDriveRoot(path: string): boolean {
  return /^[a-zA-Z]:[\\/]?$/.test(path)
}

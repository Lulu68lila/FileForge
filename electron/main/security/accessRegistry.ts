/**
 * Capability-style access control for the filesystem.
 *
 * The renderer never gets general filesystem access. It can only act on paths the
 * user explicitly granted in this session — by picking them in a native dialog or by
 * dragging them onto the window (paths of genuine dropped File objects are resolved in
 * the preload script; script-created File objects have no path) — plus the configured
 * default output folder and files FileForge itself produced.
 *
 * Containment is checked both lexically and on the resolved real path, so a junction
 * or symlink inside a granted folder cannot be used to reach outside it.
 */
import { realpath } from 'node:fs/promises'
import { dirname } from 'node:path'
import { AccessDeniedError, isWithin, normalizeUserPath, samePath } from './pathGuard'

interface Grant {
  path: string
  real: string | null
  kind: 'file' | 'dir'
}

const MAX_GRANTS = 100_000

async function tryRealpath(path: string): Promise<string | null> {
  try {
    return await realpath(path)
  } catch {
    return null
  }
}

export class AccessRegistry {
  private files = new Map<string, Grant>()
  private dirs = new Map<string, Grant>()

  private key(path: string): string {
    return path.toLowerCase()
  }

  async grantFile(path: string): Promise<string> {
    const normalized = normalizeUserPath(path)
    if (this.files.size >= MAX_GRANTS) this.files.clear()
    this.files.set(this.key(normalized), { path: normalized, real: await tryRealpath(normalized), kind: 'file' })
    return normalized
  }

  async grantDir(path: string): Promise<string> {
    const normalized = normalizeUserPath(path)
    this.dirs.set(this.key(normalized), { path: normalized, real: await tryRealpath(normalized), kind: 'dir' })
    return normalized
  }

  revokeDir(path: string): void {
    this.dirs.delete(this.key(normalizeUserPath(path)))
  }

  private lexicallyReadable(path: string): Grant | null {
    const file = this.files.get(this.key(path))
    if (file) return file
    for (const dir of this.dirs.values()) if (isWithin(dir.path, path)) return dir
    return null
  }

  /** Throws unless `path` is a granted file or lies inside a granted folder. Returns the normalized path. */
  async assertReadable(input: unknown): Promise<string> {
    const path = normalizeUserPath(input)
    const grant = this.lexicallyReadable(path)
    if (!grant) throw new AccessDeniedError()
    await this.assertRealContainment(path, grant)
    return path
  }

  /** Files that may be renamed, moved or sent to the Recycle Bin: same rule as reading. */
  assertModifiable(input: unknown): Promise<string> {
    return this.assertReadable(input)
  }

  /**
   * Output folders: a granted folder (or inside one), or the folder that directly
   * contains a granted file or folder (so results can be saved next to their source).
   * Services never overwrite existing files, so this only allows creating new ones.
   */
  async assertWritableDir(input: unknown): Promise<string> {
    const dir = normalizeUserPath(input)
    for (const grant of this.dirs.values()) {
      if (isWithin(grant.path, dir)) {
        await this.assertRealContainment(dir, grant)
        return dir
      }
    }
    for (const grant of [...this.files.values(), ...this.dirs.values()]) {
      if (samePath(dirname(grant.path), dir)) return dir
    }
    throw new AccessDeniedError('FileForge has not been given access to this output folder. Choose it with the folder picker.')
  }

  isReadable(path: string): boolean {
    try {
      return this.lexicallyReadable(normalizeUserPath(path)) !== null
    } catch {
      return false
    }
  }

  private async assertRealContainment(path: string, grant: Grant): Promise<void> {
    if (!grant.real) return // grant target did not exist when granted (e.g. new output folder)
    const real = await tryRealpath(path)
    if (!real) return // does not exist yet: lexical containment is what matters
    if (grant.kind === 'file' ? samePath(real, grant.real) : isWithin(grant.real, real)) return
    throw new AccessDeniedError('This location resolves outside the folder you selected (symbolic link or junction).')
  }
}

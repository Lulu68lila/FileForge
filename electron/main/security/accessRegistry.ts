/**
 * Capability-style access control for the filesystem.
 *
 * The renderer never gets general filesystem access. It can only act on paths the
 * user explicitly granted in this session — by picking them in a native dialog or by
 * dragging them onto the window (paths of genuine dropped File objects are resolved in
 * the preload script; script-created File objects have no path) — plus the configured
 * default output folder and files FileForge itself produced.
 *
 * Two different capabilities exist and must not be confused:
 * - READ / MODIFY: a granted file, or anything inside a granted folder.
 * - CREATE NEW FILES: inside a granted folder, or directly next to a granted item.
 *   Being allowed to create new files somewhere never turns into a read grant for that
 *   folder; only the specific files FileForge writes are granted afterwards.
 *
 * Containment is checked lexically and again on the real path (for paths that do not
 * exist yet, on their deepest existing ancestor), so a junction or symlink inside a
 * granted folder cannot be used to reach outside it.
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

/** Real path of `path`, or of its deepest existing ancestor plus the remaining segments. */
export async function resolveExistingPrefix(path: string): Promise<{ real: string; existing: string } | null> {
  let current = path
  for (let i = 0; i < 64; i++) {
    const real = await tryRealpath(current)
    if (real) return { real, existing: current }
    const parent = dirname(current)
    if (parent === current) return null
    current = parent
  }
  return null
}

const OUTSIDE = 'This location resolves outside the folder you selected (symbolic link or junction).'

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

  /** True only for a folder the user granted itself (not a parent, not a sub-folder). */
  isGrantedDirectory(path: string): boolean {
    try {
      return this.dirs.has(this.key(normalizeUserPath(path)))
    } catch {
      return false
    }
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
   * Folders where tools may write files with nested paths (e.g. extracting an archive
   * without a sub-folder): only inside a folder the user granted explicitly.
   */
  async assertWithinGrantedDir(input: unknown): Promise<string> {
    const dir = normalizeUserPath(input)
    for (const grant of this.dirs.values()) {
      if (isWithin(grant.path, dir)) {
        await this.assertRealContainment(dir, grant)
        return dir
      }
    }
    throw new AccessDeniedError('Choose this folder with the folder picker before extracting into it.')
  }

  /**
   * Output folders for new files with plain names: a granted folder (or inside one), or
   * the folder that directly contains a granted file or folder (so results can be saved
   * next to their source). Services never overwrite existing files.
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
      if (samePath(dirname(grant.path), dir)) {
        // The folder must still be the real parent of the granted item.
        const real = await tryRealpath(dir)
        if (real && grant.real && !samePath(real, dirname(grant.real))) throw new AccessDeniedError(OUTSIDE)
        return dir
      }
    }
    throw new AccessDeniedError('FileForge has not been given access to this output folder. Choose it with the folder picker.')
  }

  /** Synchronous lexical check, used only as a fast pre-filter. Prefer assertReadable. */
  isReadable(path: string): boolean {
    try {
      return this.lexicallyReadable(normalizeUserPath(path)) !== null
    } catch {
      return false
    }
  }

  private async assertRealContainment(path: string, grant: Grant): Promise<void> {
    if (!grant.real) return // grant target did not exist when granted (e.g. new output folder)
    const resolved = await resolveExistingPrefix(path)
    if (!resolved) return
    if (resolved.existing === path) {
      // The path itself exists: it must be (inside) the granted item.
      if (grant.kind === 'file' ? samePath(resolved.real, grant.real) : isWithin(grant.real, resolved.real)) return
      throw new AccessDeniedError(OUTSIDE)
    }
    // Not created yet: its deepest existing ancestor must be inside the granted folder.
    if (grant.kind === 'dir' && isWithin(grant.real, resolved.real)) return
    throw new AccessDeniedError(OUTSIDE)
  }
}

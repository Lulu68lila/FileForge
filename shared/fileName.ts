/** Windows-safe file name helpers shared by the renamer, organizer and output naming. */

const RESERVED = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'
])
// eslint-disable-next-line no-control-regex
const ILLEGAL_CHARS = /[<>:"/\\|?*\u0000-\u001F]/
// eslint-disable-next-line no-control-regex
const ILLEGAL_CHARS_GLOBAL = /[<>:"/\\|?*\u0000-\u001F]/g

export function splitName(fileName: string): { base: string; ext: string } {
  const idx = fileName.lastIndexOf('.')
  if (idx <= 0) return { base: fileName, ext: '' }
  return { base: fileName.slice(0, idx), ext: fileName.slice(idx) }
}

/** Returns a human readable problem with the name, or null when it is valid on Windows. */
export function validateFileName(name: string): string | null {
  if (name.length === 0) return 'Name is empty'
  if (name.length > 255) return 'Name is longer than 255 characters'
  if (ILLEGAL_CHARS.test(name)) return 'Contains a character Windows does not allow (< > : " / \\ | ? *)'
  if (name === '.' || name === '..') return 'Name cannot be "." or ".."'
  if (/[. ]$/.test(name)) return 'Name cannot end with a space or a dot'
  if (name.trim().length === 0) return 'Name cannot be only spaces'
  const stem = name.split('.')[0].toUpperCase().trim()
  if (RESERVED.has(stem)) return `"${stem}" is a reserved name on Windows`
  return null
}

/** Replaces characters Windows forbids so user-supplied output names are always valid. */
export function sanitizeFileName(name: string, fallback = 'output'): string {
  let cleaned = name.replace(ILLEGAL_CHARS_GLOBAL, '_').trim().replace(/[. ]+$/g, '')
  if (!cleaned) cleaned = fallback
  const stem = cleaned.split('.')[0].toUpperCase()
  if (RESERVED.has(stem)) cleaned = `_${cleaned}`
  return cleaned.slice(0, 200)
}

/** Validates a relative folder path made of '/'-separated segments (organizer destinations). */
export function validateRelativeFolder(folder: string): string | null {
  const segments = folder.split('/').map((s) => s.trim())
  if (segments.length === 0 || segments.length > 8) return 'Folder must have between 1 and 8 levels'
  for (const segment of segments) {
    if (segment === '..' || segment === '.') return 'Folder cannot contain "." or ".." segments'
    const problem = validateFileName(segment)
    if (problem) return problem
  }
  return null
}

/** Name used when a target already exists: "name (2).ext". */
export function numberedName(fileName: string, n: number): string {
  const { base, ext } = splitName(fileName)
  return `${base} (${n})${ext}`
}

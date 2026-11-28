import type { FileFilterId } from './schemas'
import { AUDIO_INPUTS, DATA_INPUTS, DOCUMENT_INPUTS, VIDEO_INPUTS } from './conversions'

export const IMAGE_INPUT_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'tif', 'tiff', 'avif', 'gif'] as const
export const PDF_EXTENSIONS = ['pdf'] as const
export const ZIP_EXTENSIONS = ['zip'] as const

export const FILE_FILTERS: Record<FileFilterId, { name: string; extensions: string[] }[]> = {
  images: [{ name: 'Images', extensions: [...IMAGE_INPUT_EXTENSIONS] }],
  pdf: [{ name: 'PDF documents', extensions: ['pdf'] }],
  zip: [{ name: 'ZIP archives', extensions: ['zip'] }],
  documents: [{ name: 'Documents', extensions: Object.keys(DOCUMENT_INPUTS) }],
  data: [{ name: 'Spreadsheets and data', extensions: [...DATA_INPUTS] }],
  media: [{ name: 'Audio and video', extensions: [...VIDEO_INPUTS, ...AUDIO_INPUTS] }],
  any: [{ name: 'All files', extensions: ['*'] }]
}

export const CATEGORY_EXTENSIONS: Record<string, string[]> = {
  Images: [
    'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'svg', 'heic', 'heif', 'avif', 'ico',
    'raw', 'cr2', 'nef', 'arw', 'dng', 'psd'
  ],
  Documents: [
    'pdf', 'doc', 'docx', 'odt', 'rtf', 'txt', 'md', 'xls', 'xlsx', 'ods', 'csv', 'ppt', 'pptx', 'odp',
    'epub', 'pages', 'numbers', 'key'
  ],
  Audio: ['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma', 'opus', 'aiff'],
  Video: ['mp4', 'mkv', 'mov', 'avi', 'wmv', 'webm', 'flv', 'm4v', 'mpg', 'mpeg', '3gp'],
  Archives: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'iso', 'cab', 'tgz'],
  Code: [
    'js', 'ts', 'tsx', 'jsx', 'py', 'java', 'c', 'cpp', 'h', 'cs', 'go', 'rs', 'rb', 'php', 'html', 'css',
    'json', 'xml', 'yml', 'yaml', 'sh', 'ps1', 'sql', 'lua', 'kt', 'swift'
  ],
  Installers: ['exe', 'msi', 'msix', 'appx', 'dmg', 'pkg', 'deb', 'rpm', 'apk'],
  Fonts: ['ttf', 'otf', 'woff', 'woff2'],
  Design: ['fig', 'sketch', 'xd', 'ai', 'eps', 'indd', 'blend', 'fbx', 'obj', 'stl']
}

const extensionToCategory = new Map<string, string>()
for (const [category, exts] of Object.entries(CATEGORY_EXTENSIONS)) {
  for (const ext of exts) extensionToCategory.set(ext, category)
}

export function categoryForExtension(ext: string): string | null {
  return extensionToCategory.get(ext.toLowerCase()) ?? null
}

/** Lower-case extension without the dot; '' when the name has none (".gitignore" has none). */
export function extensionOf(fileName: string): string {
  const idx = fileName.lastIndexOf('.')
  if (idx <= 0 || idx === fileName.length - 1) return ''
  return fileName.slice(idx + 1).toLowerCase()
}

export function isImageExtension(ext: string): boolean {
  return (IMAGE_INPUT_EXTENSIONS as readonly string[]).includes(ext.toLowerCase())
}

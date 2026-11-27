/**
 * English strings. To add a language: copy this file (e.g. de.ts), translate the
 * values, register it in ./index.ts and add its code to the `language` enum in
 * shared/schemas.ts. Keys missing from a translation fall back to English.
 */
export const en = {
  'app.name': 'FileForge',
  'app.tagline': 'Everyday file tools, beautifully local.',

  'nav.home': 'Home',
  'nav.converter': 'File Converter',
  'nav.pdf': 'PDF Tools',
  'nav.images': 'Image Tools',
  'nav.compression': 'Compression',
  'nav.renamer': 'Batch Renamer',
  'nav.duplicates': 'Duplicate Finder',
  'nav.organizer': 'File Organizer',
  'nav.history': 'History',
  'nav.settings': 'Settings',
  'nav.about': 'About',
  'nav.section.tools': 'Tools',
  'nav.section.app': 'App',

  'tool.converter.description': 'Convert images between PNG, JPG, WebP, AVIF, TIFF and GIF, or combine them into a PDF.',
  'tool.pdf.description': 'Merge, split, reorder, rotate, extract and optimize PDF documents.',
  'tool.images.description': 'Compress, resize, crop, rotate and inspect images with a live before/after preview.',
  'tool.compression.description': 'Create ZIP archives from files and folders, inspect and extract archives.',
  'tool.renamer.description': 'Rename hundreds of files with rules, a live preview and undo.',
  'tool.duplicates.description': 'Find identical files by SHA-256 and reclaim wasted space safely.',
  'tool.organizer.description': 'Sort a messy folder into tidy sub-folders by type or date.',
  'tool.history.description': 'Every operation FileForge performed, stored only on this PC.',
  'tool.settings.description': 'Appearance, defaults, processing and privacy preferences.',

  'common.addFiles': 'Add files',
  'common.addFolder': 'Add folder',
  'common.browse': 'Browse',
  'common.clear': 'Clear',
  'common.cancel': 'Cancel',
  'common.remove': 'Remove',
  'common.change': 'Change',
  'common.reset': 'Reset',
  'common.openFolder': 'Open folder',
  'common.showInFolder': 'Show in folder',
  'common.sameFolder': 'Same folder as each source file',
  'common.outputFolder': 'Output folder',
  'common.searchPlaceholder': 'Search tools and actions…',
  'common.dropHere': 'Drop files here',
  'common.or': 'or',

  'theme.dark': 'Dark',
  'theme.light': 'Light',
  'theme.system': 'System'
} as const

export type TranslationKey = keyof typeof en
export type Dictionary = Partial<Record<TranslationKey, string>>

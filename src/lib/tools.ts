import {
  Archive,
  ArrowLeftRight,
  Copy,
  FileText,
  FolderTree,
  House,
  Image,
  Info,
  RotateCcwClock,
  Settings,
  TextCursorInput,
  type LucideIcon
} from 'lucide-react'
import type { ToolId } from '@shared/schemas'
import type { TranslationKey } from '@/i18n'

export interface NavItem {
  id: ToolId | 'home' | 'history' | 'settings' | 'about'
  path: string
  labelKey: TranslationKey
  icon: LucideIcon
  descriptionKey?: TranslationKey
  /** Ctrl+<n> shortcut digit. */
  shortcut?: string
}

export const TOOLS: (NavItem & { id: ToolId; descriptionKey: TranslationKey })[] = [
  { id: 'converter', path: '/converter', labelKey: 'nav.converter', icon: ArrowLeftRight, descriptionKey: 'tool.converter.description', shortcut: '2' },
  { id: 'pdf', path: '/pdf', labelKey: 'nav.pdf', icon: FileText, descriptionKey: 'tool.pdf.description', shortcut: '3' },
  { id: 'images', path: '/images', labelKey: 'nav.images', icon: Image, descriptionKey: 'tool.images.description', shortcut: '4' },
  { id: 'compression', path: '/compression', labelKey: 'nav.compression', icon: Archive, descriptionKey: 'tool.compression.description', shortcut: '5' },
  { id: 'renamer', path: '/renamer', labelKey: 'nav.renamer', icon: TextCursorInput, descriptionKey: 'tool.renamer.description', shortcut: '6' },
  { id: 'duplicates', path: '/duplicates', labelKey: 'nav.duplicates', icon: Copy, descriptionKey: 'tool.duplicates.description', shortcut: '7' },
  { id: 'organizer', path: '/organizer', labelKey: 'nav.organizer', icon: FolderTree, descriptionKey: 'tool.organizer.description', shortcut: '8' }
]

export const HOME_ITEM: NavItem = { id: 'home', path: '/', labelKey: 'nav.home', icon: House, shortcut: '1' }

export const APP_ITEMS: NavItem[] = [
  { id: 'history', path: '/history', labelKey: 'nav.history', icon: RotateCcwClock, descriptionKey: 'tool.history.description', shortcut: '9' },
  { id: 'settings', path: '/settings', labelKey: 'nav.settings', icon: Settings, descriptionKey: 'tool.settings.description' },
  { id: 'about', path: '/about', labelKey: 'nav.about', icon: Info }
]

export const ALL_NAV_ITEMS: NavItem[] = [HOME_ITEM, ...TOOLS, ...APP_ITEMS]

export function navItemForPath(pathname: string): NavItem {
  return ALL_NAV_ITEMS.find((item) => item.path !== '/' && pathname.startsWith(item.path)) ?? HOME_ITEM
}

/** Icon used for each job kind in history and activity lists. */
export function toolForJobKind(kind: string): NavItem {
  const prefix = kind.split('.')[0]
  const map: Record<string, NavItem['id']> = {
    convert: 'converter',
    image: 'images',
    pdf: 'pdf',
    zip: 'compression',
    rename: 'renamer',
    duplicates: 'duplicates',
    organize: 'organizer',
    history: 'history'
  }
  return ALL_NAV_ITEMS.find((i) => i.id === map[prefix]) ?? HOME_ITEM
}

import { useLocation, useNavigate } from 'react-router-dom'
import { Keyboard, Monitor, Moon, Search, Settings, Sun } from 'lucide-react'
import { useT } from '@/i18n'
import { navItemForPath } from '@/lib/tools'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'
import { IconButton } from '@/components/ui/Button'
import { Kbd } from '@/components/ui/Surface'

/** Custom title bar. The right edge leaves room for the native Windows caption buttons. */
export function TopBar() {
  const t = useT()
  const location = useLocation()
  const navigate = useNavigate()
  const current = navItemForPath(location.pathname)
  const theme = useSettings((s) => s.settings?.theme ?? 'dark')
  const update = useSettings((s) => s.update)
  const setPaletteOpen = useUi((s) => s.setPaletteOpen)
  const setShortcutsOpen = useUi((s) => s.setShortcutsOpen)
  const nextTheme = theme === 'dark' ? 'light' : theme === 'light' ? 'system' : 'dark'
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor
  const CurrentIcon = current.icon

  return (
    <header className="drag-region flex h-11 shrink-0 items-center bg-chrome pr-[146px]">
      <div className="flex w-[232px] shrink-0 items-center gap-2.5 pl-4">
        <img src="/logo.svg" alt="" width={20} height={20} draggable={false} />
        <span className="font-display text-[13px] font-semibold tracking-[-0.01em] text-fg">FileForge</span>
      </div>
      <div className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted" aria-label="Current module">
        <CurrentIcon size={14} strokeWidth={1.8} className="shrink-0 text-subtle" />
        <span className="truncate">{t(current.labelKey)}</span>
      </div>
      <div className="flex flex-1 justify-center px-6">
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="no-drag flex h-7 w-full max-w-[360px] items-center gap-2 rounded-md border border-line bg-surface px-2.5 text-xs text-subtle transition-colors hover:border-line-strong hover:text-muted"
        >
          <Search size={13} />
          <span className="flex-1 text-left">{t('common.searchPlaceholder')}</span>
          <span className="flex items-center gap-0.5">
            <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd>
          </span>
        </button>
      </div>
      <div className="flex items-center gap-0.5">
        <IconButton icon={Keyboard} label="Keyboard shortcuts" shortcut="F1" onClick={() => setShortcutsOpen(true)} size="sm" />
        <IconButton
          icon={ThemeIcon}
          label={`Theme: ${t(`theme.${theme}` as const)} — switch to ${t(`theme.${nextTheme}` as const)}`}
          shortcut="Ctrl+Shift+L"
          size="sm"
          onClick={() => void update({ theme: nextTheme })}
        />
        <IconButton icon={Settings} label="Settings" shortcut="Ctrl+," size="sm" onClick={() => navigate('/settings')} />
      </div>
    </header>
  )
}

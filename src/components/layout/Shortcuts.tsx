import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ALL_NAV_ITEMS } from '@/lib/tools'
import { useT } from '@/i18n'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'
import { Dialog } from '@/components/ui/Dialog'
import { Kbd } from '@/components/ui/Surface'

const GLOBAL_SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ['Ctrl', 'K'], label: 'Search tools and actions' },
  { keys: ['Ctrl', ','], label: 'Open Settings' },
  { keys: ['Ctrl', 'Shift', 'L'], label: 'Cycle theme (dark / light / system)' },
  { keys: ['F1'], label: 'Show this list' },
  { keys: ['Esc'], label: 'Close dialogs and menus' }
]

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable))
}

/** Registers application-wide keyboard shortcuts. */
export function useGlobalShortcuts(): void {
  const navigate = useNavigate()
  const setPaletteOpen = useUi((s) => s.setPaletteOpen)
  const setShortcutsOpen = useUi((s) => s.setShortcutsOpen)
  const update = useSettings((s) => s.update)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen(!useUi.getState().paletteOpen)
        return
      }
      if (e.key === 'F1') {
        e.preventDefault()
        setShortcutsOpen(true)
        return
      }
      if (ctrl && e.key === ',') {
        e.preventDefault()
        navigate('/settings')
        return
      }
      if (ctrl && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault()
        const theme = useSettings.getState().settings?.theme ?? 'dark'
        void update({ theme: theme === 'dark' ? 'light' : theme === 'light' ? 'system' : 'dark' })
        return
      }
      if (ctrl && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key) && !isTyping(e.target)) {
        const item = ALL_NAV_ITEMS.find((i) => i.shortcut === e.key)
        if (item) {
          e.preventDefault()
          navigate(item.path)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate, setPaletteOpen, setShortcutsOpen, update])
}

export function ShortcutsDialog() {
  const open = useUi((s) => s.shortcutsOpen)
  const setOpen = useUi((s) => s.setShortcutsOpen)
  const t = useT()
  const navShortcuts = ALL_NAV_ITEMS.filter((i) => i.shortcut).map((i) => ({ keys: ['Ctrl', i.shortcut as string], label: `Go to ${t(i.labelKey)}` }))
  return (
    <Dialog open={open} onClose={() => setOpen(false)} title="Keyboard shortcuts" description="Work faster without leaving the keyboard." width={520}>
      <div className="grid grid-cols-1 gap-x-8 gap-y-0 sm:grid-cols-2">
        {[GLOBAL_SHORTCUTS, navShortcuts].map((list, i) => (
          <ul key={i} className="divide-y divide-line">
            {list.map((s) => (
              <li key={s.label} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                <span className="text-muted">{s.label}</span>
                <span className="flex shrink-0 gap-1">
                  {s.keys.map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </Dialog>
  )
}

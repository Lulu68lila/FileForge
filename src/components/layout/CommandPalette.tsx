import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { CornerDownLeft, Keyboard, Monitor, Moon, Search, Sun, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useT } from '@/i18n'
import { ALL_NAV_ITEMS } from '@/lib/tools'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'
import { Kbd } from '@/components/ui/Surface'

interface Command {
  id: string
  label: string
  hint?: string
  group: 'Go to' | 'Actions'
  icon: LucideIcon
  keywords: string
  shortcut?: string
  run: () => void
}

export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen)
  const setOpen = useUi((s) => s.setPaletteOpen)
  const setShortcutsOpen = useUi((s) => s.setShortcutsOpen)
  const update = useSettings((s) => s.update)
  const navigate = useNavigate()
  const t = useT()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const commands = useMemo<Command[]>(() => {
    const nav: Command[] = ALL_NAV_ITEMS.map((item) => ({
      id: `nav:${item.id}`,
      label: t(item.labelKey),
      hint: item.descriptionKey ? t(item.descriptionKey) : undefined,
      group: 'Go to',
      icon: item.icon,
      keywords: `${item.id} ${item.descriptionKey ? t(item.descriptionKey) : ''}`,
      shortcut: item.shortcut ? `Ctrl+${item.shortcut}` : undefined,
      run: () => navigate(item.path)
    }))
    const actions: Command[] = [
      { id: 'theme:dark', label: 'Switch to dark theme', group: 'Actions', icon: Moon, keywords: 'theme appearance night', run: () => void update({ theme: 'dark' }) },
      { id: 'theme:light', label: 'Switch to light theme', group: 'Actions', icon: Sun, keywords: 'theme appearance day', run: () => void update({ theme: 'light' }) },
      { id: 'theme:system', label: 'Use system theme', group: 'Actions', icon: Monitor, keywords: 'theme appearance auto windows', run: () => void update({ theme: 'system' }) },
      { id: 'shortcuts', label: 'Show keyboard shortcuts', group: 'Actions', icon: Keyboard, keywords: 'keys help hotkeys', shortcut: 'F1', run: () => setShortcutsOpen(true) },
      { id: 'merge', label: 'Merge PDF files', group: 'Actions', icon: ALL_NAV_ITEMS[2].icon, keywords: 'pdf combine join', run: () => navigate('/pdf?tab=merge') },
      { id: 'split', label: 'Split a PDF', group: 'Actions', icon: ALL_NAV_ITEMS[2].icon, keywords: 'pdf pages separate', run: () => navigate('/pdf?tab=split') },
      { id: 'zip', label: 'Create a ZIP archive', group: 'Actions', icon: ALL_NAV_ITEMS[4].icon, keywords: 'compress archive zip folder', run: () => navigate('/compression') },
      { id: 'unzip', label: 'Extract a ZIP archive', group: 'Actions', icon: ALL_NAV_ITEMS[4].icon, keywords: 'unzip extract open archive', run: () => navigate('/compression?tab=extract') }
    ]
    return [...nav, ...actions]
  }, [navigate, setShortcutsOpen, t, update])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return commands
    const terms = q.split(/\s+/)
    return commands.filter((c) => {
      const hay = `${c.label} ${c.keywords}`.toLowerCase()
      return terms.every((term) => hay.includes(term))
    })
  }, [commands, query])

  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
      window.setTimeout(() => input.current?.focus(), 20)
    }
  }, [open])

  useEffect(() => setActive(0), [query])

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const run = (command: Command | undefined) => {
    if (!command) return
    // Release focus from the palette input so global shortcuts work immediately.
    input.current?.blur()
    setOpen(false)
    command.run()
  }

  let lastGroup = ''

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[130] flex justify-center px-6 pt-[12vh]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
        >
          <div className="absolute inset-0 bg-[var(--ff-overlay)]" onMouseDown={() => setOpen(false)} />
          <motion.div
            role="dialog"
            aria-label="Command palette"
            initial={{ opacity: 0, y: -6, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
            className="relative flex h-fit max-h-[440px] w-full max-w-[560px] flex-col overflow-hidden rounded-2xl border border-line-strong bg-raised shadow-pop"
          >
            <div className="flex items-center gap-2.5 border-b border-line px-4">
              <Search size={16} className="text-subtle" />
              <input
                ref={input}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type a tool or action…"
                aria-label="Search commands"
                className="h-12 flex-1 bg-transparent text-[14px] text-fg outline-none placeholder:text-subtle"
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    setActive((a) => Math.min(filtered.length - 1, a + 1))
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    setActive((a) => Math.max(0, a - 1))
                  } else if (e.key === 'Enter') {
                    e.preventDefault()
                    run(filtered[active])
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    setOpen(false)
                  }
                }}
              />
              <Kbd>Esc</Kbd>
            </div>
            <div ref={listRef} role="listbox" className="overflow-y-auto p-1.5">
              {filtered.length === 0 && <p className="px-3 py-8 text-center text-[13px] text-subtle">No matching tools or actions</p>}
              {filtered.map((command, index) => {
                const header = command.group !== lastGroup ? command.group : null
                lastGroup = command.group
                const Icon = command.icon
                return (
                  <div key={command.id}>
                    {header && <p className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-subtle">{header}</p>}
                    <div
                      role="option"
                      data-index={index}
                      aria-selected={index === active}
                      onMouseMove={() => setActive(index)}
                      onClick={() => run(command)}
                      className={cn('flex items-center gap-3 rounded-lg px-2.5 py-2', index === active ? 'bg-hover' : '')}
                    >
                      <div className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line', index === active ? 'bg-accent-soft text-accent-text' : 'bg-sunken text-muted')}>
                        <Icon size={14} strokeWidth={1.8} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] text-fg">{command.label}</p>
                        {command.hint && <p className="truncate text-xs text-subtle">{command.hint}</p>}
                      </div>
                      {command.shortcut && <span className="text-[11px] text-subtle">{command.shortcut}</span>}
                      {index === active && <CornerDownLeft size={13} className="text-subtle" />}
                    </div>
                  </div>
                )
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  )
}

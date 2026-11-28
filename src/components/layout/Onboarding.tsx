import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, FolderOpen, History, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import type { Settings } from '@shared/types'
import { cn } from '@/lib/cn'
import { api } from '@/lib/api'
import { useT } from '@/i18n'
import { TOOLS } from '@/lib/tools'
import type { ForgeLine } from '@/lib/forge'
import { useSettings } from '@/stores/settings'
import { Button } from '@/components/ui/Button'
import { Kbd } from '@/components/ui/Surface'
import { Switch } from '@/components/ui/Controls'
import { TransformTag } from '@/components/ui/TransformTag'
import { ForgeCanvas } from '@/components/brand/ForgeCanvas'

/**
 * First run: four short screens, full window, next to the halftone FileForge sheet.
 * Welcome, what stays on this PC, two settings, and a first task to start with.
 * Escape or "Skip setup" closes it at any point; About can show it again.
 */

const STEPS = [
  { id: 'welcome', label: 'Welcome' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'setup', label: 'Setup' },
  { id: 'start', label: 'Start' }
] as const

const SHEET_LINES: readonly ForgeLine[] = [
  ['report.docx', 'pdf'],
  ['IMG_2041.png', 'webp'],
  ['holiday/', 'zip'],
  ['clip.mov', 'mp4'],
  ['sales.csv', 'xlsx'],
  ['notes.md', 'html']
]

/** What each tool does to a file, in the app's before → after form. */
const EXAMPLES: Record<(typeof TOOLS)[number]['id'], [string, string]> = {
  converter: ['PNG', 'WEBP'],
  pdf: ['3 PDF', '1 PDF'],
  images: ['4.2 MB', '1.1 MB'],
  compression: ['12 files', 'ZIP'],
  renamer: ['IMG_2041', 'Trip-001'],
  duplicates: ['2 copies', 'Recycle Bin'],
  organizer: ['Downloads', 'by type']
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'
const EASE = [0.22, 1, 0.36, 1] as const

export function Onboarding() {
  const settings = useSettings((s) => s.settings)
  const open = settings ? !settings.onboardingCompleted : false
  return createPortal(<AnimatePresence>{open && settings && <FirstRun key="first-run" settings={settings} />}</AnimatePresence>, document.body)
}

function FirstRun({ settings }: { settings: Settings }) {
  const update = useSettings((s) => s.update)
  const navigate = useNavigate()
  const titleId = useId()
  const root = useRef<HTMLDivElement>(null)
  const [step, setStep] = useState(0)
  const [outputDir, setOutputDir] = useState<string | null>(settings.defaultOutputDir ?? null)
  const current = STEPS[step].id
  const last = step === STEPS.length - 1

  const finish = (path = '/') => {
    navigate(path)
    void update({ onboardingCompleted: true, defaultOutputDir: outputDir })
  }

  // Focus follows the step so Enter always continues; Escape skips; Tab stays inside.
  useEffect(() => {
    const timer = window.setTimeout(() => root.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(), 40)
    return () => window.clearTimeout(timer)
  }, [step])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        finish()
      }
      if (e.key === 'Tab' && root.current) {
        const items = Array.from(root.current.querySelectorAll<HTMLElement>(FOCUSABLE))
        if (items.length === 0) return
        const first = items[0]
        const end = items[items.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          end.focus()
        } else if (!e.shiftKey && document.activeElement === end) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  return (
    <motion.div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-[150] flex flex-col bg-window"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3, ease: EASE }}
    >
      {/* Same height as the app's title bar, so the window buttons sit where they always do. */}
      <header className="drag-region flex h-11 shrink-0 items-center gap-6 pr-36 pl-4">
        <div className="flex w-56 items-center gap-2.5">
          <img src="/logo.svg" alt="" width={20} height={20} draggable={false} />
          <span className="font-display text-sm font-medium text-fg">FileForge</span>
        </div>
        <ol className="flex flex-1 items-center justify-center gap-1" aria-label="Setup steps">
          {STEPS.map((s, i) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => setStep(i)}
                aria-current={i === step ? 'step' : undefined}
                className={cn(
                  'no-drag flex h-7 items-center gap-2 rounded-md px-2.5 text-xs transition-colors duration-150',
                  i === step ? 'bg-active text-fg' : 'text-subtle hover:bg-hover hover:text-fg'
                )}
              >
                <span className="font-mono tabular">{i + 1}</span>
                {s.label}
              </button>
            </li>
          ))}
        </ol>
        <div className="w-56" />
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto rounded-tl-xl border-t border-l border-line bg-surface">
        <div className="mx-auto grid min-h-full w-full max-w-[1240px] grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-16 px-16 py-12">
          <AnimatePresence mode="wait" initial={false}>
            <motion.section
              key={current}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.3, ease: EASE }}
              className="max-w-[480px]"
            >
              {current === 'welcome' && <Welcome titleId={titleId} />}
              {current === 'privacy' && <Privacy titleId={titleId} settings={settings} />}
              {current === 'setup' && <Setup titleId={titleId} settings={settings} outputDir={outputDir} setOutputDir={setOutputDir} />}
              {current === 'start' && <Start titleId={titleId} onOpen={finish} />}
            </motion.section>
          </AnimatePresence>
          <ForgeCanvas lines={SHEET_LINES} maxWidth={520} label="The FileForge sheet printed in dots, with file names turning into their results, such as report.docx into PDF" />
        </div>
      </div>

      <footer className="flex h-16 shrink-0 items-center justify-between border-t border-line bg-surface px-8">
        <p className="sr-only" aria-live="polite">
          Step {step + 1} of {STEPS.length}: {STEPS[step].label}
        </p>
        <span />
        <div className="flex items-center gap-2">
          {step === 0 ? (
            <Button variant="ghost" size="lg" onClick={() => finish()}>
              Skip setup
            </Button>
          ) : (
            <Button variant="ghost" size="lg" onClick={() => setStep(step - 1)}>
              Back
            </Button>
          )}
          {last ? (
            <Button variant="primary" size="lg" onClick={() => finish()} data-autofocus>
              Open FileForge
            </Button>
          ) : (
            <Button variant="primary" size="lg" iconRight={ArrowRight} onClick={() => setStep(step + 1)} data-autofocus>
              {step === 0 ? 'Set up FileForge' : 'Continue'}
            </Button>
          )}
        </div>
      </footer>
    </motion.div>
  )
}

function Title({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h1 id={id} className="font-display text-[44px] leading-[1.06] font-medium tracking-[-0.02em] text-balance text-fg">
      {children}
    </h1>
  )
}

function Lead({ children }: { children: ReactNode }) {
  return <p className="mt-4 text-[15px] leading-6 text-muted">{children}</p>
}

function Welcome({ titleId }: { titleId: string }) {
  return (
    <>
      <Title id={titleId}>Your files, forged on this PC</Title>
      <Lead>Convert, compress, merge PDFs, rename, find duplicates and tidy folders. Seven tools in one app that works offline, with no account.</Lead>
      <p className="mt-8 font-mono text-xs text-subtle">Free and open source · MIT license</p>
    </>
  )
}

function Privacy({ titleId, settings }: { titleId: string; settings: Settings }) {
  const update = useSettings((s) => s.update)
  return (
    <>
      <Title id={titleId}>Nothing leaves this PC</Title>
      <Lead>FileForge reads and writes files on your own disks. Your files are never uploaded and the tools work without an internet connection.</Lead>
      <dl className="mt-8 grid grid-cols-4 gap-4">
        {['servers', 'accounts', 'ads', 'trackers'].map((what) => (
          <div key={what}>
            <dt className="ff-dotted font-display text-[80px] leading-none font-semibold">0</dt>
            <dd className="mt-2 text-[13px] text-muted">{what}</dd>
          </div>
        ))}
      </dl>
      <ul className="mt-8 flex flex-col border-t border-line">
        {[
          { icon: ShieldCheck, text: 'Existing files are never overwritten' },
          { icon: Trash2, text: 'Deletions go to the Recycle Bin, after you confirm' },
          { icon: History, text: 'Settings and history stay in your user profile' }
        ].map(({ icon: Icon, text }) => (
          <li key={text} className="flex h-11 items-center gap-3 border-b border-line text-[13px] text-fg">
            <Icon size={16} strokeWidth={1.5} className="shrink-0 text-muted" />
            {text}
          </li>
        ))}
      </ul>
      <div className="mt-6 flex items-start gap-3">
        <RefreshCw size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-muted" />
        <div className="flex-1">
          <Switch
            checked={settings.updates.checkOnStartup}
            onChange={(checkOnStartup) => void update({ updates: { checkOnStartup } })}
            label="Check GitHub for a new version at startup"
            description="The only connection FileForge makes. A new version installs only when you click Install."
          />
        </div>
      </div>
    </>
  )
}

function Setup({
  titleId,
  settings,
  outputDir,
  setOutputDir
}: {
  titleId: string
  settings: Settings
  outputDir: string | null
  setOutputDir: (dir: string | null) => void
}) {
  const update = useSettings((s) => s.update)
  const t = useT()
  const themes = [
    { value: 'dark', label: t('theme.dark') },
    { value: 'light', label: t('theme.light') },
    { value: 'system', label: t('theme.system') }
  ] as const
  return (
    <>
      <Title id={titleId}>Make it yours</Title>
      <Lead>Two choices to start with. Both can be changed later in Settings.</Lead>

      <p className="mt-8 mb-3 text-[13px] font-medium text-fg" id={`${titleId}-theme`}>
        Theme
      </p>
      <div role="radiogroup" aria-labelledby={`${titleId}-theme`} className="grid grid-cols-3 gap-3">
        {themes.map((option) => {
          const selected = settings.theme === option.value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => void update({ theme: option.value })}
              className={cn(
                'flex flex-col gap-2 rounded-xl border p-2 text-left transition-[border-color,background-color] duration-150',
                selected ? 'border-accent bg-accent-soft' : 'border-line hover:border-line-strong hover:bg-hover'
              )}
            >
              <ThemePreview variant={option.value} />
              <span className={cn('px-1 pb-0.5 text-[13px]', selected ? 'font-medium text-fg' : 'text-muted')}>{option.label}</span>
            </button>
          )
        })}
      </div>

      <p className="mt-8 mb-3 text-[13px] font-medium text-fg">Save results to</p>
      <div className="flex items-center gap-2">
        <div className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-sunken px-3 text-[13px]">
          <FolderOpen size={16} strokeWidth={1.5} className="shrink-0 text-muted" />
          <span className={cn('truncate', outputDir ? 'text-fg' : 'text-muted')}>{outputDir ?? 'Next to the original files'}</span>
        </div>
        <Button
          size="lg"
          onClick={async () => {
            const folder = await api.dialog.openFolder({ purpose: 'output', title: 'Default output folder' })
            if (folder) setOutputDir(folder.path)
          }}
        >
          Choose…
        </Button>
        {outputDir && (
          <Button size="lg" variant="ghost" onClick={() => setOutputDir(null)}>
            Reset
          </Button>
        )}
      </div>
    </>
  )
}

/** A miniature of the app window in each theme: title bar, sidebar, two content blocks. */
function ThemePreview({ variant }: { variant: 'dark' | 'light' | 'system' }) {
  const mini = (tone: 'dark' | 'light') => (
    <div className={cn('flex h-full flex-1 flex-col', tone === 'dark' ? 'bg-[#0f1013]' : 'bg-[#eef0f3]')}>
      <div className="h-2.5" />
      <div className="flex min-h-0 flex-1">
        <div className="flex w-1/4 flex-col gap-1 px-1.5 pt-1">
          <span className={cn('h-1 rounded-full', tone === 'dark' ? 'bg-white/25' : 'bg-black/20')} />
          <span className={cn('h-1 rounded-full', tone === 'dark' ? 'bg-white/12' : 'bg-black/10')} />
          <span className={cn('h-1 rounded-full', tone === 'dark' ? 'bg-white/12' : 'bg-black/10')} />
        </div>
        <div className={cn('flex flex-1 flex-col gap-1.5 rounded-tl-md p-2', tone === 'dark' ? 'bg-[#17181c]' : 'bg-[#fbfbfc]')}>
          <span className={cn('h-1.5 w-2/3 rounded-full', tone === 'dark' ? 'bg-white/30' : 'bg-black/25')} />
          <span className="h-1.5 w-1/3 rounded-full bg-[#5aa9ff]" />
          <span className={cn('mt-auto h-4 rounded-sm', tone === 'dark' ? 'bg-white/8' : 'bg-black/6')} />
        </div>
      </div>
    </div>
  )
  return (
    <div className="flex h-20 overflow-hidden rounded-lg border border-line" aria-hidden="true">
      {variant === 'system' ? (
        <>
          {mini('light')}
          {mini('dark')}
        </>
      ) : (
        mini(variant)
      )}
    </div>
  )
}

function Start({ titleId, onOpen }: { titleId: string; onOpen: (path?: string) => void }) {
  const t = useT()
  return (
    <>
      <Title id={titleId}>Where to start</Title>
      <Lead>Pick a task to open its tool, or go to the home screen. Each tool is one shortcut away.</Lead>
      <ul className="mt-8 flex flex-col border-t border-line">
        {TOOLS.map((tool) => {
          const Icon = tool.icon
          const [from, to] = EXAMPLES[tool.id]
          return (
            <li key={tool.id} className="border-b border-line">
              <button
                type="button"
                onClick={() => onOpen(tool.path)}
                className="group flex h-11 w-full items-center gap-3 rounded-md px-2 text-left transition-colors duration-150 hover:bg-hover"
              >
                <Icon size={16} strokeWidth={1.5} className="shrink-0 text-muted group-hover:text-fg" />
                <span className="w-36 shrink-0 truncate text-[13px] text-fg">{t(tool.labelKey)}</span>
                <TransformTag from={from} to={to} className="min-w-0 flex-1" />
                {tool.shortcut && (
                  <span className="flex shrink-0 items-center gap-0.5" aria-label={`Shortcut Ctrl+${tool.shortcut}`}>
                    <Kbd>Ctrl</Kbd>
                    <Kbd>{tool.shortcut}</Kbd>
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
      <p className="mt-6 flex items-center gap-2 text-[13px] text-muted">
        <span className="flex items-center gap-0.5">
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd>
        </span>
        searches every tool and action, from anywhere
      </p>
    </>
  )
}

import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, CloudOff, EyeOff, FolderOpen, HardDrive, ShieldCheck, UserX } from 'lucide-react'
import { cn } from '@/lib/cn'
import { api } from '@/lib/api'
import { useT } from '@/i18n'
import { TOOLS } from '@/lib/tools'
import { useSettings } from '@/stores/settings'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { Segmented } from '@/components/ui/Controls'

const STEPS = ['welcome', 'privacy', 'setup'] as const

export function Onboarding() {
  const settings = useSettings((s) => s.settings)
  const update = useSettings((s) => s.update)
  const t = useT()
  const [step, setStep] = useState(0)
  const [outputDir, setOutputDir] = useState<string | null>(settings?.defaultOutputDir ?? null)

  if (!settings) return null
  const open = !settings.onboardingCompleted
  const finish = () => void update({ onboardingCompleted: true, defaultOutputDir: outputDir })
  const current = STEPS[step]

  return (
    <Dialog
      open={open}
      onClose={finish}
      width={600}
      title={current === 'welcome' ? 'Welcome to FileForge' : current === 'privacy' ? 'Private by design' : 'Make it yours'}
      description={
        current === 'welcome'
          ? 'Seven everyday file tools in one place. Here is what you can do.'
          : current === 'privacy'
            ? 'FileForge processes everything on this PC.'
            : 'You can change these at any time in Settings.'
      }
      footer={
        <div className="flex w-full items-center justify-between">
          <div className="flex gap-1.5" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
            {STEPS.map((s, i) => (
              <span key={s} className={cn('h-1.5 rounded-full transition-[background-color,color,box-shadow,transform,opacity]', i === step ? 'w-5 bg-accent' : 'w-1.5 bg-line-strong')} />
            ))}
          </div>
          <div className="flex gap-2">
            {step > 0 ? (
              <Button variant="ghost" onClick={() => setStep(step - 1)}>
                Back
              </Button>
            ) : (
              <Button variant="ghost" onClick={finish}>
                Skip
              </Button>
            )}
            {step < STEPS.length - 1 ? (
              <Button variant="primary" iconRight={ArrowRight} onClick={() => setStep(step + 1)} data-autofocus>
                Continue
              </Button>
            ) : (
              <Button variant="primary" onClick={finish}>
                Get started
              </Button>
            )}
          </div>
        </div>
      }
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={current} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.16 }}>
          {current === 'welcome' && (
            <div className="grid grid-cols-2 gap-2">
              {TOOLS.map((tool) => {
                const Icon = tool.icon
                return (
                  <div key={tool.id} className="flex gap-3 rounded-lg border border-line bg-surface p-3">
                    <Icon size={16} className="mt-0.5 shrink-0 text-muted" />
                    <div>
                      <p className="text-[13px] font-medium text-fg">{t(tool.labelKey)}</p>
                      <p className="mt-0.5 text-xs leading-snug text-subtle">{t(tool.descriptionKey)}</p>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
          {current === 'privacy' && (
            <ul className="flex flex-col gap-2">
              {[
                { icon: CloudOff, title: 'No uploads', text: 'Files are read and written on your disks only. No internet connection is needed.' },
                { icon: UserX, title: 'No account, no ads', text: 'Nothing to sign up for. FileForge is free and open source under the MIT license.' },
                { icon: EyeOff, title: 'No telemetry', text: 'FileForge does not collect usage data or send anything anywhere.' },
                { icon: HardDrive, title: 'Local history', text: 'Settings and history are stored in your user profile and can be cleared at any time.' },
                { icon: ShieldCheck, title: 'Safe by default', text: 'Existing files are never overwritten, and deletions go to the Recycle Bin after you confirm.' }
              ].map(({ icon: Icon, title, text }) => (
                <li key={title} className="flex gap-3 rounded-lg border border-line bg-surface p-3">
                  <Icon size={16} className="mt-0.5 shrink-0 text-success" />
                  <div>
                    <p className="text-[13px] font-medium text-fg">{title}</p>
                    <p className="mt-0.5 text-xs text-subtle">{text}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {current === 'setup' && (
            <div className="flex flex-col gap-5">
              <div>
                <p className="mb-2 text-xs font-medium text-muted">Theme</p>
                <Segmented
                  value={settings.theme}
                  onChange={(theme) => void update({ theme })}
                  options={[
                    { value: 'dark', label: t('theme.dark') },
                    { value: 'light', label: t('theme.light') },
                    { value: 'system', label: t('theme.system') }
                  ]}
                />
              </div>
              <div>
                <p className="mb-2 text-xs font-medium text-muted">Where should results be saved by default?</p>
                <div className="flex items-center gap-2">
                  <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-sunken px-2.5 text-[13px]">
                    <FolderOpen size={14} className="shrink-0 text-subtle" />
                    <span className={cn('truncate', outputDir ? 'text-fg' : 'text-muted')}>{outputDir ?? 'Next to the original files'}</span>
                  </div>
                  <Button
                    onClick={async () => {
                      const folder = await api.dialog.openFolder({ purpose: 'output', title: 'Default output folder' })
                      if (folder) setOutputDir(folder.path)
                    }}
                  >
                    Choose…
                  </Button>
                  {outputDir && (
                    <Button variant="ghost" onClick={() => setOutputDir(null)}>
                      Reset
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </Dialog>
  )
}

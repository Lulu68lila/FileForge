import type { ReactNode } from 'react'
import { Bell, Cpu, Download, FolderOpen, Globe, RotateCcwClock as HistoryIcon, Info, Palette, RotateCcw, Settings as SettingsIcon, Trash } from 'lucide-react'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { api, errorMessage } from '@/lib/api'
import { useT, LANGUAGES } from '@/i18n'
import { useSettings, useAppSettings } from '@/stores/settings'
import { useHistory } from '@/stores/ui'
import { useUpdates } from '@/stores/updates'
import type { UpdateStatus } from '@shared/types'
import { confirm } from '@/stores/confirm'
import { toast } from '@/stores/toasts'
import { Card, PageHeader } from '@/components/ui/Surface'
import { Button } from '@/components/ui/Button'
import { NumberInput, Segmented, Select, Slider, Switch } from '@/components/ui/Controls'
import type { LucideIcon } from 'lucide-react'

function Section({ icon: Icon, title, description, children }: { icon: LucideIcon; title: string; description?: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
      <div className="pt-1">
        <div className="flex items-center gap-2">
          <Icon size={15} className="text-muted" />
          <h2 className="text-[13px] font-medium text-fg">{title}</h2>
        </div>
        {description && <p className="mt-1 text-xs leading-relaxed text-subtle">{description}</p>}
      </div>
      <Card padded={false} className="divide-y divide-line">
        {children}
      </Card>
    </section>
  )
}

function Row({ label, description, children }: { label: ReactNode; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 px-4 py-3.5">
      <div className="min-w-0">
        <div className="text-[13px] text-fg">{label}</div>
        {description && <div className="mt-0.5 text-xs text-subtle">{description}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  )
}

function updateDescription(update: UpdateStatus | null): string {
  if (!update) return ''
  switch (update.state) {
    case 'checking':
      return 'Checking GitHub for a newer version'
    case 'up-to-date':
      return 'FileForge is up to date'
    case 'available':
      return `Version ${update.version} is available`
    case 'downloading':
      return `Downloading ${update.version} · ${Math.round((update.progress ?? 0) * 100)}%`
    case 'installing':
      return 'Opening the installer'
    case 'error':
      return update.error ?? 'The check failed'
    case 'unsupported':
      return 'Only the installed app can update itself'
    default:
      return 'Not checked yet'
  }
}

export default function SettingsPage() {
  const t = useT()
  const settings = useAppSettings()
  const appInfo = useSettings((s) => s.appInfo)
  const update = useSettings((s) => s.update)
  const reset = useSettings((s) => s.reset)
  const historyCount = useHistory((s) => s.entries.length)
  const updateStatus = useUpdates((s) => s.status)
  const checkUpdates = useUpdates((s) => s.check)
  const installUpdate = useUpdates((s) => s.install)

  const save = (patch: Parameters<typeof update>[0]) => update(patch).catch((error) => toast.error('Could not save setting', errorMessage(error)))

  const chooseOutput = async () => {
    try {
      const folder = await api.dialog.openFolder({ purpose: 'output', title: 'Default output folder' })
      if (folder) await save({ defaultOutputDir: folder.path })
    } catch (error) {
      toast.error('Could not select folder', errorMessage(error))
    }
  }

  return (
    <div>
      <PageHeader icon={SettingsIcon} title={t('nav.settings')} description={t('tool.settings.description')} />
      <div className="flex flex-col gap-8">
        <Section icon={Palette} title="Appearance" description="FileForge follows Windows 11 conventions. Changes apply instantly.">
          <Row label="Theme">
            <Segmented
              value={settings.theme}
              onChange={(theme) => void save({ theme })}
              ariaLabel="Theme"
              options={[
                { value: 'dark', label: t('theme.dark') },
                { value: 'light', label: t('theme.light') },
                { value: 'system', label: t('theme.system') }
              ]}
            />
          </Row>
          <Row
            label="Window material"
            description={appInfo?.supportsMica ? 'Mica lets your desktop colour subtly tint the window.' : 'Mica requires Windows 11. A solid background is used.'}
          >
            <Segmented
              value={settings.windowMaterial}
              onChange={(windowMaterial) => void save({ windowMaterial })}
              ariaLabel="Window material"
              options={[
                { value: 'mica', label: 'Mica', disabled: !appInfo?.supportsMica },
                { value: 'solid', label: 'Solid' }
              ]}
            />
          </Row>
          <Row label="Reduce motion" description="Turn off animations and transitions">
            <Switch checked={settings.reduceMotion} onChange={(reduceMotion) => void save({ reduceMotion })} />
          </Row>
        </Section>

        <Section icon={Globe} title="Language" description="English is available today. The interface is built to accept community translations.">
          <Row label="Display language">
            <div className="w-44">
              <Select value={settings.language} onChange={(language) => void save({ language })} options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))} ariaLabel="Language" />
            </div>
          </Row>
        </Section>

        <Section icon={FolderOpen} title="Files and folders" description="Where results go when you don't pick a folder for a specific task">
          <Row label="Default output folder" description={settings.defaultOutputDir ?? 'Results are saved next to the original files.'}>
            {settings.defaultOutputDir && (
              <Button variant="ghost" onClick={() => void save({ defaultOutputDir: null })}>
                Use source folder
              </Button>
            )}
            <Button onClick={() => void chooseOutput()}>Choose…</Button>
          </Row>
          <Row label="Remember last-used folders" description="File pickers open where you last were">
            <Switch checked={settings.rememberLastFolders} onChange={(rememberLastFolders) => void save({ rememberLastFolders })} />
          </Row>
        </Section>

        <Section icon={Cpu} title="Processing" description="Defaults used by every tool. Existing files are never overwritten.">
          <Row label="When an output file already exists">
            <Segmented
              value={settings.processing.conflictPolicy}
              onChange={(conflictPolicy) => void save({ processing: { conflictPolicy } })}
              ariaLabel="Conflict policy"
              options={[
                { value: 'rename', label: 'Keep both (add number)' },
                { value: 'skip', label: 'Skip the file' }
              ]}
            />
          </Row>
          <Row label="Default image quality" description="Used by the converter and image tools for lossy formats">
            <div className="flex w-56 items-center gap-3">
              <Slider min={1} max={100} value={settings.processing.defaultQuality} onChange={(defaultQuality) => void save({ processing: { defaultQuality } })} ariaLabel="Default image quality" />
              <span className="w-8 text-right text-xs text-muted tabular">{settings.processing.defaultQuality}</span>
            </div>
          </Row>
          <Row label="Keep image metadata by default" description="EXIF data such as camera model, date and GPS location">
            <Switch checked={settings.processing.keepMetadata} onChange={(keepMetadata) => void save({ processing: { keepMetadata } })} />
          </Row>
          <Row label="Files processed in parallel" description="Higher is faster on powerful PCs but uses more memory">
            <div className="w-24">
              <NumberInput value={settings.processing.concurrency} min={1} max={8} onChange={(v) => v && void save({ processing: { concurrency: v } })} />
            </div>
          </Row>
          <Row label="Open the output folder when a task finishes">
            <Switch checked={settings.processing.openOutputWhenDone} onChange={(openOutputWhenDone) => void save({ processing: { openOutputWhenDone } })} />
          </Row>
        </Section>

        <Section icon={Download} title="Updates" description="New versions are published on GitHub. Only this check uses the internet; your files never leave the PC.">
          <Row label="Check for updates when FileForge starts" description="Only checks. You decide when to install; the installer opens normally and keeps your settings and history">
            <Switch checked={settings.updates.checkOnStartup} onChange={(checkOnStartup) => void save({ updates: { checkOnStartup } })} />
          </Row>
          <Row label="Update status" description={updateDescription(updateStatus)}>
            {updateStatus?.state === 'available' ? (
              <Button variant="primary" onClick={() => void installUpdate()}>
                Install {updateStatus.version}
              </Button>
            ) : (
              <Button loading={updateStatus?.state === 'checking'} disabled={!appInfo?.isPackaged || updateStatus?.state === 'downloading'} onClick={() => void checkUpdates()}>
                Check now
              </Button>
            )}
          </Row>
          <Row label="Installed version" description={appInfo?.isPackaged ? undefined : 'Development build: updates are only applied to the installed app'}>
            <span className="font-mono text-[13px] text-muted tabular">{appInfo?.version}</span>
          </Row>
        </Section>

        <Section icon={Bell} title="Notifications">
          <Row label="In-app notifications" description="Small messages in the corner when tasks finish">
            <Switch checked={settings.notifications.inApp} onChange={(inApp) => void save({ notifications: { inApp } })} />
          </Row>
          <Row label="Windows notifications" description="Only when FileForge is in the background">
            <Switch checked={settings.notifications.system} onChange={(system) => void save({ notifications: { system } })} />
          </Row>
        </Section>

        <Section icon={HistoryIcon} title="History" description="Stored only on this PC, in your user profile">
          <Row label="Keep a history of operations" description="Required to undo renames and organizations after restarting">
            <Switch checked={settings.history.enabled} onChange={(enabled) => void save({ history: { enabled } })} />
          </Row>
          <Row label="Maximum entries">
            <div className="w-32">
              <Select
                value={String(settings.history.maxEntries)}
                onChange={(v) => void save({ history: { maxEntries: Number(v) } })}
                options={['100', '250', '500', '1000', '2500', '5000'].map((v) => ({ value: v, label: Number(v).toLocaleString() }))}
                ariaLabel="Maximum history entries"
              />
            </div>
          </Row>
          <Row label="Clear history" description={`${historyCount.toLocaleString()} entr${historyCount === 1 ? 'y' : 'ies'} stored.`}>
            <Button
              variant="secondary"
              icon={Trash}
              disabled={historyCount === 0}
              onClick={async () => {
                if (await confirm({ title: 'Clear all history?', description: 'Your files are not affected.', confirmLabel: 'Clear history', tone: 'danger' })) {
                  await api.history.clear()
                  toast.success('History cleared')
                }
              }}
            >
              Clear
            </Button>
          </Row>
        </Section>

        <Section icon={Info} title="Application">
          <Row label="Version" description={appInfo ? `Electron ${appInfo.electron} · Chromium ${appInfo.chrome} · Node ${appInfo.node}` : undefined}>
            <span className="text-[13px] text-muted tabular">{appInfo?.version}</span>
          </Row>
          <Row label="Settings and history location" description={appInfo?.userDataPath}>
            <span />
          </Row>
          <Row label="Reset all settings" description="Restores defaults. History and files are not affected.">
            <Button
              variant="secondary"
              icon={RotateCcw}
              onClick={async () => {
                if (await confirm({ title: 'Reset all settings?', description: `Theme, folders and processing preferences go back to their defaults (theme: ${DEFAULT_SETTINGS.theme}).`, confirmLabel: 'Reset settings', tone: 'danger' })) {
                  await reset()
                  toast.success('Settings reset to defaults')
                }
              }}
            >
              Reset
            </Button>
          </Row>
        </Section>
      </div>
    </div>
  )
}

import { CloudOff, ExternalLink, EyeOff, Info, Scale, ShieldCheck } from 'lucide-react'
import { api } from '@/lib/api'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader, KeyValue, PageHeader } from '@/components/ui/Surface'

const LIBRARIES: [string, string, string][] = [
  ['Electron', 'Desktop runtime', 'MIT'],
  ['React', 'User interface', 'MIT'],
  ['sharp / libvips', 'Image processing', 'Apache-2.0 / LGPL-3.0'],
  ['pdf-lib', 'PDF editing', 'MIT'],
  ['PDF.js', 'PDF rendering', 'Apache-2.0'],
  ['yazl / yauzl', 'ZIP archives', 'MIT'],
  ['zod', 'Input validation', 'MIT'],
  ['Zustand', 'State management', 'MIT'],
  ['Framer Motion', 'Animation', 'MIT'],
  ['Lucide', 'Icons', 'ISC'],
  ['Tailwind CSS', 'Styling', 'MIT']
]

export default function AboutPage() {
  const appInfo = useSettings((s) => s.appInfo)
  const setShortcutsOpen = useUi((s) => s.setShortcutsOpen)
  const update = useSettings((s) => s.update)
  return (
    <div>
      <PageHeader icon={Info} title="About FileForge" description="Free, open-source and local-first file tools for Windows" />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-5">
          <Card className="flex items-center gap-5 p-6">
            <img src="/logo.svg" alt="" width={64} height={64} />
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-[22px] font-medium text-fg">FileForge</h2>
              <p className="text-[13px] text-muted">Version {appInfo?.version ?? '—'} · MIT License</p>
              <p className="mt-2 text-[13px] text-muted">Convert, compress, merge, split, rename, de-duplicate and organize files — all in one app that never uploads anything.</p>
              <p className="mt-2 text-xs text-subtle">Created by Lulu68lila · Assisted by Claude</p>
            </div>
          </Card>
          <Card>
            <CardHeader title="Privacy" icon={ShieldCheck} description="What FileForge does and does not do" />
            <ul className="flex flex-col gap-3 text-[13px]">
              <li className="flex gap-3">
                <CloudOff size={16} className="mt-0.5 shrink-0 text-muted" />
                <span className="text-muted">
                  <span className="text-fg">Everything runs locally.</span> FileForge has no servers and works fully offline. Its only connection is the optional update check with GitHub, which you can turn off in Settings.
                </span>
              </li>
              <li className="flex gap-3">
                <EyeOff size={16} className="mt-0.5 shrink-0 text-muted" />
                <span className="text-muted">
                  <span className="text-fg">No telemetry, no account, no ads.</span> Settings and history are plain JSON files in your user profile.
                </span>
              </li>
              <li className="flex gap-3">
                <ShieldCheck size={16} className="mt-0.5 shrink-0 text-muted" />
                <span className="text-muted">
                  <span className="text-fg">Sandboxed interface.</span> The window can only touch files and folders you pick or drop, results never overwrite existing files, and removals go to the Recycle Bin.
                </span>
              </li>
            </ul>
          </Card>
          <Card padded={false}>
            <div className="p-4 pb-1">
              <CardHeader title="Open-source components" icon={Scale} description="FileForge is built on these projects" />
            </div>
            <table className="w-full text-[13px]">
              <tbody className="divide-y divide-line border-t border-line">
                {LIBRARIES.map(([name, role, license]) => (
                  <tr key={name}>
                    <td className="px-4 py-2 text-fg">{name}</td>
                    <td className="px-4 py-2 text-muted">{role}</td>
                    <td className="px-4 py-2 text-right text-xs text-subtle">{license}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader title="System" icon={Info} />
            <KeyValue
              rows={[
                ['Version', appInfo?.version ?? '—'],
                ['Electron', appInfo?.electron ?? '—'],
                ['Chromium', appInfo?.chrome ?? '—'],
                ['Node.js', appInfo?.node ?? '—'],
                ['Windows', appInfo?.osRelease ?? '—'],
                ['Architecture', appInfo?.arch ?? '—'],
                ['Build', appInfo?.isPackaged ? 'Release' : 'Development']
              ]}
            />
          </Card>
          <Card>
            <CardHeader title="Links" icon={ExternalLink} description="Opens in your browser" />
            <div className="flex flex-col gap-2">
              <Button variant="secondary" iconRight={ExternalLink} onClick={() => void api.app.openExternal('github')} className="justify-between">
                Source code
              </Button>
              <Button variant="secondary" iconRight={ExternalLink} onClick={() => void api.app.openExternal('issues')} className="justify-between">
                Report an issue
              </Button>
              <Button variant="secondary" iconRight={ExternalLink} onClick={() => void api.app.openExternal('license')} className="justify-between">
                MIT License
              </Button>
              <Button variant="ghost" onClick={() => setShortcutsOpen(true)}>
                Keyboard shortcuts
              </Button>
              <Button variant="ghost" onClick={() => void update({ onboardingCompleted: false })}>
                Show the welcome screens again
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}

import { Download, LoaderCircle, X } from 'lucide-react'
import { useUpdates } from '@/stores/updates'
import { Button } from '@/components/ui/Button'
import { ProgressBar } from '@/components/ui/Surface'

/**
 * Offers an available update. Nothing is downloaded or installed until the user clicks
 * Install; the installer then opens with its normal window.
 */
export function UpdateBanner() {
  const status = useUpdates((s) => s.status)
  const dismissed = useUpdates((s) => s.dismissed)
  const install = useUpdates((s) => s.install)
  const dismiss = useUpdates((s) => s.dismiss)
  if (!status) return null
  const show =
    (status.state === 'available' && dismissed !== status.version) || status.state === 'downloading' || status.state === 'installing'
  if (!show) return null

  return (
    <div role="status" className="mx-8 mt-5 flex items-center gap-4 rounded-xl border border-line-strong bg-raised px-4 py-3">
      {status.state === 'available' ? (
        <Download size={18} strokeWidth={1.5} className="shrink-0 text-accent-text" />
      ) : (
        <LoaderCircle size={18} className="shrink-0 animate-spin text-muted" />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-fg">
          {status.state === 'available' && `FileForge ${status.version} is available`}
          {status.state === 'downloading' && `Downloading FileForge ${status.version}`}
          {status.state === 'installing' && 'Opening the installer'}
        </p>
        {status.state === 'available' && (
          <p className="text-xs text-muted">
            {status.error ?? `You have ${status.currentVersion}. The installer opens when the download finishes; settings and history are kept`}
          </p>
        )}
        {status.state === 'downloading' && <ProgressBar value={status.progress ?? null} className="mt-2 max-w-sm" />}
      </div>
      {status.state === 'available' && (
        <>
          <Button variant="primary" icon={Download} onClick={() => void install()}>
            Install update
          </Button>
          <button type="button" aria-label="Remind me later" title="Remind me later" onClick={dismiss} className="rounded p-1.5 text-subtle hover:bg-hover hover:text-fg">
            <X size={14} />
          </button>
        </>
      )}
    </div>
  )
}

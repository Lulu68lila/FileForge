import { useState } from 'react'
import { FolderOpen, RotateCcw } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { toast } from '@/stores/toasts'
import { useSettings } from '@/stores/settings'
import { Button, IconButton } from '@/components/ui/Button'
import { Field } from '@/components/ui/Controls'

/** Output folder state initialised from the default output folder setting. */
export function useOutputDir(): [string | null, (dir: string | null) => void] {
  const defaultDir = useSettings((s) => s.settings?.defaultOutputDir ?? null)
  const [dir, setDir] = useState<string | null | undefined>(undefined)
  return [dir === undefined ? defaultDir : dir, setDir]
}

export function OutputFolderField({
  value,
  onChange,
  allowSource = true,
  sourceLabel = 'Same folder as each source file',
  label = 'Output folder'
}: {
  value: string | null
  onChange: (dir: string | null) => void
  allowSource?: boolean
  sourceLabel?: string
  label?: string
}) {
  const choose = async () => {
    try {
      const folder = await api.dialog.openFolder({ purpose: 'output', title: 'Choose output folder' })
      if (folder) onChange(folder.path)
    } catch (error) {
      toast.error('Could not select folder', errorMessage(error))
    }
  }
  return (
    <Field label={label}>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={choose}
          title={value ?? sourceLabel}
          className="no-drag flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-sunken px-2.5 text-left text-[13px] hover:border-line-strong"
        >
          <FolderOpen size={14} className="shrink-0 text-subtle" />
          <span className={value ? 'truncate text-fg' : 'truncate text-muted'}>{value ?? sourceLabel}</span>
        </button>
        <Button size="md" variant="secondary" onClick={choose}>
          Change
        </Button>
        {allowSource && value && <IconButton icon={RotateCcw} label="Use source folder" onClick={() => onChange(null)} />}
      </div>
    </Field>
  )
}

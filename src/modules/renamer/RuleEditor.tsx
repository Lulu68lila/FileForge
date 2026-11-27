import { ArrowDown, ArrowUp, Trash } from 'lucide-react'
import type { RenameRule } from '@shared/schemas'
import { cn } from '@/lib/cn'
import { IconButton } from '@/components/ui/Button'
import { Checkbox, Field, NumberInput, Segmented, Select, Switch, TextInput } from '@/components/ui/Controls'

export const RULE_LABELS: Record<RenameRule['type'], { label: string; description: string }> = {
  prefix: { label: 'Add prefix', description: 'Text before the name' },
  suffix: { label: 'Add suffix', description: 'Text after the name' },
  replace: { label: 'Replace text', description: 'Find and replace, regex optional' },
  remove: { label: 'Remove characters', description: 'Text, digits, symbols or positions' },
  numbering: { label: 'Numbering', description: '001, 002, 003…' },
  date: { label: 'Add date', description: 'Modified, created or today' },
  case: { label: 'Change case', description: 'lower, UPPER, Title…' },
  pattern: { label: 'Custom pattern', description: '{name}, {n:3}, {date}…' },
  extension: { label: 'Extension', description: 'Change or normalize' }
}

type Patch<T extends RenameRule['type']> = Partial<Extract<RenameRule, { type: T }>>

export function RuleEditor({
  rule,
  index,
  count,
  onChange,
  onMove,
  onRemove
}: {
  rule: RenameRule
  index: number
  count: number
  onChange: (rule: RenameRule) => void
  onMove: (delta: -1 | 1) => void
  onRemove: () => void
}) {
  const set = <T extends RenameRule['type']>(patch: Patch<T>) => onChange({ ...rule, ...patch } as RenameRule)
  return (
    <div className={cn('rounded-lg border bg-surface transition-opacity', rule.enabled ? 'border-line' : 'border-line opacity-60')}>
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="flex h-5 w-5 items-center justify-center rounded bg-hover text-[11px] font-semibold text-muted tabular">{index + 1}</span>
        <span className="flex-1 text-[13px] font-medium text-fg">{RULE_LABELS[rule.type].label}</span>
        <Switch checked={rule.enabled} onChange={(enabled) => set({ enabled })} />
        <div className="flex">
          <IconButton icon={ArrowUp} size="sm" label="Move up" disabled={index === 0} onClick={() => onMove(-1)} />
          <IconButton icon={ArrowDown} size="sm" label="Move down" disabled={index === count - 1} onClick={() => onMove(1)} />
          <IconButton icon={Trash} size="sm" tone="danger" label="Remove rule" onClick={onRemove} />
        </div>
      </div>
      <div className="flex flex-col gap-3 p-3">
        {rule.type === 'prefix' && <TextInput value={rule.text} placeholder="e.g. 2024_" onChange={(e) => set<'prefix'>({ text: e.target.value })} aria-label="Prefix" />}
        {rule.type === 'suffix' && <TextInput value={rule.text} placeholder="e.g. _final" onChange={(e) => set<'suffix'>({ text: e.target.value })} aria-label="Suffix" />}
        {rule.type === 'replace' && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Find">
                <TextInput value={rule.find} onChange={(e) => set<'replace'>({ find: e.target.value })} className={rule.useRegex ? 'font-mono' : undefined} />
              </Field>
              <Field label="Replace with">
                <TextInput value={rule.replace} onChange={(e) => set<'replace'>({ replace: e.target.value })} className={rule.useRegex ? 'font-mono' : undefined} />
              </Field>
            </div>
            <div className="flex gap-4">
              <Checkbox checked={rule.matchCase} onChange={(matchCase) => set<'replace'>({ matchCase })} label={<span className="text-xs text-muted">Match case</span>} />
              <Checkbox checked={rule.useRegex} onChange={(useRegex) => set<'replace'>({ useRegex })} label={<span className="text-xs text-muted">Regular expression</span>} />
            </div>
          </>
        )}
        {rule.type === 'remove' && (
          <>
            <Select
              value={rule.mode}
              onChange={(mode) => set<'remove'>({ mode })}
              ariaLabel="What to remove"
              options={[
                { value: 'text', label: 'Specific text' },
                { value: 'first', label: 'First N characters' },
                { value: 'last', label: 'Last N characters' },
                { value: 'range', label: 'Characters from position to position' },
                { value: 'digits', label: 'All digits' },
                { value: 'symbols', label: 'Symbols and punctuation' },
                { value: 'spaces', label: 'All spaces' }
              ]}
            />
            {rule.mode === 'text' && <TextInput value={rule.text} placeholder="Text to remove" onChange={(e) => set<'remove'>({ text: e.target.value })} aria-label="Text to remove" />}
            {(rule.mode === 'first' || rule.mode === 'last') && (
              <Field label="Number of characters">
                <NumberInput value={rule.count} min={0} max={255} onChange={(v) => set<'remove'>({ count: v ?? 0 })} />
              </Field>
            )}
            {rule.mode === 'range' && (
              <div className="grid grid-cols-2 gap-2">
                <Field label="From position">
                  <NumberInput value={rule.from} min={1} max={255} onChange={(v) => set<'remove'>({ from: v ?? 1 })} />
                </Field>
                <Field label="To position">
                  <NumberInput value={rule.to} min={1} max={255} onChange={(v) => set<'remove'>({ to: v ?? 1 })} />
                </Field>
              </div>
            )}
          </>
        )}
        {rule.type === 'numbering' && (
          <>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Start">
                <NumberInput value={rule.start} min={0} onChange={(v) => set<'numbering'>({ start: v ?? 0 })} />
              </Field>
              <Field label="Step">
                <NumberInput value={rule.step} min={1} onChange={(v) => set<'numbering'>({ step: v ?? 1 })} />
              </Field>
              <Field label="Digits">
                <NumberInput value={rule.padding} min={0} max={12} onChange={(v) => set<'numbering'>({ padding: v ?? 0 })} />
              </Field>
            </div>
            <div className="grid grid-cols-[1fr_80px] gap-x-2 gap-y-1">
              <span className="text-xs font-medium text-muted">Position</span>
              <span className="text-xs font-medium text-muted">Separator</span>
              <Segmented block size="sm" value={rule.position} onChange={(position) => set<'numbering'>({ position })} options={[{ value: 'prefix', label: 'Before' }, { value: 'suffix', label: 'After' }]} />
              <TextInput value={rule.separator} onChange={(e) => set<'numbering'>({ separator: e.target.value })} aria-label="Separator" title="Separator" className="h-7" />
            </div>
          </>
        )}
        {rule.type === 'date' && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Select
                value={rule.source}
                onChange={(source) => set<'date'>({ source })}
                ariaLabel="Date source"
                options={[
                  { value: 'modified', label: 'Date modified' },
                  { value: 'created', label: 'Date created' },
                  { value: 'today', label: "Today's date" }
                ]}
              />
              <Select
                value={rule.format}
                onChange={(format) => set<'date'>({ format })}
                ariaLabel="Date format"
                options={[
                  { value: 'YYYY-MM-DD', label: '2024-05-17' },
                  { value: 'YYYYMMDD', label: '20240517' },
                  { value: 'YYYY-MM-DD_HH-mm-ss', label: '2024-05-17_09-30-05' },
                  { value: 'DD-MM-YYYY', label: '17-05-2024' },
                  { value: 'YYYY-MM', label: '2024-05' }
                ]}
              />
            </div>
            <div className="grid grid-cols-[1fr_80px] gap-x-2 gap-y-1">
              <span className="text-xs font-medium text-muted">Position</span>
              <span className="text-xs font-medium text-muted">Separator</span>
              <Segmented block size="sm" value={rule.position} onChange={(position) => set<'date'>({ position })} options={[{ value: 'prefix', label: 'Before' }, { value: 'suffix', label: 'After' }]} />
              <TextInput value={rule.separator} onChange={(e) => set<'date'>({ separator: e.target.value })} aria-label="Separator" title="Separator" className="h-7" />
            </div>
          </>
        )}
        {rule.type === 'case' && (
          <Select
            value={rule.mode}
            onChange={(mode) => set<'case'>({ mode })}
            ariaLabel="Capitalization"
            options={[
              { value: 'lower', label: 'lowercase' },
              { value: 'upper', label: 'UPPERCASE' },
              { value: 'title', label: 'Title Case' },
              { value: 'sentence', label: 'Sentence case' },
              { value: 'kebab', label: 'kebab-case' },
              { value: 'snake', label: 'snake_case' }
            ]}
          />
        )}
        {rule.type === 'pattern' && (
          <Field label="Pattern" hint="Tokens: {name} current name · {original} · {n} or {n:3} counter · {date} or {date:YYYYMMDD} · {ext}">
            <TextInput value={rule.pattern} onChange={(e) => set<'pattern'>({ pattern: e.target.value })} className="font-mono" />
          </Field>
        )}
        {rule.type === 'extension' && (
          <div className="grid grid-cols-[1fr_120px] gap-2">
            <Segmented block size="sm" value={rule.mode} onChange={(mode) => set<'extension'>({ mode })} options={[{ value: 'lower', label: 'lower' }, { value: 'upper', label: 'UPPER' }, { value: 'set', label: 'Change' }]} />
            {rule.mode === 'set' && <TextInput value={rule.value} placeholder="jpg" onChange={(e) => set<'extension'>({ value: e.target.value })} className="h-7" aria-label="New extension" />}
          </div>
        )}
      </div>
    </div>
  )
}

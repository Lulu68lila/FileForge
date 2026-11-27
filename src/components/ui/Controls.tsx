import { forwardRef, useEffect, useId, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Minus } from 'lucide-react'
import { cn } from '@/lib/cn'

/* ------------------------------------------------------------------ */
/* Field + label                                                       */
/* ------------------------------------------------------------------ */

export function Field({
  label,
  hint,
  error,
  children,
  className,
  htmlFor,
  aside
}: {
  label: ReactNode
  hint?: ReactNode
  error?: ReactNode
  children: ReactNode
  className?: string
  htmlFor?: string
  aside?: ReactNode
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={htmlFor} className="text-xs font-medium text-muted">
          {label}
        </label>
        {aside && <span className="text-xs text-subtle tabular">{aside}</span>}
      </div>
      {children}
      {error ? <p className="text-xs text-danger">{error}</p> : hint ? <p className="text-xs text-subtle">{hint}</p> : null}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Inputs                                                              */
/* ------------------------------------------------------------------ */

const inputBase =
  'no-drag h-8 w-full rounded-md border border-line bg-sunken px-2.5 text-[13px] text-fg placeholder:text-subtle outline-none transition-[border-color,box-shadow] duration-100 hover:border-line-strong focus:border-accent focus:shadow-[0_0_0_3px_var(--ff-accent-soft)] disabled:opacity-50'

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function TextInput(
  { className, invalid, ...rest },
  ref
) {
  return <input ref={ref} spellCheck={false} className={cn(inputBase, invalid && 'border-danger focus:border-danger', className)} {...rest} />
})

export function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
  className,
  id,
  disabled,
  placeholder,
  allowEmpty
}: {
  value: number | null
  onChange: (value: number | null) => void
  min?: number
  max?: number
  step?: number
  suffix?: string
  className?: string
  id?: string
  disabled?: boolean
  placeholder?: string
  allowEmpty?: boolean
}) {
  const [text, setText] = useState(value === null ? '' : String(value))
  useEffect(() => setText(value === null ? '' : String(value)), [value])
  const commit = (raw: string) => {
    if (raw.trim() === '' && allowEmpty) {
      onChange(null)
      return
    }
    let n = Number(raw)
    if (!Number.isFinite(n)) {
      setText(value === null ? '' : String(value))
      return
    }
    if (min !== undefined) n = Math.max(min, n)
    if (max !== undefined) n = Math.min(max, n)
    if (step >= 1) n = Math.round(n)
    setText(String(n))
    onChange(n)
  }
  return (
    <div className={cn('relative', className)}>
      <input
        id={id}
        inputMode="numeric"
        disabled={disabled}
        placeholder={placeholder}
        className={cn(inputBase, 'tabular', suffix && 'pr-9')}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value)
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const base = value ?? min ?? 0
            commit(String(base + (e.key === 'ArrowUp' ? step : -step)))
          }
        }}
      />
      {suffix && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-subtle">{suffix}</span>}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Switch / Checkbox                                                   */
/* ------------------------------------------------------------------ */

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
  id
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: ReactNode
  description?: ReactNode
  disabled?: boolean
  id?: string
}) {
  const autoId = useId()
  const switchId = id ?? autoId
  const control = (
    <button
      id={switchId}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'no-drag relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 disabled:opacity-45',
        checked ? 'border-accent bg-accent' : 'border-line-strong bg-sunken hover:bg-hover'
      )}
    >
      <span
        className={cn(
          'absolute h-3 w-3 rounded-full transition-[background-color,color,box-shadow,transform,opacity] duration-150',
          checked ? 'left-[19px] bg-accent-fg' : 'left-[3px] bg-muted'
        )}
      />
    </button>
  )
  if (!label) return control
  return (
    <div className="flex items-center justify-between gap-6">
      <label htmlFor={switchId} className="min-w-0">
        <div className="text-[13px] text-fg">{label}</div>
        {description && <div className="mt-0.5 text-xs text-subtle">{description}</div>}
      </label>
      {control}
    </div>
  )
}

export function Checkbox({
  checked,
  indeterminate,
  onChange,
  label,
  className,
  ariaLabel
}: {
  checked: boolean
  indeterminate?: boolean
  onChange: (checked: boolean) => void
  label?: ReactNode
  className?: string
  ariaLabel?: string
}) {
  const box = (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={ariaLabel}
      onClick={(e) => {
        e.stopPropagation()
        onChange(!checked)
      }}
      className={cn(
        'no-drag flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors duration-100',
        checked || indeterminate ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong bg-sunken hover:border-muted'
      )}
    >
      {indeterminate ? <Minus size={11} strokeWidth={3} /> : checked ? <Check size={11} strokeWidth={3} /> : null}
    </button>
  )
  if (!label) return <span className={className}>{box}</span>
  return (
    <label className={cn('inline-flex items-center gap-2 text-[13px] text-fg', className)}>
      {box}
      {label}
    </label>
  )
}

/* ------------------------------------------------------------------ */
/* Slider                                                              */
/* ------------------------------------------------------------------ */

export function Slider({
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled,
  id,
  ariaLabel
}: {
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  step?: number
  disabled?: boolean
  id?: string
  ariaLabel?: string
}) {
  const fill = ((value - min) / (max - min)) * 100
  return (
    <input
      id={id}
      type="range"
      aria-label={ariaLabel}
      className="ff-range no-drag"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      style={{ ['--fill' as string]: `${fill}%` }}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  )
}

/* ------------------------------------------------------------------ */
/* Segmented control                                                   */
/* ------------------------------------------------------------------ */

export interface SegmentOption<T extends string> {
  value: T
  label: ReactNode
  icon?: ReactNode
  disabled?: boolean
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = 'md',
  className,
  ariaLabel,
  block
}: {
  value: T
  onChange: (value: T) => void
  options: SegmentOption<T>[]
  size?: 'sm' | 'md'
  className?: string
  ariaLabel?: string
  block?: boolean
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn('no-drag inline-flex rounded-lg border border-line bg-sunken p-0.5', block && 'flex w-full', className)}
      onKeyDown={(e) => {
        // Standard radio-group keyboard model: arrows move and select.
        const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
        if (!delta) return
        e.preventDefault()
        const enabled = options.filter((o) => !o.disabled)
        const index = enabled.findIndex((o) => o.value === value)
        const next = enabled[(index + delta + enabled.length) % enabled.length]
        if (!next) return
        onChange(next.value)
        const buttons = (e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="radio"]')
        buttons[options.indexOf(next)]?.focus()
      }}
    >
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-[background-color,color,box-shadow,transform,opacity] duration-100 disabled:opacity-40',
              size === 'sm' ? 'h-6 px-2 text-xs' : 'h-7 px-3 text-[13px]',
              block && 'flex-1',
              active ? 'bg-raised text-fg shadow-[0_1px_2px_rgb(0_0_0/0.18)] ring-1 ring-line-strong' : 'text-muted hover:text-fg'
            )}
          >
            {option.icon}
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Select (custom listbox; native <select> popups look out of place)   */
/* ------------------------------------------------------------------ */

export interface SelectOption<T extends string> {
  value: T
  label: string
  description?: string
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  className,
  id,
  ariaLabel,
  disabled
}: {
  value: T
  onChange: (value: T) => void
  options: SelectOption<T>[]
  className?: string
  id?: string
  ariaLabel?: string
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const listId = useId()
  const current = options.find((o) => o.value === value)

  useLayoutEffect(() => {
    if (open && button.current) setRect(button.current.getBoundingClientRect())
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!list.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false)
    }
    const onScroll = (e: Event) => {
      if (!list.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', () => setOpen(false), { once: true })
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  const choose = (index: number) => {
    const option = options[index]
    if (option) onChange(option.value)
    setOpen(false)
    button.current?.focus()
  }

  const openList = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)))
    setOpen(true)
  }

  const spaceBelow = rect ? window.innerHeight - rect.bottom : 0
  const listHeight = Math.min(280, options.length * 34 + 8)
  const placeAbove = rect ? spaceBelow < listHeight + 12 && rect.top > spaceBelow : false

  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            openList()
            return
          }
          if (!open) return
          if (e.key === 'Escape') {
            e.preventDefault()
            setOpen(false)
          } else if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((a) => Math.min(options.length - 1, a + 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => Math.max(0, a - 1))
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            choose(active)
          } else if (e.key === 'Tab') setOpen(false)
        }}
        className={cn(
          inputBase,
          'flex items-center justify-between gap-2 bg-raised text-left hover:bg-raised-2',
          open && 'border-accent',
          className
        )}
      >
        <span className="truncate">{current?.label ?? 'Select…'}</span>
        <ChevronDown size={14} className={cn('shrink-0 text-subtle transition-transform', open && 'rotate-180')} />
      </button>
      {open &&
        rect &&
        createPortal(
          <div
            ref={list}
            id={listId}
            role="listbox"
            className="fixed z-[150] overflow-y-auto rounded-lg border border-line-strong bg-raised p-1 shadow-pop"
            style={{
              left: rect.left,
              width: Math.max(rect.width, 160),
              maxHeight: 280,
              ...(placeAbove ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 })
            }}
          >
            {options.map((option, index) => (
              <div
                key={option.value}
                role="option"
                aria-selected={option.value === value}
                onMouseEnter={() => setActive(index)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(index)}
                className={cn(
                  'flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px]',
                  index === active ? 'bg-hover text-fg' : 'text-fg'
                )}
              >
                <span className="flex w-4 justify-center text-accent">{option.value === value && <Check size={13} strokeWidth={2.4} />}</span>
                <span className="min-w-0">
                  <span className="block truncate">{option.label}</span>
                  {option.description && <span className="block text-xs text-subtle">{option.description}</span>}
                </span>
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  )
}

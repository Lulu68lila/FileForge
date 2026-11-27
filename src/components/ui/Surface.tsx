import type { HTMLAttributes, ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/cn'

export function Card({ className, children, padded = true, ...rest }: HTMLAttributes<HTMLDivElement> & { padded?: boolean }) {
  return (
    <div className={cn('rounded-xl border border-line bg-raised shadow-card', padded && 'p-4', className)} {...rest}>
      {children}
    </div>
  )
}

export function CardHeader({
  title,
  description,
  icon: Icon,
  actions,
  className
}: {
  title: ReactNode
  description?: ReactNode
  icon?: LucideIcon
  actions?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('mb-3.5 flex items-start justify-between gap-3', className)}>
      <div className="flex min-w-0 items-start gap-2.5">
        {Icon && <Icon size={16} strokeWidth={1.8} className="mt-0.5 shrink-0 text-muted" />}
        <div className="min-w-0">
          <h2 className="text-[13px] font-medium text-fg">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-subtle">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </div>
  )
}

export function PageHeader({
  icon: Icon,
  title,
  description,
  actions
}: {
  icon: LucideIcon
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="mb-6 flex items-center justify-between gap-6">
      <div className="flex min-w-0 items-center gap-3.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-raised text-muted">
          <Icon size={19} strokeWidth={1.8} />
        </div>
        <div className="min-w-0">
          <h1 className="font-display text-[20px] leading-tight font-medium text-fg">{title}</h1>
          {description && <p className="mt-0.5 truncate text-[13px] text-muted">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  )
}

type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

const badgeTones: Record<Tone, string> = {
  neutral: 'bg-hover text-muted',
  accent: 'bg-accent-soft text-accent-text',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger'
}

export function Badge({ tone = 'neutral', children, className, icon: Icon }: { tone?: Tone; children: ReactNode; className?: string; icon?: LucideIcon }) {
  return (
    <span className={cn('inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-medium whitespace-nowrap', badgeTones[tone], className)}>
      {Icon && <Icon size={11} strokeWidth={2.2} />}
      {children}
    </span>
  )
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  compact
}: {
  icon: LucideIcon
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  className?: string
  compact?: boolean
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center text-center', compact ? 'gap-2 py-8' : 'gap-3 py-14', className)}>
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-sunken text-subtle">
        <Icon size={20} strokeWidth={1.6} />
      </div>
      <div>
        <p className="text-[13px] font-medium text-fg">{title}</p>
        {description && <p className="mx-auto mt-1 max-w-sm text-xs text-subtle">{description}</p>}
      </div>
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}

export function ProgressBar({ value, tone = 'accent', className }: { value: number | null; tone?: 'accent' | 'success' | 'warning' | 'danger'; className?: string }) {
  const color = { accent: 'bg-accent', success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger' }[tone]
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === null ? undefined : Math.round(value * 100)}
      className={cn('h-1 w-full overflow-hidden rounded-full bg-active', className)}
    >
      {value === null ? (
        <div className={cn('ff-indeterminate h-full w-2/5 rounded-full', color)} />
      ) : (
        <div
          className={cn('h-full w-full origin-left rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]', color)}
          style={{ transform: `scaleX(${Math.max(0.02, value)})` }}
        />
      )}
    </div>
  )
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded border border-line-strong bg-sunken px-1 font-sans text-[11px] font-medium text-muted shadow-[inset_0_-1px_0_var(--ff-border-strong)]',
        className
      )}
    >
      {children}
    </kbd>
  )
}

export function KeyValue({ rows, className }: { rows: [ReactNode, ReactNode][]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-[minmax(110px,auto)_1fr] gap-x-4 gap-y-2 text-[13px]', className)}>
      {rows.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-subtle">{k}</dt>
          <dd className="selectable min-w-0 truncate text-fg tabular">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Divider({ className }: { className?: string }) {
  return <div className={cn('h-px bg-line', className)} />
}

export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mb-2 text-xs font-medium text-subtle', className)}>{children}</div>
}

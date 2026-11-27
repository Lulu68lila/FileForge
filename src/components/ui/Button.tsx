import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { LoaderCircle, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/cn'
import { Tooltip } from './Tooltip'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle'
type Size = 'sm' | 'md' | 'lg'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  icon?: LucideIcon
  iconRight?: LucideIcon
  loading?: boolean
  block?: boolean
}

const variants: Record<Variant, string> = {
  primary:
    'bg-accent text-accent-fg hover:bg-accent-hover active:bg-accent-press shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_1px_2px_rgb(0_0_0/0.2)] disabled:bg-active disabled:text-subtle disabled:shadow-none',
  secondary: 'bg-raised text-fg border border-line hover:bg-raised-2 hover:border-line-strong active:bg-active shadow-[0_1px_1px_rgb(0_0_0/0.08)] disabled:opacity-45',
  subtle: 'bg-hover text-fg hover:bg-active disabled:opacity-45',
  ghost: 'text-muted hover:text-fg hover:bg-hover active:bg-active disabled:opacity-45',
  danger: 'bg-danger text-white hover:brightness-110 active:brightness-95 shadow-[inset_0_1px_0_rgb(255_255_255/0.15)] disabled:opacity-45'
}

const sizes: Record<Size, string> = {
  sm: 'h-7 px-2.5 text-xs gap-1.5 rounded-md',
  md: 'h-8 px-3 text-[13px] gap-2 rounded-md',
  lg: 'h-10 px-4 text-sm gap-2 rounded-lg'
}

const iconSizes: Record<Size, number> = { sm: 14, md: 15, lg: 16 }

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon: Icon, iconRight: IconRight, loading, block, className, children, disabled, type = 'button', ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'no-drag inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-[background-color,border-color,color,filter] duration-100 select-none',
        'disabled:pointer-events-none',
        variants[variant],
        sizes[size],
        block && 'w-full',
        className
      )}
      {...rest}
    >
      {loading ? <LoaderCircle size={iconSizes[size]} className="animate-spin" /> : Icon ? <Icon size={iconSizes[size]} strokeWidth={1.9} /> : null}
      {children}
      {IconRight && <IconRight size={iconSizes[size]} strokeWidth={1.9} />}
    </button>
  )
})

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon
  label: string
  size?: 'sm' | 'md'
  tone?: 'default' | 'danger'
  active?: boolean
  shortcut?: ReactNode
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon: Icon, label, size = 'md', tone = 'default', active, shortcut, className, type = 'button', ...rest },
  ref
) {
  return (
    <Tooltip content={label} shortcut={shortcut}>
      <button
        ref={ref}
        type={type}
        aria-label={label}
        className={cn(
          'no-drag inline-flex shrink-0 items-center justify-center rounded-md transition-colors duration-100',
          size === 'sm' ? 'h-7 w-7' : 'h-8 w-8',
          tone === 'danger' ? 'text-muted hover:bg-danger-soft hover:text-danger' : 'text-muted hover:bg-hover hover:text-fg active:bg-active',
          active && 'bg-active text-fg',
          'disabled:pointer-events-none disabled:opacity-40',
          className
        )}
        {...rest}
      >
        <Icon size={size === 'sm' ? 15 : 16} strokeWidth={1.8} />
      </button>
    </Tooltip>
  )
})

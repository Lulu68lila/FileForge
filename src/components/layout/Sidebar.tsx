import { NavLink } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useT } from '@/i18n'
import { APP_ITEMS, HOME_ITEM, TOOLS, type NavItem } from '@/lib/tools'
import { useJobs } from '@/stores/jobs'

function SidebarLink({ item, badge }: { item: NavItem; badge?: number }) {
  const t = useT()
  const Icon = item.icon
  return (
    <NavLink
      to={item.path}
      end={item.path === '/'}
      className={({ isActive }) =>
        cn(
          'no-drag group relative flex h-8 items-center gap-3 rounded-md px-2.5 text-[13px] transition-colors duration-100',
          isActive ? 'bg-active font-medium text-fg' : 'text-muted hover:bg-hover hover:text-fg'
        )
      }
    >
      {({ isActive }) => (
        <>
          <span
            className={cn(
              'absolute top-1/2 left-0 h-4 w-[3px] -translate-y-1/2 rounded-full bg-accent transition-all duration-150',
              isActive ? 'opacity-100' : 'scale-y-0 opacity-0'
            )}
          />
          <Icon size={16} strokeWidth={isActive ? 2 : 1.7} className={cn('shrink-0', isActive ? 'text-accent-text' : 'text-muted group-hover:text-fg')} />
          <span className="truncate">{t(item.labelKey)}</span>
          {badge ? (
            <span className="ml-auto flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-accent-fg tabular">
              {badge}
            </span>
          ) : null}
        </>
      )}
    </NavLink>
  )
}

export function Sidebar() {
  const t = useT()
  const running = useJobs((s) => Object.values(s.jobs).filter((j) => j.status === 'running').length)
  return (
    <nav aria-label="Main" className="flex w-[232px] shrink-0 flex-col bg-chrome px-3 pt-1 pb-3">
      <div className="flex flex-col gap-0.5">
        <SidebarLink item={HOME_ITEM} />
      </div>
      <p className="mt-5 mb-1.5 px-2.5 text-[11px] font-medium text-subtle">{t('nav.section.tools')}</p>
      <div className="flex flex-col gap-0.5">
        {TOOLS.map((item) => (
          <SidebarLink key={item.id} item={item} />
        ))}
      </div>
      <div className="mt-auto flex flex-col gap-0.5 pt-4">
        {APP_ITEMS.map((item) => (
          <SidebarLink key={item.id} item={item} badge={item.id === 'history' ? running : undefined} />
        ))}
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-2 text-[11px] leading-snug text-subtle">
          <ShieldCheck size={14} className="shrink-0 text-success" />
          <span>Works offline. Your files never leave this PC.</span>
        </div>
      </div>
    </nav>
  )
}

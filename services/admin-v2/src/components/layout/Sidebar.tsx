import { ChevronsLeft, ChevronsRight } from 'lucide-react'
import { Fragment } from 'react'
import { Link, useLocation } from 'react-router'

import { Logo } from '@/components/shared/Logo'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useNewVersion } from '@/features/about/useNewVersion'
import { useRole } from '@/features/auth/authStore'
import { HELP_ITEM, type NavItem, navGroupsFor, navItemForPath } from '@/lib/permissions'
import { useUiStore } from '@/lib/uiStore'
import { cn } from '@/lib/utils'

import { NewDot } from './NewDot'
import { useNavCounters } from './useNavCounters'

/** Sidebar 240 / 48 px (screens/02-layout/Sidebars.html). Items come from the role's access matrix. */
export function Sidebar() {
  const role = useRole()
  const collapsed = useUiStore((s) => s.sidebarCollapsed)
  const toggle = useUiStore((s) => s.toggleSidebar)
  const { pathname } = useLocation()
  const activeKey = navItemForPath(pathname)?.key
  const { data: counters } = useNavCounters()
  const groups = navGroupsFor(role)
  const newVersion = useNewVersion()

  return (
    <nav
      aria-label="Головне меню"
      className={cn(
        'sticky top-0 flex h-screen phone:hidden flex-none flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-150',
        collapsed ? 'w-12' : 'w-60',
      )}
    >
      <div
        className={cn(
          'flex h-14 flex-none items-center gap-2 border-b border-sidebar-border',
          collapsed ? 'justify-center' : 'px-4',
        )}
      >
        <Link to="/dashboard" aria-label="xprnt — на дашборд" className="text-inherit no-underline">
          <Logo showWord={!collapsed} />
        </Link>
      </div>

      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        {groups.map((g, gi) => (
          <Fragment key={g.label}>
            {collapsed && gi > 0 && <div className="mx-2 my-1 h-px bg-sidebar-border" />}
            <div className={cn('flex flex-col gap-0.5', collapsed ? 'items-center px-1.5 py-2' : 'px-2 pt-3 pb-1')}>
              {!collapsed && <div className="px-2 py-1 text-xs font-medium text-muted-foreground">{g.label}</div>}
              {g.items.map((item) => (
                <SidebarItem
                  key={item.key}
                  item={item}
                  active={item.key === activeKey}
                  collapsed={collapsed}
                  count={item.counter ? counters?.[item.counter] : undefined}
                />
              ))}
            </div>
          </Fragment>
        ))}
      </div>

      <div className={cn('mt-auto flex-none border-t border-sidebar-border', collapsed ? 'flex flex-col items-center gap-0.5 px-1.5 py-2' : 'flex flex-col gap-0.5 p-2')}>
        <SidebarItem item={HELP_ITEM} active={activeKey === HELP_ITEM.key} collapsed={collapsed} dot={newVersion} />
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Розгорнути меню" onClick={toggle}>
                <ChevronsRight />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">Розгорнути меню</TooltipContent>
          </Tooltip>
        ) : (
          <button type="button" onClick={toggle} className={cn(itemClass, 'w-full cursor-pointer border-none bg-transparent')}>
            <ChevronsLeft className="size-4 flex-none" />
            <span>Згорнути</span>
          </button>
        )}
      </div>
    </nav>
  )
}

const itemClass =
  'relative flex h-8 items-center gap-2.5 rounded-md px-2 text-sm whitespace-nowrap text-sidebar-foreground no-underline hover:bg-sidebar-accent hover:no-underline'

function SidebarItem({ item, active, collapsed, count, dot }: { item: NavItem; active: boolean; collapsed: boolean; count?: number; dot?: boolean }) {
  const Icon = item.icon
  const link = (
    <Link
      to={item.path}
      aria-current={active ? 'page' : undefined}
      aria-label={collapsed ? `${item.label}${dot ? ', є нове' : ''}` : undefined}
      className={cn(
        itemClass,
        collapsed && 'w-9 justify-center px-0',
        active &&
          'bg-sidebar-accent font-medium text-sidebar-accent-foreground before:absolute before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-r-sm before:bg-sidebar-primary',
        active && (collapsed ? 'before:-left-1.5' : 'before:-left-2'),
      )}
    >
      <Icon className={cn('size-4 flex-none', active && 'text-sidebar-primary')} />
      {!collapsed && <span>{item.label}</span>}
      {dot && <NewDot className={collapsed ? 'absolute top-1 right-1.5' : 'ml-auto'} />}
      {!collapsed && count ? <span className="num ml-auto text-xs text-muted-foreground">{count}</span> : null}
    </Link>
  )
  if (!collapsed) return link
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">
        {item.label}
        {count ? ` · ${count}` : ''}
      </TooltipContent>
    </Tooltip>
  )
}

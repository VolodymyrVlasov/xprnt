import { CircleHelp, LogOut, Menu, Moon, Sun } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { logout } from '@/features/auth/api'
import { useNewVersion } from '@/features/about/useNewVersion'
import { useRole } from '@/features/auth/authStore'
import { bottomNavFor, HELP_ITEM, type NavItem, navGroupsFor, navItemForPath } from '@/lib/permissions'
import { TrainingButton } from '@/features/training/TrainingButton'
import { useUiStore } from '@/lib/uiStore'
import { cn } from '@/lib/utils'

import { NewDot } from './NewDot'
import { ProfileMenu } from './ProfileMenu'
import { useNavCounters } from './useNavCounters'

const cell = 'relative flex min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 border-none bg-transparent px-0.5 text-[11px] leading-[14px] font-medium text-muted-foreground no-underline'

/** Phone only: four main sections of the role and «Меню» with all the others (Mob-Shell, Mob-Menu). */
export function BottomBar() {
  const role = useRole()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const { data: counters } = useNavCounters()
  const activeKey = navItemForPath(pathname)?.key
  const main = bottomNavFor(role)
  const newVersion = useNewVersion()
  const elsewhere = !main.some((i) => i.key === activeKey)
  return (
    <>
      <nav aria-label="Основні розділи" className="hidden h-[calc(56px+env(safe-area-inset-bottom))] flex-none border-t bg-sidebar pb-[env(safe-area-inset-bottom)] phone:flex">
        {main.map((i) => {
          const on = i.key === activeKey
          const n = i.counter ? counters?.[i.counter] : undefined
          return (
            <Link key={i.key} to={i.path} aria-current={on ? 'page' : undefined} className={cn(cell, on && 'text-primary')}>
              <span className="relative">
                <i.icon className="size-5" />
                {n ? <span className="num absolute -top-1.5 left-3 h-4 min-w-4 rounded-lg bg-primary px-1 text-center text-[10px] leading-4 font-semibold text-primary-foreground">{n > 99 ? '99+' : n}</span> : null}
              </span>
              <span className="max-w-full truncate">{i.short ?? i.label}</span>
            </Link>
          )
        })}
        <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={cn(cell, elsewhere && 'text-primary')}>
          <span className="relative">
            <Menu className="size-5" />
            {newVersion && <NewDot className="absolute -top-0.5 -right-1" />}
          </span>
          Меню
        </button>
      </nav>
      <MenuSheet open={open} onOpenChange={setOpen} activeKey={activeKey} />
    </>
  )
}

function MenuRow({ item: i, on, onClick, children }: { item: NavItem; on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Link to={i.path} onClick={onClick} aria-current={on ? 'page' : undefined} className={cn('flex h-11 items-center gap-3 rounded-md px-2 text-[15px] text-sidebar-foreground no-underline', on && 'bg-sidebar-accent font-medium text-sidebar-accent-foreground')}>
      <i.icon className={cn('size-5 flex-none', on && 'text-sidebar-primary')} />
      {i.label}
      {children}
    </Link>
  )
}

function MenuSheet({ open, onOpenChange, activeKey }: { open: boolean; onOpenChange: (v: boolean) => void; activeKey: string | undefined }) {
  const role = useRole()
  const navigate = useNavigate()
  const theme = useUiStore((s) => s.theme)
  const toggleTheme = useUiStore((s) => s.toggleTheme)
  const setHelpOpen = useUiStore((s) => s.setHelpOpen)
  const { data: counters } = useNavCounters()
  const newVersion = useNewVersion()
  const close = () => onOpenChange(false)
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" showCloseButton={false} className="gap-0 bg-sidebar p-0">
        <SheetTitle className="sr-only">Меню</SheetTitle>
        <SheetDescription className="sr-only">Усі розділи адмінки</SheetDescription>
        <div className="flex h-14 flex-none items-center border-b px-2">
          <ProfileMenu />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto py-1">
          {navGroupsFor(role).map((g) => (
            <div key={g.label} className="flex flex-col px-2 pt-2">
              <span className="px-2 py-1 text-xs font-medium text-muted-foreground">{g.label}</span>
              {g.items.map((i) => {
                const n = i.counter ? counters?.[i.counter] : undefined
                return (
                  <MenuRow key={i.key} item={i} on={i.key === activeKey} onClick={close}>
                    {n ? <span className="num ml-auto text-xs text-muted-foreground">{n}</span> : null}
                  </MenuRow>
                )
              })}
            </div>
          ))}
        </div>
        <div className="flex-none border-t p-2">
          <MenuRow item={HELP_ITEM} on={activeKey === HELP_ITEM.key} onClick={close}>
            {newVersion && <NewDot className="ml-auto" />}
          </MenuRow>
        </div>
        <div className="flex flex-none items-center justify-between border-t p-2 pb-[calc(8px+env(safe-area-inset-bottom))]">
          <Button variant="ghost" size="icon-lg" aria-label={theme === 'dark' ? 'Світла тема' : 'Темна тема'} onClick={toggleTheme}>
            {theme === 'dark' ? <Sun /> : <Moon />}
          </Button>
          <TrainingButton size="icon-lg" onStart={close} />
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label="Довідка"
            onClick={() => {
              close()
              setHelpOpen(true)
            }}
          >
            <CircleHelp />
          </Button>
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label="Вийти"
            onClick={async () => {
              await logout()
              navigate('/login', { replace: true })
            }}
          >
            <LogOut />
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}

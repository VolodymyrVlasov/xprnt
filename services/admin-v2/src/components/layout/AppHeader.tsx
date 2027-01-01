import { CircleHelp, LogOut, Moon, Sun } from 'lucide-react'
import { useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { logout } from '@/features/auth/api'
import { useCurrentUser } from '@/features/auth/authStore'
import { useUiStore } from '@/lib/uiStore'

import { NotificationsBell } from '@/features/notifications/NotificationsBell'
import { TrainingButton } from '@/features/training/TrainingButton'

import { BranchSwitch } from './BranchSwitch'
import { CloseButton } from './CloseButton'
import { GlobalSearch } from './GlobalSearch'
import { ProfileMenu } from './ProfileMenu'

/** App Header, 56 px: title · search · bell · theme · training · help · profile · logout (no breadcrumb). */
export function AppHeader({ title }: { title: string }) {
  const navigate = useNavigate()
  const user = useCurrentUser()
  const theme = useUiStore((s) => s.theme)
  const toggleTheme = useUiStore((s) => s.toggleTheme)
  const setHelpOpen = useUiStore((s) => s.setHelpOpen)
  const titleOverride = useUiStore((s) => s.pageTitle)

  return (
    <header aria-label="Шапка застосунку" className="flex h-14 flex-none items-center gap-3 border-b bg-background px-6 phone:gap-0.5 phone:pr-1.5 phone:pl-3">
      <CloseButton />
      <h1 className="m-0 min-w-0 truncate text-xl leading-7 font-semibold tracking-[-0.01em] phone:text-[17px]">{titleOverride ?? title}</h1>
      {/* pages put a badge next to the title here (e.g. «Передрук» on the order document) */}
      <div id="header-title-extra" className="flex items-center gap-2 phone:flex-none phone:px-1 phone:empty:hidden" />
      <div className="flex-1" />
      {/* on a phone the panels of the page (filters, comments) open from here, see RailStack */}
      <div id="header-rail" className="hidden flex-none items-center phone:flex" />
      <BranchSwitch />
      <GlobalSearch key={user.id} />
      <NotificationsBell />
      <Button variant="ghost" size="icon" className="phone:hidden" aria-label="Перемкнути тему" title={theme === 'dark' ? 'Світла тема' : 'Темна тема'} onClick={toggleTheme}>
        {theme === 'dark' ? <Sun /> : <Moon />}
      </Button>
      <TrainingButton className="phone:hidden" />
      <Button variant="ghost" size="icon" className="phone:hidden" aria-label="Довідка" title="Довідка · F1" aria-keyshortcuts="F1" onClick={() => setHelpOpen(true)}>
        <CircleHelp />
      </Button>
      <div className="phone:hidden">
        <ProfileMenu />
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="phone:hidden"
        aria-label="Вийти"
        title="Вийти"
        onClick={async () => {
          await logout()
          navigate('/login', { replace: true })
        }}
      >
        <LogOut />
      </Button>
    </header>
  )
}

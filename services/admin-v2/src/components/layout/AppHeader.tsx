import { CircleHelp, LogOut, Moon, Sun } from 'lucide-react'
import { useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { logout } from '@/features/auth/api'
import { useCurrentUser } from '@/features/auth/authStore'
import { useUiStore } from '@/lib/uiStore'

import { NotificationsBell } from '@/features/notifications/NotificationsBell'

import { BranchSwitch } from './BranchSwitch'
import { GlobalSearch } from './GlobalSearch'
import { ProfileMenu } from './ProfileMenu'

/** App Header, 56 px: title · search · bell · theme · help · profile · logout (no breadcrumb). */
export function AppHeader({ title }: { title: string }) {
  const navigate = useNavigate()
  const user = useCurrentUser()
  const theme = useUiStore((s) => s.theme)
  const toggleTheme = useUiStore((s) => s.toggleTheme)
  const setHelpOpen = useUiStore((s) => s.setHelpOpen)
  const titleOverride = useUiStore((s) => s.pageTitle)

  return (
    <header aria-label="Шапка застосунку" className="flex h-14 flex-none items-center gap-3 border-b bg-background px-6">
      <h1 className="m-0 min-w-0 truncate text-xl leading-7 font-semibold tracking-[-0.01em]">{titleOverride ?? title}</h1>
      {/* pages put a badge next to the title here (e.g. «Передрук» on the order document) */}
      <div id="header-title-extra" className="flex items-center gap-2" />
      <div className="flex-1" />
      <BranchSwitch />
      <GlobalSearch key={user.id} />
      <NotificationsBell />
      <Button variant="ghost" size="icon" aria-label="Перемкнути тему" title={theme === 'dark' ? 'Світла тема' : 'Темна тема'} onClick={toggleTheme}>
        {theme === 'dark' ? <Sun /> : <Moon />}
      </Button>
      <Button variant="ghost" size="icon" aria-label="Довідка" title="Довідка · F1" aria-keyshortcuts="F1" onClick={() => setHelpOpen(true)}>
        <CircleHelp />
      </Button>
      <ProfileMenu />
      <Button
        variant="ghost"
        size="icon"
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

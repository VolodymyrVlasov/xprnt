import { Bell, CircleHelp, LogOut, Moon, Sun } from 'lucide-react'
import { useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { logout } from '@/features/auth/api'
import { useCurrentUser } from '@/features/auth/authStore'
import { notImplemented } from '@/lib/notImplemented'
import { useUiStore } from '@/lib/uiStore'

import { GlobalSearch } from './GlobalSearch'
import { ProfileMenu } from './ProfileMenu'
import { useNavCounters } from './useNavCounters'

/** App Header, 56 px: title · search · bell · theme · help · profile · logout (no breadcrumb). */
export function AppHeader({ title }: { title: string }) {
  const navigate = useNavigate()
  const user = useCurrentUser()
  const theme = useUiStore((s) => s.theme)
  const toggleTheme = useUiStore((s) => s.toggleTheme)
  const setHelpOpen = useUiStore((s) => s.setHelpOpen)
  const titleOverride = useUiStore((s) => s.pageTitle)
  const { data: counters } = useNavCounters()
  const unread = counters?.notifications ?? 0

  return (
    <header aria-label="Шапка застосунку" className="flex h-14 flex-none items-center gap-3 border-b bg-background px-6">
      <h1 className="m-0 min-w-0 truncate text-xl leading-7 font-semibold tracking-[-0.01em]">{titleOverride ?? title}</h1>
      {/* pages put a badge next to the title here (e.g. «Передрук» on the order document) */}
      <div id="header-title-extra" className="flex items-center gap-2" />
      <div className="flex-1" />
      <GlobalSearch key={user.id} />
      <Button
        variant="ghost"
        size="icon"
        className="relative"
        aria-label={unread ? `Сповіщення: ${unread} нових` : 'Сповіщення'}
        title="Сповіщення"
        aria-haspopup="dialog"
        onClick={() => notImplemented('Сповіщення')}
      >
        <Bell />
        {unread > 0 && (
          <span className="num absolute top-[3px] right-0.5 h-4 min-w-4 rounded-lg bg-destructive px-1 text-center text-[10px] leading-4 font-semibold text-destructive-foreground shadow-[0_0_0_2px_var(--background)]">
            {unread}
          </span>
        )}
      </Button>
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

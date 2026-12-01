import { useEffect } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router'

import { SessionOverlays } from '@/features/auth/SessionOverlays'
import { useSessionStore } from '@/features/auth/sessionStore'
import { useIdleTimer } from '@/features/auth/useIdleTimer'

import { AppHeader } from './AppHeader'
import { HelpSheet } from './HelpSheet'
import { pageTitle } from './pageTitle'
import { Sidebar } from './Sidebar'

/** Sidebar + header + page content. Session dialogs overlay the page without unmounting it. */
export function AppLayout() {
  const { pathname } = useLocation()
  const title = pageTitle(pathname)
  const navigate = useNavigate()
  const redirectTo = useSessionStore((s) => s.redirectTo)
  useIdleTimer()

  useEffect(() => {
    if (!redirectTo) return
    useSessionStore.getState().requestRedirect(null)
    navigate(redirectTo, { replace: true })
  }, [redirectTo, navigate])

  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="relative flex min-w-0 flex-1 flex-col">
        <AppHeader title={title} />
        <main className="flex flex-col gap-6 pt-6 pr-12 pb-8 pl-8">
          <Outlet />
        </main>
      </div>
      <HelpSheet pageTitle={title} />
      <SessionOverlays />
    </div>
  )
}

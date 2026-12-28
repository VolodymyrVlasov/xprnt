import { Suspense, useEffect } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router'

import { BusyStack } from '@/components/shared/BusyStack'
import { Skeleton } from '@/components/ui/skeleton'
import { PrintOffer } from '@/features/money/PrintOffer'
import { PrintForms } from '@/features/print-forms/PrintDialog'
import { SessionOverlays } from '@/features/auth/SessionOverlays'
import { cn } from '@/lib/utils'
import { useSessionStore } from '@/features/auth/sessionStore'
import { ChatToasts } from '@/features/chats/ChatToasts'
import { useIdleTimer } from '@/features/auth/useIdleTimer'

import { AppHeader } from './AppHeader'
import { HelpSheet } from './HelpSheet'
import { pageTitle } from './pageTitle'
import { Sidebar } from './Sidebar'

const FIT_ROUTES = ['/orders', '/orders/new', '/super-orders', '/pos', '/cash', '/bank', '/production/preflight', '/production/imposition', '/catalog/products', '/catalog/constructor', '/catalog/nomenclature', '/workshop/equipment', '/stock', '/clients', '/clients/new', '/chats', '/system/settings/import-baf', '/admin/purge']
const isFit = (path: string) =>
  FIT_ROUTES.includes(path) || /^\/stock\/(receipts|counts|transfers)\/[^/]+$/.test(path) || /^\/catalog\/(products|constructor|constructor\/garments|nomenclature)\/[^/]+$/.test(path) || /^\/workshop\/equipment\/[^/]+$/.test(path) || /^\/(super-orders|cash|bank)\/[^/]+$/.test(path) || /^\/orders\/[^/]+(\/(history|documents))?$/.test(path) || path.startsWith('/orders/baf/') || /^\/(preflight|imposition)\/[^/]+$/.test(path) || /^\/clients\/(contacts|companies)\/[^/]+$/.test(path)

function PageFallback() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-[60vh] w-full" />
    </div>
  )
}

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

  // Journal and form pages never scroll: 100dvh, only the table body / item list scrolls (logic/05, logic/08).
  const fit = isFit(pathname)

  return (
    <div className={cn('flex', fit ? 'h-dvh overflow-hidden' : 'min-h-screen')}>
      <Sidebar />
      <div className={cn('relative flex min-w-0 flex-1 flex-col', fit && 'min-h-0')}>
        <AppHeader title={title} />
        <main className={cn('flex flex-col gap-6 pt-6 pr-12 pl-8', fit ? 'min-h-0 flex-1 pb-6' : 'pb-8')}>
          <Suspense fallback={<PageFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <HelpSheet pageTitle={title} />
      <ChatToasts />
      <PrintOffer />
      <PrintForms />
      <BusyStack />
      <SessionOverlays />
    </div>
  )
}

import { Suspense, useEffect, useRef } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router'

import { BusyStack } from '@/components/shared/BusyStack'
import { Skeleton } from '@/components/ui/skeleton'
import { BafJobToasts } from '@/features/baf/JobToasts'
import { PrintOffer } from '@/features/money/PrintOffer'
import { AutoMessages } from '@/features/order-send/AutoMessages'
import { OrderSend } from '@/features/order-send/OrderSendDialog'
import { PrintForms } from '@/features/print-forms/PrintDialog'
import { SessionOverlays } from '@/features/auth/SessionOverlays'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'
import { useSessionStore } from '@/features/auth/sessionStore'
import { ChatToasts } from '@/features/chats/ChatToasts'
import { Tour } from '@/features/training/Tour'
import { useIdleTimer } from '@/features/auth/useIdleTimer'

import { AppHeader } from './AppHeader'
import { BottomBar } from './BottomBar'
import { HelpSheet } from './HelpSheet'
import { pageTitle } from './pageTitle'
import { Sidebar } from './Sidebar'

const FIT_ROUTES = ['/orders', '/orders/new', '/super-orders', '/cash', '/bank', '/production/preflight', '/production/imposition', '/catalog/products', '/catalog/constructor', '/catalog/nomenclature', '/workshop/equipment', '/stock', '/clients', '/clients/new', '/chats', '/system/settings/import-baf', '/admin/purge']
const isFit = (path: string) =>
  FIT_ROUTES.includes(path) || /^\/stock\/(receipts|counts|transfers)\/[^/]+$/.test(path) || /^\/catalog\/(products|constructor|constructor\/garments|nomenclature)\/[^/]+$/.test(path) || /^\/workshop\/equipment\/[^/]+$/.test(path) || /^\/(super-orders|cash|bank)\/[^/]+$/.test(path) || /^\/orders\/[^/]+(\/(history|documents))?$/.test(path) || path.startsWith('/orders/baf/') || path.startsWith('/system/modules') || path.startsWith('/help') || /^\/(preflight|imposition)\/[^/]+$/.test(path) || /^\/clients\/(contacts|companies)\/[^/]+$/.test(path)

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
  const phone = usePhone()

  useEffect(() => {
    if (!redirectTo) return
    useSessionStore.getState().requestRedirect(null)
    navigate(redirectTo, { replace: true })
  }, [redirectTo, navigate])

  // On a phone <main> scrolls, not the window: a new page starts at the top, and a row of tabs shows the open one.
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!phone) return
    main.current?.scrollTo(0, 0)
    const show = () => {
      for (const tab of main.current?.querySelectorAll<HTMLElement>('[role="tablist"] [aria-selected="true"]') ?? []) {
        const row = tab.closest<HTMLElement>('[role="tablist"]')!
        if (row.scrollWidth > row.clientWidth) row.scrollLeft += tab.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - tab.offsetWidth) / 2
      }
    }
    // again after the page has loaded its counters
    const t = [300, 1200].map((ms) => window.setTimeout(show, ms))
    return () => t.forEach((id) => window.clearTimeout(id))
  }, [phone, pathname])

  // Journal and form pages never scroll: 100dvh, only the table body / item list scrolls (logic/05, logic/08).
  const fit = isFit(pathname)

  return (
    <div className={cn('flex phone:h-dvh phone:overflow-hidden', fit ? 'h-dvh overflow-hidden' : 'min-h-screen')}>
      <Sidebar />
      <div className={cn('relative flex min-w-0 flex-1 flex-col bg-page', 'phone:min-h-0', fit && 'min-h-0')}>
        <AppHeader title={title} />
        <main ref={main} className={cn('flex flex-col gap-6 pt-6 pr-12 pl-8 phone:min-h-0 phone:flex-1 phone:gap-3 phone:overflow-x-hidden phone:overflow-y-auto phone:p-3', fit ? 'min-h-0 flex-1 pb-6' : 'pb-8')}>
          <Suspense fallback={<PageFallback />}>
            <Outlet />
          </Suspense>
        </main>
        <BottomBar />
      </div>
      <HelpSheet pageTitle={title} />
      <ChatToasts />
      <AutoMessages />
      <BafJobToasts />
      <PrintOffer />
      <PrintForms />
      <OrderSend />
      <BusyStack />
      <Tour />
      <SessionOverlays />
    </div>
  )
}

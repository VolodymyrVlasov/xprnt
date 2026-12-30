import { useQueryClient } from '@tanstack/react-query'
import { FilePlus2, Link2, ListChecks, MessageSquare, Plus, Printer, RotateCcw, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { RailStack } from '@/components/shared/RightRail'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useBranchScope } from '@/features/branches/scope'
import { useCurrentUser } from '@/features/auth/authStore'
import { runBusy } from '@/lib/busy'
import { formatMoney, plural } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { CAPABILITIES } from '@/lib/permissions'
import { ORDER_STATUS_LABEL } from '@/lib/status'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'
import type { Order, OrderColumnId, OrderStatus } from '@/types'

import { BasisItems, ContextItems, GroupActionsItems, type MenuActions, PrintItems } from './ActionMenus'
import { bulkChangeStatus, ordersKeys, useNewOrders, useOrderTabs, useReceivedOrders, useSaveOrderTabs, useTableSettings, useTransitions } from './api'
import { OrderTabs } from './OrderTabs'
import { MergeDialog } from './dialogs/MergeDialog'
import { type CreateMerged, useMergedWrites } from '@/features/merged/api'
import { AddToMergedDialog } from '@/features/merged/dialogs'
import { showError } from '@/features/merged/showError'
import { COLUMN_META } from './columns'
import { BulkStatusDialog } from './dialogs/BulkStatusDialog'
import { CommentDialog } from './dialogs/CommentDialog'
import { ShortcutsDialog } from './dialogs/ShortcutsDialog'
import { defaultFilters, filterChips, journalOwner, type JournalFilters, ownJournal, useJournalStore } from './filters'
import { JournalPanel } from './JournalPanel'
import { OrdersTable } from './OrdersTable'
import { useSelection } from './useSelection'
import { OrderBreakdownDialog } from '@/features/equipment/OrderBreakdownDialog'
import { ShipmentDialogs } from '@/features/shipments/dialogs'

/** Until GET /users/me/table-settings/orders answers (same defaults as the mock). */
const DEFAULT_COLUMNS = (['payment', 'number', 'client', 'sum', 'status', 'delivery', 'deadline'] as OrderColumnId[]).map((id, order) => ({ id, order, visible: true }))

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

/** Journal of orders (screens/05-orders-journal, logic/05-orders-journal.md). */
export function OrdersPage() {
  const user = useCurrentUser()
  const role = user.role.role
  const caps = CAPABILITIES[role]
  const navigate = useNavigate()
  const location = useLocation()
  const qc = useQueryClient()

  // ---- filters (session) — manager starts with «Менеджер · Я» ----
  const defaults = useMemo<JournalFilters>(() => {
    const d = defaultFilters()
    return role === 'manager' ? { ...d, participants: [{ id: user.id, role: 'manager', name: 'Я' }] } : d
  }, [role, user.id])
  const store = useJournalStore()
  const ownerKey = `${user.id}:${role}`
  const owner = useRef<string | null>(journalOwner())
  useEffect(() => {
    if (owner.current !== ownerKey) {
      owner.current = ownerKey
      ownJournal(ownerKey)
      store.resetFilters(defaults)
    }
  }, [ownerKey, defaults, store])
  const { filters, sort, tab } = store

  // ---- data: the active tab in portions of 50; «Очікують» arrivals are polled (stands in for orders.created) ----
  const fresh = useNewOrders()
  const newOrders = fresh.data?.items
  const rec = useReceivedOrders(filters, sort, tab)
  const recFirst = rec.data?.pages[0]
  const recItems = useMemo(() => rec.data?.pages.flatMap((pg) => pg.items), [rec.data])
  const tabsQ = useOrderTabs()
  const saveTabs = useSaveOrderTabs()
  const tabKeys = useMemo(() => ['pending', 'all', ...(tabsQ.data ?? []).map((t) => t.id)], [tabsQ.data])
  const customTab = tabsQ.data?.find((t) => t.id === tab)
  // a deleted / unknown tab falls back to «Усі»
  useEffect(() => {
    if (tabsQ.data && !tabKeys.includes(tab)) store.setTab('all')
  }, [tabsQ.data, tabKeys, tab, store])
  const { fetchNextPage } = rec
  const loadMore = useCallback(() => void fetchNextPage(), [fetchNextPage])

  // ---- columns (table settings + role) ----
  const settings = useTableSettings()
  const { showBranch } = useBranchScope()
  const columns = useMemo<OrderColumnId[]>(
    () =>
      (settings.data?.columns ?? DEFAULT_COLUMNS)
        .slice()
        .sort((a, b) => a.order - b.order)
        .filter((c) => c.visible && (caps.canSeePrices || !COLUMN_META[c.id].price))
        .flatMap((c): OrderColumnId[] => (c.id === 'status' && showBranch ? ['status', 'branch'] : [c.id])),
    [settings.data, caps.canSeePrices, showBranch],
  )

  // ---- rows on screen + selection ----
  const visibleOrders = useMemo(() => recItems ?? [], [recItems])
  const ids = useMemo(() => visibleOrders.map((o) => o.id), [visibleOrders])
  const sel = useSelection(ids, tab)
  const selected = useMemo(() => visibleOrders.filter((o) => sel.selected.includes(o.id)), [visibleOrders, sel.selected])
  const transitions = useTransitions(sel.selected)

  // ---- highlights: new orders arriving + the order just created ----
  // A highlight starts when the row is actually on screen (the page may still be loading).
  const [highlight, setHighlight] = useState<string[]>([])
  // the order just created arrives via navigation state (the page mounts fresh after /orders/new)
  const [pendingFlash, setPendingFlash] = useState<string[]>(() => {
    const id = (location.state as { highlight?: string } | null)?.highlight
    return id ? [id] : []
  })
  const flash = useCallback((id: string) => setPendingFlash((p) => [...p, id]), [])
  const visibleKey = visibleOrders.map((o) => o.id).join(',')
  useEffect(() => {
    const ready = pendingFlash.filter((id) => visibleKey.includes(id))
    if (!ready.length) return
    const start = window.setTimeout(() => {
      setPendingFlash((p) => p.filter((id) => !ready.includes(id)))
      setHighlight((h) => [...h, ...ready])
      window.setTimeout(() => setHighlight((h) => h.filter((x) => !ready.includes(x))), 2600)
    }, 0)
    return () => window.clearTimeout(start)
  }, [pendingFlash, visibleKey])
  const known = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!newOrders) return
    if (known.current) {
      let arrived = false
      for (const o of newOrders)
        if (!known.current.has(o.id)) {
          arrived = true
          flash(o.id)
        }
      // new orders go to the top of «Очікують» live; the tab is not switched
      if (arrived) void qc.invalidateQueries({ queryKey: ['orders'], predicate: (q) => q.queryKey[1] !== 'new' })
    }
    known.current = new Set(newOrders.map((o) => o.id))
  }, [newOrders, flash, qc])
  useEffect(() => {
    if (!(location.state as { highlight?: string } | null)?.highlight) return
    // back to the top (newest first) and drop the state so a reload doesn't flash again
    document.querySelector('[data-journal-scroll]')?.scrollTo({ top: 0 })
    navigate(location.pathname, { replace: true, state: null })
  }, [location.state, location.pathname, navigate])

  // ---- actions ----
  const [panelOpen, setPanelOpen] = useState(false)
  const [statusTarget, setStatusTarget] = useState<OrderStatus | null>(null)
  const [commentOpen, setCommentOpen] = useState(false)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [addToMerged, setAddToMerged] = useState<Order | null>(null)
  const merged = useMergedWrites()
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [menu, setMenu] = useState<'group' | 'basis' | 'print' | null>(null)

  const open = useCallback(
    (o: Order, newTab = false) => {
      const url = `/orders/${encodeURIComponent(o.number)}`
      if (newTab) window.open(url, '_blank')
      else navigate(url)
    },
    [navigate],
  )
  const actions: MenuActions = {
    selected,
    transitions: transitions.data,
    onStatus: (s) => setStatusTarget(s),
    onComment: () => setCommentOpen(true),
    onOpen: open,
    onMerge: () => setMergeOpen(true),
    onAddToMerged: () => setAddToMerged(selected[0] ?? null),
  }

  const createMerged = (b: CreateMerged, title: string) =>
    runBusy(
      title,
      () => merged.create(b),
      (d) => ({ title: `Зведене ${d.number} створено`, sub: `${d.ordersCount} ${plural(d.ordersCount, ['замовлення', 'замовлення', 'замовлень'])} · ${formatMoney(d.total)}`, to: `/super-orders/${encodeURIComponent(d.number)}` }),
    )

  const confirmStatus = async () => {
    const target = statusTarget!
    const allowed = transitions.data?.find((t) => t.status === target)?.allowed ?? []
    setStatusTarget(null)
    const r = await runBusy(
      `Змінюємо стан на «${ORDER_STATUS_LABEL[target]}»`,
      () => bulkChangeStatus(allowed, target),
      (res) => ({
        title: `Стан змінено для ${res.changed.length} ${plural(res.changed.length, ['замовлення', 'замовлень', 'замовлень'])}`,
        sub: `${res.changed.join(', ')} → ${ORDER_STATUS_LABEL[target]}`,
      }),
      `${allowed.length} ${plural(allowed.length, ['замовлення', 'замовлення', 'замовлень'])}`,
    )
    if (r) await qc.invalidateQueries({ queryKey: ordersKeys.all })
  }


  // ---- keyboard (not while typing, except Esc / ⌘K handled globally) ----
  const tableRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || document.querySelector('[role="dialog"][data-state="open"], [role="menu"]')) return
      const mod = e.metaKey || e.ctrlKey
      const one = selected.length === 1 ? selected[0] : null
      if (e.key === '?') {
        e.preventDefault()
        setShortcutsOpen(true)
      } else if (e.key === 'Escape') sel.clear()
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const id = sel.step(e.key === 'ArrowDown' ? 1 : -1)
        if (id) document.querySelector(`tr[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' })
      } else if (e.key === 'Enter' && one) {
        e.preventDefault()
        open(one, mod)
      } else if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        sel.selectAll()
      } else if (mod && e.key.toLowerCase() === 'p') {
        e.preventDefault()
        if (selected.length) setMenu('print')
      } else if (e.key === 'F9') {
        e.preventDefault()
        if (one) setMenu('basis')
      } else if (e.key === 'F10' && e.shiftKey && selected.length) {
        e.preventDefault()
        const row = document.querySelector<HTMLElement>(`tr[data-id="${selected[0].id}"]`)
        if (row) {
          const r = row.getBoundingClientRect()
          row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left + 160, clientY: r.top + r.height / 2 }))
        }
      } else if (e.key === 'PageDown' || e.key === 'PageUp') {
        e.preventDefault()
        const el = document.querySelector<HTMLElement>('[data-journal-scroll]')
        el?.scrollBy({ top: (e.key === 'PageDown' ? 1 : -1) * (el.clientHeight - 80) })
      } else if (mod && /^[1-9]$/.test(e.key)) {
        // Ctrl/⌘ + 1…9 — switch tab
        const key = tabKeys[Number(e.key) - 1]
        if (key) {
          e.preventDefault()
          store.setTab(key)
        }
      } else if (e.key.toLowerCase() === 'n' && !mod && caps.canCreateOrder) {
        e.preventDefault()
        navigate('/orders/new')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ---- state of the table ----
  const chips = filterChips(filters)
  const loading = !rec.data && !rec.isError
  const state = rec.isError && !rec.data ? 'error' : loading ? 'loading' : recFirst!.total === 0 ? 'empty' : 'ready'
  const emptyText = tab === 'pending'
    ? { hasFilters: false, text: 'Нових необроблених замовлень немає — щойно надійде нове, воно зʼявиться тут.' }
    : chips.length
    ? { hasFilters: true, text: `Змініть або скиньте фільтри — ${chips.map((c) => `«${c.label}»`).join(', ')}. Або створіть нове замовлення.` }
    : { hasFilters: false, text: 'Щойно зʼявиться перше замовлення, воно буде тут.' }

  const one = selected.length === 1 ? selected[0] : null
  const n = selected.length
  const phone = usePhone()

  return (
    <>
      {/* ---- actions row: main action · filter chips · selection · icon group ---- */}
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        {caps.canCreateOrder && (
          <Button onClick={() => navigate('/orders/new')}>
            <Plus />
            Нове замовлення
          </Button>
        )}
        <OrderTabs value={tab} onChange={store.setTab} filters={filters} />
        {/* opened from a report: these two are not in the panel of filters */}
        {chips
          .filter((c) => c.key === 'paid' || c.key === 'seller')
          .map((c) => (
            <span key={c.key} className="num flex h-7 items-center gap-1 rounded-md bg-muted pr-1 pl-2.5 text-[13px]">
              {c.label}
              <button type="button" aria-label={`Прибрати «${c.label}»`} className="grid size-5 cursor-pointer place-items-center rounded-sm border-none bg-transparent p-0 text-muted-foreground hover:text-foreground" onClick={() => (c.key === 'paid' ? store.resetFilters(defaults) : store.setFilters(c.clear))}>
                <X className="size-3.5" />
              </button>
            </span>
          ))}
        {(n >= 2 || (phone && n > 0)) && (
          <span className="flex items-center gap-1">
            <span className="text-[13px]">Вибрано {n}</span>
            <Button variant="ghost" size="icon-sm" aria-label="Зняти виділення" onClick={sel.clear}>
              <X />
            </Button>
          </span>
        )}

        <div className="ml-auto flex items-center gap-1" aria-label="Дії із замовленнями">
          <DropdownMenu open={menu === 'group'} onOpenChange={(v) => setMenu(v ? 'group' : null)}>
            <IconAction label="Групові дії" icon={ListChecks} disabled={!n} active={menu === 'group'} hint="Виберіть замовлення" />
            <DropdownMenuContent align="end" className="w-72">
              <GroupActionsItems kind="dropdown" a={actions} />
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu open={menu === 'basis'} onOpenChange={(v) => setMenu(v ? 'basis' : null)}>
            <IconAction label="Створити на підставі · F9" icon={FilePlus2} disabled={!one} active={menu === 'basis'} hint="Виберіть одне замовлення" />
            <DropdownMenuContent align="end" className="w-80">{one && <BasisItems kind="dropdown" order={one} />}</DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu open={menu === 'print'} onOpenChange={(v) => setMenu(v ? 'print' : null)}>
            <IconAction label="Друковані форми" icon={Printer} disabled={!n} active={menu === 'print'} hint="Виберіть замовлення" />
            <DropdownMenuContent align="end" className="w-80">
              <PrintItems kind="dropdown" selected={selected} />
            </DropdownMenuContent>
          </DropdownMenu>
          <IconButton label="Повʼязані документи замовлення" icon={Link2} disabled={!one} onClick={() => one && navigate(`/orders/${one.number}/documents`)} />
          <IconButton label="Хронологія змін замовлення" icon={RotateCcw} disabled={!one} onClick={() => one && navigate(`/orders/${one.number}/history`)} />
        </div>
      </div>

      {/* ---- table ---- */}
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            ref={tableRef}
            className="flex min-h-0 flex-1 flex-col"
            onContextMenu={(e) => {
              // only rows have a context menu
              if (!(e.target as HTMLElement).closest('tr[data-id]')) e.preventDefault()
            }}
          >
            <OrdersTable
              columns={columns}
              scrollKey={tab}
              received={recItems}
              total={recFirst?.total ?? 0}
              hasMore={Boolean(rec.hasNextPage)}
              fetchingMore={rec.isFetchingNextPage}
              onMore={loadMore}
              sort={sort}
              onSort={store.setSort}
              state={state}
              error={rec.error}
              onRetry={() => {
                void rec.refetch()
                void fresh.refetch()
              }}
              emptyText={emptyText}
              onResetFilters={() => store.resetFilters(defaults)}
              onNewOrder={caps.canCreateOrder ? () => navigate('/orders/new') : null}
              selected={sel.selected}
              highlight={highlight}
              onRowClick={(o, e) => sel.click(o.id, e)}
              onRowOpen={(o) => open(o)}
              onRowContext={(o) => !sel.selected.includes(o.id) && sel.selectOnly(o.id)}
            />
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-72">{selected.length > 0 && <ContextItems a={actions} />}</ContextMenuContent>
      </ContextMenu>

      <RailStack
        tabs={[
          { label: 'Фільтри й налаштування', badge: chips.length || undefined, onClick: () => setPanelOpen(true) },
          {
            label: 'Коментарі',
            icon: MessageSquare,
            disabled: !one,
            disabledHint: 'Оберіть замовлення',
            onClick: () => notImplemented(`Коментарі ${one?.number}`),
          },
        ]}
      />

      <JournalPanel
        open={panelOpen}
        onOpenChange={setPanelOpen}
        defaults={defaults}
        settings={settings.data}
        tab={tab}
        customTab={customTab}
        onTabStatuses={(statuses) => customTab && saveTabs.mutate((tabsQ.data ?? []).map((t) => (t.id === customTab.id ? { ...t, statuses } : t)))}
      />
      <BulkStatusDialog
        open={statusTarget !== null}
        onOpenChange={(v) => !v && setStatusTarget(null)}
        target={statusTarget}
        selected={selected}
        allowedIds={transitions.data?.find((t) => t.status === statusTarget)?.allowed ?? []}
        onConfirm={confirmStatus}
      />
      <CommentDialog open={commentOpen} onOpenChange={setCommentOpen} selected={selected} />
      {mergeOpen && (
        <MergeDialog
          orders={selected}
          me={`${user.name} ${user.lastname ?? ''}`.trim()}
          staff={selected.map((o) => o.manager_name).filter((x): x is string => Boolean(x))}
          onClose={() => setMergeOpen(false)}
          onConfirm={(b) => {
            setMergeOpen(false)
            void createMerged(b, `Обʼєднуємо ${b.orderIds.length} ${plural(b.orderIds.length, ['замовлення', 'замовлення', 'замовлень'])} у зведене`)
          }}
        />
      )}
      {addToMerged && (
        <AddToMergedDialog
          order={addToMerged}
          onClose={() => setAddToMerged(null)}
          onAdd={async (number) => {
            const o = addToMerged
            if (number) {
              await merged.addOrders(number, [o.id]).then(() => toast.success(`${o.number} додано до ${number}`), showError('Замовлення не додано'))
              setAddToMerged(null)
            } else {
              setAddToMerged(null)
              await createMerged({ payerId: o.customer_id, title: null, managerName: `${user.name} ${user.lastname ?? ''}`.trim(), orderIds: [o.id] }, 'Створюємо зведене')
            }
          }}
        />
      )}
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <OrderBreakdownDialog />
      <ShipmentDialogs />
    </>
  )
}

function IconAction({ label, icon: Icon, disabled, active, hint }: { label: string; icon: typeof Plus; disabled: boolean; active: boolean; hint: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span>
          <DropdownMenuTrigger asChild disabled={disabled}>
            <Button variant={active ? 'secondary' : 'ghost'} size="icon" aria-label={label} disabled={disabled} className={cn(disabled && 'pointer-events-none')}>
              <Icon />
            </Button>
          </DropdownMenuTrigger>
        </span>
      </TooltipTrigger>
      <TooltipContent>{disabled ? hint : label}</TooltipContent>
    </Tooltip>
  )
}

function IconButton({ label, icon: Icon, disabled, onClick }: { label: string; icon: typeof Plus; disabled: boolean; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span>
          <Button variant="ghost" size="icon" aria-label={label} disabled={disabled} onClick={onClick} className={cn(disabled && 'pointer-events-none')}>
            <Icon />
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{disabled ? 'Виберіть одне замовлення' : label}</TooltipContent>
    </Tooltip>
  )
}

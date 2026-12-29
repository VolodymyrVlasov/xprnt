import {
  Banknote,
  Barcode,
  Eye,
  FilePlus2,
  FileText,
  Link2,
  Merge,
  MessageSquarePlus,
  Printer,
  Receipt,
  ReceiptText,
  RefreshCw,
  Repeat,
  RotateCcw,
  Send,
  Settings,
  SquareArrowOutUpRight,
  Tag,
  TriangleAlert,
  Truck,
  Undo2,
} from 'lucide-react'
import type { ComponentType, ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { StatusBadge } from '@/components/shared/StatusBadge'
import { useOrderBreakdown } from '@/features/equipment/orderMachines'
import { joinBlock } from '@/features/merged/model'
import { useCurrentUser } from '@/features/auth/authStore'
import { useModuleOn } from '@/features/modules/api'
import { useOrderDoc } from '@/features/order-doc/api'
import { openPrint } from '@/features/print-forms/api'
import { FORM_LABEL } from '@/features/print-forms/model'
import type { OrderForm } from '@/features/print-forms/types'
import { openOrderSend } from '@/features/order-send/api'
import { sendBlock } from '@/features/order-send/model'
import { useShipmentDialog } from '@/features/shipments/api'
import {
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from '@/components/ui/context-menu'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { useRole } from '@/features/auth/authStore'
import { api, ApiError } from '@/lib/api'
import { plural } from '@/lib/format'
import { CAPABILITIES } from '@/lib/permissions'
import { ORDER_STATUSES } from '@/lib/status'
import type { Order, OrderStatus, TransitionInfo } from '@/types'

// One set of menu items rendered through either DropdownMenu or ContextMenu primitives.
type ItemProps = { onSelect?: (e: Event) => void; disabled?: boolean; className?: string; children?: ReactNode; variant?: 'default' | 'destructive' }
type Prims = {
  Item: ComponentType<ItemProps>
  Label: ComponentType<{ className?: string; children?: ReactNode }>
  Separator: ComponentType<object>
  Shortcut: ComponentType<{ children?: ReactNode }>
  Sub: ComponentType<{ children?: ReactNode }>
  SubTrigger: ComponentType<{ children?: ReactNode; disabled?: boolean }>
  SubContent: ComponentType<{ className?: string; children?: ReactNode }>
}

export type MenuKind = 'dropdown' | 'context'

const PRIMS: Record<MenuKind, Prims> = {
  dropdown: {
    Item: DropdownMenuItem as ComponentType<ItemProps>,
    Label: DropdownMenuLabel,
    Separator: DropdownMenuSeparator,
    Shortcut: DropdownMenuShortcut,
    Sub: DropdownMenuSub,
    SubTrigger: DropdownMenuSubTrigger as Prims['SubTrigger'],
    SubContent: DropdownMenuSubContent,
  },
  context: {
    Item: ContextMenuItem as ComponentType<ItemProps>,
    Label: ContextMenuLabel,
    Separator: ContextMenuSeparator,
    Shortcut: ContextMenuShortcut,
    Sub: ContextMenuSub,
    SubTrigger: ContextMenuSubTrigger as Prims['SubTrigger'],
    SubContent: ContextMenuSubContent,
  },
}

export interface MenuActions {
  selected: Order[]
  transitions: TransitionInfo[] | undefined
  onStatus: (status: OrderStatus) => void
  onComment: () => void
  onOpen: (o: Order, newTab?: boolean) => void
  /** «Обʼєднати у зведене…» (Orders-Merge) */
  onMerge: () => void
  /** «Додати до зведеного замовлення…» for one order (Orders-Merge-Add) */
  onAddToMerged: () => void
}

const kbdClass = 'ml-auto inline-flex h-5 items-center rounded-sm border bg-muted px-1.5 font-mono text-[11px] tracking-normal text-muted-foreground phone:hidden'

function Two({ title, sub }: { title: string; sub?: string }) {
  return (
    <span className="flex flex-col">
      <span>{title}</span>
      {sub && <span className="text-xs leading-4 text-muted-foreground">{sub}</span>}
    </span>
  )
}

/** «Змінити стан ▸» — states from the StatusBadge map with «N з M» (GET /orders/transitions). */
export function StatusSubmenu({ kind, a }: { kind: MenuKind; a: MenuActions }) {
  const P = PRIMS[kind]
  const m = a.selected.length
  const loading = !a.transitions
  return (
    <P.Sub>
      <P.SubTrigger disabled={!m}>
        <RefreshCw />
        Змінити стан
      </P.SubTrigger>
      <P.SubContent className="max-h-[70vh] w-64 overflow-y-auto">
        <P.Label className="text-xs font-medium text-muted-foreground">Дозволено для вибраних</P.Label>
        {loading && <P.Label className="text-xs font-normal text-muted-foreground">Завантаження…</P.Label>}
        {!loading &&
          ORDER_STATUSES.map((s) => {
            const n = a.transitions!.find((t) => t.status === s)?.allowed.length ?? 0
            return (
              <P.Item key={s} disabled={n === 0} onSelect={() => a.onStatus(s)}>
                <StatusBadge status={s} />
                <span className="num ml-auto text-xs text-muted-foreground">
                  {n} з {m}
                </span>
              </P.Item>
            )
          })}
      </P.SubContent>
    </P.Sub>
  )
}

/** «Додати до зведеного замовлення…»: disabled with a reason, e.g. «вже у ЗВ-0014» */
function AddToMergedItem({ kind, a }: { kind: MenuKind; a: MenuActions }) {
  const P = PRIMS[kind]
  const reason = a.selected[0] ? joinBlock(a.selected[0]) : null
  return (
    <P.Item disabled={reason !== null} onSelect={a.onAddToMerged}>
      <Link2 />
      <Two title="Додати до зведеного замовлення…" sub={reason ?? undefined} />
    </P.Item>
  )
}

/** «Надіслати клієнту…» (Order-Send): one order, disabled with a reason */
function SendItem({ kind, a }: { kind: MenuKind; a: MenuActions }) {
  const P = PRIMS[kind]
  const one = a.selected.length === 1 ? a.selected[0] : null
  if (!CAPABILITIES[useRole()].canEditOrder) return null
  const reason = one && sendBlock(one)
  return (
    <P.Item disabled={!one || Boolean(reason)} onSelect={() => one && openOrderSend({ order: one.number })}>
      <Send />
      <Two title="Надіслати клієнту…" sub={reason ?? undefined} />
    </P.Item>
  )
}

/** Групові дії: Змінити стан ▸ · Обʼєднати у зведене… · Додати коментар… */
export function GroupActionsItems({ kind, a }: { kind: MenuKind; a: MenuActions }) {
  const P = PRIMS[kind]
  const m = a.selected.length
  return (
    <>
      <P.Label className="text-xs font-medium text-muted-foreground">
        {m} {plural(m, ['замовлення', 'замовлення', 'замовлень'])} вибрано
      </P.Label>
      <StatusSubmenu kind={kind} a={a} />
      {m >= 2 ? (
        <P.Item onSelect={a.onMerge}>
          <Merge />
          Обʼєднати у зведене замовлення…
        </P.Item>
      ) : (
        <AddToMergedItem kind={kind} a={a} />
      )}
      <SendItem kind={kind} a={a} />
      <P.Item onSelect={a.onComment}>
        <MessageSquarePlus />
        Додати коментар…
      </P.Item>
    </>
  )
}

const REPRINT_FROM: OrderStatus[] = ['printed', 'postprint', 'done', 'waiting_delivery', 'shipped', 'successful']

/** Створити на підставі (F9) — Orders-Basis. Items not available for the order are disabled with a reason. */
/** dialogs of the order document: post a payment, a receipt, a return */
export type MoneyAction = 'pay' | 'receipt' | 'return'

export function BasisItems({ kind, order, withLabel = true, onReprint, onMoney }: { kind: MenuKind; order: Order; withLabel?: boolean; onReprint?: () => void; onMoney?: (a: MoneyAction) => void }) {
  const P = PRIMS[kind]
  const paid = order.payment_status === 'paid'
  const fiscal = paid && order.payment_method !== 'bank'
  const merged = Boolean(order.super_order_id)
  const free = order.is_reprint || ['canceled', 'returned'].includes(order.status)
  const np = order.delivery.type === 'np'
  const moduleOn = useModuleOn()
  const npOn = moduleOn('np') && !order.delivery.manual
  const openShipment = useShipmentDialog((s) => s.open)
  const navigate = useNavigate()
  const post = (a: MoneyAction) => () => (onMoney ? onMoney(a) : navigate(`/orders/${order.number}`, { state: { money: a } }))
  const qc = useQueryClient()
  const repeat = (withChanges: boolean) => async () => {
    try {
      const r = await api.post<Order>(`/orders/${encodeURIComponent(order.number)}/repeat`, { with_changes: withChanges })
      await qc.invalidateQueries({ queryKey: ['orders'] })
      toast.success(`Створено повтор ${r.number}`, { description: withChanges ? 'Стан «Розрахунок» — змініть вироби й реквізити' : 'Ті самі вироби, актуальні ціни' })
      navigate(`/orders/${r.number}`)
    } catch (e) {
      toast.error('Повтор не створено', { description: e instanceof ApiError ? e.detail : undefined })
    }
  }
  return (
    <>
      {withLabel && <P.Label className="text-xs font-medium text-muted-foreground">На підставі {order.number} · F9</P.Label>}
      <P.Item onSelect={repeat(false)}>
        <Repeat />
        Повтор замовлення без змін
      </P.Item>
      <P.Item onSelect={repeat(true)}>
        <Repeat />
        Повтор зі змінами…
      </P.Item>
      <P.Item disabled={!REPRINT_FROM.includes(order.status)} onSelect={() => (onReprint ? onReprint() : navigate(`/orders/${order.number}`, { state: { reprint: true } }))}>
        <TriangleAlert />
        <Two title="Передрук (брак)…" sub={REPRINT_FROM.includes(order.status) ? 'Нове замовлення на 0 ₴ з позначкою' : 'Лише для станів Надруковано … Успішно'} />
      </P.Item>
      <BreakdownSubmenu kind={kind} order={order} />
      <P.Separator />
      <P.Item disabled={paid || merged || free} onSelect={post('pay')}>
        <Banknote />
        <Two title="Провести оплату…" sub={paid ? 'Замовлення вже оплачене' : merged ? 'Оплата у зведеному замовленні' : undefined} />
      </P.Item>
      <P.Item disabled={!paid || order.payment_method === 'bank'} onSelect={post('receipt')}>
        <Receipt />
        <Two title={moduleOn('kasa') ? 'Фіскалізувати чек…' : 'Внести чек…'} sub={paid ? (order.payment_method === 'bank' ? 'Переказ на рахунок чека не потребує' : undefined) : 'Немає оплати'} />
      </P.Item>
      <P.Item disabled={!fiscal && !(order.baf?.paid && order.payment_status !== 'refunded')} onSelect={post('return')}>
        <Undo2 />
        Чек повернення…
      </P.Item>
      <P.Separator />
      <P.Item disabled={!np || !npOn} onSelect={() => openShipment({ type: 'form', order: order.number })}>
        <Truck />
        <Two title="ТТН…" sub={!np ? 'Лише для доставки Новою Поштою' : order.delivery.manual ? `${order.delivery.ttn}, номер вписано вручну` : !npOn ? 'Нову Пошту вимкнено' : (order.delivery.ttn ?? undefined)} />
      </P.Item>
    </>
  )
}

/** «Поломка обладнання ▸» — the order's items (Orders-Basis-Equip) → dialog «Поломка обладнання». */
function BreakdownSubmenu({ kind, order }: { kind: MenuKind; order: Order }) {
  const P = PRIMS[kind]
  const open = useOrderBreakdown((s) => s.open)
  return (
    <P.Sub>
      <P.SubTrigger>
        <Settings />
        Поломка обладнання
      </P.SubTrigger>
      <P.SubContent className="w-[300px]">
        <BreakdownItems kind={kind} order={order} onPick={(itemId) => open({ orderRef: order.number, number: order.number, itemId })} />
      </P.SubContent>
    </P.Sub>
  )
}

/** mounted only while the submenu is open — the items come from the order document */
function BreakdownItems({ kind, order, onPick }: { kind: MenuKind; order: Order; onPick: (itemId: string) => void }) {
  const P = PRIMS[kind]
  const doc = useOrderDoc(order.number)
  const items = doc.data?.items ?? []
  return (
    <>
      <P.Label className="text-xs font-medium text-muted-foreground">Виріб</P.Label>
      {doc.isLoading && <P.Label className="text-xs font-normal text-muted-foreground">Завантаження…</P.Label>}
      {!doc.isLoading && items.length === 0 && <P.Label className="text-xs font-normal text-muted-foreground">У замовленні немає виробів</P.Label>}
      {items.map((i) => (
        <P.Item key={i.id} onSelect={() => onPick(i.id)}>
          {/^наліпк|^стікер/i.test(i.name) ? <Tag /> : <FileText />}
          <span className="truncate">{i.name}</span>
        </P.Item>
      ))}
    </>
  )
}

/** Друковані форми — Orders-Print. «3» / «1 з 3»; none → disabled with a reason. Workers print only labels. */
export function PrintItems({ kind, selected }: { kind: MenuKind; selected: Order[] }) {
  const P = PRIMS[kind]
  const navigate = useNavigate()
  const m = selected.length
  const npOn = useModuleOn()('np')
  const openShipment = useShipmentDialog((s) => s.open)
  const admin = useRole() === 'admin'
  const money = CAPABILITIES[useCurrentUser().role.role].canSeePrices
  const live = selected.filter((o) => !['canceled', 'returned'].includes(o.status) && Number(o.total_price) > 0)
  const count = (n: number) => (n === m ? String(m) : `${n} з ${m}`)
  const print = (form: OrderForm, orders: Order[]) => ({ n: orders.length, run: () => openPrint({ type: 'orders', form, refs: orders.map((o) => o.number) }) })
  const withTtn = selected.filter((o) => o.delivery.type === 'np' && o.delivery.ttn && !o.delivery.manual)
  const free = 'скасоване або на 0 ₴'
  const own = live.filter((o) => !o.super_order_id)
  const forms: Array<{ icon: typeof FileText; title: string; n: number; reason?: string; run: () => void }> = [
    ...(money
      ? [
          { icon: Receipt, title: FORM_LABEL.invoice, ...print('invoice', own), reason: live.length ? `рахунок у зведеному ${live[0].super_order_id}` : free },
          { icon: FileText, title: FORM_LABEL.waybill, ...print('waybill', live), reason: free },
          { icon: Truck, title: FORM_LABEL.ttn, ...print('ttn', live), reason: free },
        ]
      : []),
    { icon: Tag, title: FORM_LABEL.label, ...print('label', selected) },
    ...(npOn ? [{ icon: Barcode, title: 'Маркування ТТН', n: withTtn.length, reason: 'немає ТТН', run: () => openShipment({ type: 'labels', orders: withTtn.map((o) => o.number) }) }] : []),
    ...(money ? [{ icon: ReceiptText, title: FORM_LABEL.receipt, ...print('receipt', selected.filter((o) => o.payment_status === 'paid' && o.payment_method !== 'bank')), reason: 'немає фіскалізованої оплати' }] : []),
  ]
  return (
    <>
      <P.Label className="text-xs font-medium text-muted-foreground">{m > 1 ? `Друк пакетом · для ${m} замовлень` : `Для ${selected[0]?.number ?? ''}`}</P.Label>
      {forms.map((f) => {
        const Icon = f.icon
        return (
          <P.Item key={f.title} disabled={f.n === 0} onSelect={f.run}>
            <Icon />
            {f.n === 0 ? <Two title={f.title} sub={f.reason} /> : f.title}
            {f.n > 0 && <span className="num ml-auto text-xs text-muted-foreground">{count(f.n)}</span>}
          </P.Item>
        )
      })}
      <P.Separator />
      <P.Item disabled={m !== 1} onSelect={() => navigate(`/orders/${selected[0].number}/history`)}>
        <RotateCcw />
        Хронологія змін
      </P.Item>
      {admin && (
        <P.Item onSelect={() => navigate('/system/settings/print')}>
          <Settings />
          Налаштування друку
        </P.Item>
      )}
    </>
  )
}

/** Контекстне меню рядка (Orders-Context). Single-order items are disabled for multiple selection. */
export function ContextItems({ a }: { a: MenuActions }) {
  const navigate = useNavigate()
  const P = PRIMS.context
  const one = a.selected.length === 1 ? a.selected[0] : null
  return (
    <>
      <P.Label className="text-xs font-medium text-muted-foreground">
        {one ? (
          <>
            <span className="mono">{one.number}</span> · {one.customer_name}
          </>
        ) : (
          `${a.selected.length} ${plural(a.selected.length, ['замовлення', 'замовлення', 'замовлень'])} вибрано`
        )}
      </P.Label>
      <P.Item disabled={!one} onSelect={() => one && a.onOpen(one)}>
        <Eye />
        Відкрити
        <span className={kbdClass}>Enter</span>
      </P.Item>
      <P.Item disabled={!one} onSelect={() => one && a.onOpen(one, true)}>
        <SquareArrowOutUpRight />
        Відкрити в новій вкладці
        <span className={kbdClass}>Ctrl ↵</span>
      </P.Item>
      <P.Separator />
      <StatusSubmenu kind="context" a={a} />
      {one ? (
        <AddToMergedItem kind="context" a={a} />
      ) : (
        <P.Item onSelect={a.onMerge}>
          <Merge />
          Обʼєднати у зведене…
        </P.Item>
      )}
      <SendItem kind="context" a={a} />
      <P.Item onSelect={a.onComment}>
        <MessageSquarePlus />
        Додати коментар…
      </P.Item>
      <P.Separator />
      <P.Sub>
        <P.SubTrigger disabled={!one}>
          <FilePlus2 />
          Створити на підставі
          <span className={kbdClass}>F9</span>
        </P.SubTrigger>
        <P.SubContent className="w-72">{one && <BasisItems kind="context" order={one} withLabel={false} />}</P.SubContent>
      </P.Sub>
      <P.Sub>
        <P.SubTrigger>
          <Printer />
          Друковані форми
        </P.SubTrigger>
        <P.SubContent className="w-72">
          <PrintItems kind="context" selected={a.selected} />
        </P.SubContent>
      </P.Sub>
      <P.Separator />
      <P.Item disabled={!one} onSelect={() => one && navigate(`/orders/${one.number}/documents`)}>
        <Link2 />
        Повʼязані документи
      </P.Item>
      <P.Item disabled={!one} onSelect={() => one && navigate(`/orders/${one.number}/history`)}>
        <RotateCcw />
        Хронологія змін
      </P.Item>
    </>
  )
}


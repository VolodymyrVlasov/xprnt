import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ArrowLeft, Banknote, Check, CircleAlert, Clock3, Eye, FilePlus2, Flag, Landmark, Link2, MessageSquare, Printer, ReceiptText, RefreshCw, Repeat, RotateCcw, Send, UserCheck } from 'lucide-react'
import { useEffect, useMemo, useState, useRef } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { ItemsCard, type ItemsCardHandle } from '@/components/order/ItemsCard'
import { getContact, useBranches } from '@/components/order/requisites/api'
import { BranchMega } from '@/components/order/requisites/BranchMega'
import { ChannelMega } from '@/components/order/requisites/ChannelMega'
import { ClientMega } from '@/components/order/requisites/ClientMega'
import { DeadlineMega } from '@/components/order/requisites/DeadlineMega'
import { DeliveryMega } from '@/components/order/requisites/DeliveryMega'
import { branchValue } from '@/components/order/requisites/helpers'
import { MegaMenu, type ReqCell } from '@/components/order/requisites/MegaMenu'
import { PaymentMega } from '@/components/order/requisites/PaymentMega'
import { BankDocs, PaymentPaid, Payments } from '@/components/order/requisites/PaymentPaid'
import { CHANNEL_REQ_LABEL, clientValue, PAYMENT_LABEL, type ReqChannel, type ReqClient, type ReqDelivery, type ReqKey } from '@/components/order/requisites/types'
import { useEmployees } from '@/features/employees/api'
import { fullName } from '@/features/employees/view'
import { HeaderExtra } from '@/components/shared/HeaderExtra'
import { RailStack } from '@/components/shared/RightRail'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useCurrentUser } from '@/features/auth/authStore'
import { OrderBreakdownDialog } from '@/features/equipment/OrderBreakdownDialog'
import { useModuleOn } from '@/features/modules/api'
import { ShipmentDialogs } from '@/features/shipments/dialogs'
import { MergedMega } from '@/features/merged/MergedMega'
import { useMoneyWrites, useOrderMoney } from '@/features/money/api'
import { attempt } from '@/features/money/form'
import { PayDialog } from '@/features/money/PayDialog'
import { ReplaceDialog } from '@/features/prepress/dialogs'
import { canPrepress } from '@/features/prepress/model'
import { ReceiptDialog } from '@/features/money/ReceiptDialog'
import { ReturnDialog } from '@/features/money/ReturnDialog'
import { BasisItems, type MoneyAction, PrintItems } from '@/features/orders/ActionMenus'
import { Calculator } from '@/features/calculator/Calculator'
import { eventOf, MESSAGE_CHANNEL } from '@/features/settings/model'
import type { MessageEvent, OrderMessage } from '@/features/settings/types'
import { ApiError, api } from '@/lib/api'
import { now } from '@/lib/clock'
import { REAL_ORDERS } from '@/lib/env'
import { formatInt, formatMoney, plural } from '@/lib/format'
import { CAPABILITIES, rolesOf } from '@/lib/permissions'
import { EDITABLE_STATUSES, ORDER_STATUS_LABEL, stageIndex, stateOptions } from '@/lib/status'
import { cn } from '@/lib/utils'
import type { OrderStatus, SalesChannel } from '@/types'
import type { DocItem, OrderDoc } from '@/types/orderDoc'

import { useDocWrites, useOrderDoc } from './api'
import { CommentsSheet } from './CommentsSheet'
import { QuoteDialog } from './QuoteDialog'
import { openOrderSend } from '@/features/order-send/api'
import { sendBlock } from '@/features/order-send/model'

import { CancelDialog, NotifyDialog, ReprintDialog, StateBackDialog, type WriteOff } from './dialogs'
import { StateButtons, StateStepper } from './StateControls'

const SALES_TO_REQ: Partial<Record<SalesChannel, ReqChannel>> = { viber: 'viber', telegram: 'telegram', email: 'email', offline: 'office' }
const REQ_TO_SALES: Record<ReqChannel, SalesChannel> = { viber: 'viber', telegram: 'telegram', email: 'email', phone: 'offline', office: 'offline' }

/** Order document /orders/:id (Order-Detail…): the same components as the new-order form. */
export function OrderDocPage() {
  const { id = '' } = useParams()
  const ref = decodeURIComponent(id)
  const navigate = useNavigate()
  const q = useOrderDoc(ref)

  if (q.isError)
    return (
      <section className="mt-2 rounded-lg border bg-card">
        <StateBlock
          className="min-h-[420px]"
          tone="error"
          icon={<CircleAlert />}
          title={q.error instanceof ApiError && q.error.status === 404 ? `Замовлення ${ref} не знайдено` : 'Не вдалося завантажити замовлення'}
          text={q.error instanceof ApiError ? q.error.detail : undefined}
        >
          <Button variant="outline" onClick={() => navigate('/orders')}>
            <ArrowLeft />
            До журналу
          </Button>
        </StateBlock>
      </section>
    )
  if (!q.data)
    return (
      <div className="flex flex-1 flex-col gap-4" aria-busy>
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-[60px] w-full" />
        <Skeleton className="w-full flex-1" />
      </div>
    )
  return <OrderDocument key={q.data.number} doc={q.data} />
}

function OrderDocument({ doc }: { doc: OrderDoc }) {
  const navigate = useNavigate()
  const location = useLocation()
  const user = useCurrentUser()
  const role = user.role.role
  // an order of another branch opens from the card of the client, only to look at
  const fiscal = useModuleOn()('kasa')
  const caps = doc.view_only ? { ...CAPABILITIES[role], canEditOrder: false } : CAPABILITIES[role]
  const me = `${user.name} ${user.lastname ?? ''}`.trim()
  const writes = useDocWrites(doc.number)
  const executor = !doc.view_only && (role === 'prepress' || role === 'postpress')
  const accepted = Boolean(doc.manager_id)
  const canEdit = caps.canEditOrder && EDITABLE_STATUSES.includes(doc.status) && accepted
  const inWork = stageIndex(doc.status) >= stageIndex('execution')

  const [open, setOpen] = useState<ReqKey | null>(null)
  const [back, setBack] = useState<OrderStatus | null>(null)
  const [cancel, setCancel] = useState(false)
  const [notify, setNotify] = useState<{ event: MessageEvent; message: OrderMessage } | null>(null)
  const [reprint, setReprint] = useState(() => Boolean((location.state as { reprint?: boolean } | null)?.reprint) && stageIndex(doc.status) >= stageIndex('printed'))
  // an order with messages opens with them on top, so nothing is missed
  const [chat, setChat] = useState(() => {
    const s = location.state as { reprint?: boolean; money?: MoneyAction } | null
    return !s?.reprint && !s?.money && doc.comments.some((c) => !c.system)
  })
  const itemsRef = useRef<ItemsCardHandle>(null)
  const [replacing, setReplacing] = useState<number | null>(null)
  const [quote, setQuote] = useState(false)
  const [basisOpen, setBasisOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // «Створити на підставі» of the journal opens the same dialogs
  const [posting, setPosting] = useState<MoneyAction | null>(() => (location.state as { money?: MoneyAction } | null)?.money ?? null)
  const money = useOrderMoney(doc.number, caps.canEditOrder).data
  const moneyWrites = useMoneyWrites()

  // ---- client (contact + payer) ----
  const contactQ = useQuery({ queryKey: ['clients', 'contact', doc.client.contact_id], queryFn: () => getContact(doc.client.contact_id!), enabled: Boolean(doc.client.contact_id) })
  const reqClient: ReqClient | null = contactQ.data ? { contact: contactQ.data, payerCompanyId: doc.client.payer_company_id } : null
  const phone = contactQ.data?.points.find((p) => p.kind === 'phone')?.value ?? null

  // ---- requisites as the form sees them ----
  const branches = useBranches().data
  const delivery: ReqDelivery = useMemo(
    () => ({
      type: doc.delivery.type,
      city: doc.delivery.type === 'np' ? doc.delivery.city : null,
      warehouse: doc.delivery.type === 'np' ? doc.delivery.point : null,
      address: doc.delivery.type === 'taxi' ? doc.delivery.point : null,
      time: null,
      payer: 'recipient',
      recipient: doc.contact_name === 'приватна особа' ? doc.customer_name : doc.contact_name,
      phone: phone ?? '',
      comment: '',
    }),
    [doc.delivery, doc.contact_name, doc.customer_name, phone],
  )
  const overdue = Boolean(doc.finish_at && new Date(doc.finish_at).getTime() <= now().getTime() && !['successful', 'canceled', 'returned', 'shipped'].includes(doc.status))
  // paid through the super-order: one invoice there, nothing to choose here
  const merged = doc.merged && !doc.merged.ownPayment ? doc.merged : null
  const cells: ReqCell[] = [
    { key: 'client', label: 'Контакт · Платник', flex: 2, value: reqClient ? clientValue(reqClient) : `${doc.contact_name === 'приватна особа' ? doc.customer_name : `${doc.contact_name} · ${doc.customer_name}`}` },
    { key: 'payment', label: 'Оплата', flex: 1, value: merged ? `Зведене ${merged.number}` : doc.payment_method ? PAYMENT_LABEL[doc.payment_method] : null },
    {
      key: 'delivery',
      label: 'Доставка',
      flex: 1,
      value: doc.delivery.type === 'np' ? `Нова Пошта · ${doc.delivery.city}, ${doc.delivery.point}` : doc.delivery.type === 'pickup' ? `Самовивіз · ${doc.delivery.point}` : `Таксі · ${doc.delivery.point}`,
    },
    ...((branches?.length ?? 0) > 1 ? [{ key: 'branch' as const, label: 'Філія', flex: 1.2, value: branchValue(branches, doc.branch_id, doc.production_branch_id) }] : []),
    { key: 'deadline', label: 'Дедлайн', flex: 1, value: doc.finish_at ? <span className="num">{format(new Date(doc.finish_at), doc.deadline_has_time ? 'dd.MM · HH:mm' : 'dd.MM')}</span> : null, danger: overdue },
    { key: 'channel', label: 'Канал звернення', flex: 1, value: doc.channel === 'site' ? 'Сайт' : SALES_TO_REQ[doc.channel] ? CHANNEL_REQ_LABEL[SALES_TO_REQ[doc.channel]!] : doc.channel },
  ]

  const save = async (b: Record<string, unknown>) => {
    try {
      await writes.requisites(b)
    } catch (e) {
      toast.error('Не вдалося зберегти', { description: e instanceof ApiError ? e.detail : undefined })
    }
  }

  // ---- states ----
  const opts = stateOptions(rolesOf(user), { status: doc.status, payment_status: doc.payment_status, on_contract: doc.on_contract, start_block: doc.start_block, in_merged: Boolean(doc.merged), print_block: doc.print_block, imposed: REAL_ORDERS || doc.items.every((i) => i.imposeOk) })
  const readyCount = doc.items.filter((i) => i.ready).length
  const allReady = doc.items.length > 0 && readyCount === doc.items.length && stageIndex(doc.status) >= stageIndex('execution') && stageIndex(doc.status) < stageIndex('done')
  // the state is changed whether the client is told or not
  const offerMessage = async (status: OrderStatus) => {
    const event = eventOf(status, doc.delivery.type)
    // the calculation has become an order: the client confirms it
    if (!event && caps.canEditOrder && (doc.status === 'calculation' || doc.status === 'remind') && !sendBlock({ ...doc, status })) return openOrderSend({ order: doc.number, offer: true })
    if (!event || !caps.canEditOrder || doc.is_reprint) return
    const message = await writes.message(event).catch(() => null)
    if (message?.mode === 'manual') setNotify({ event, message })
  }
  const move = async (status: OrderStatus, extra?: { reason: string; comment: string; notify?: string[]; writeOff?: WriteOff }) => {
    const from = doc.status
    setBusy(true)
    try {
      // a paid order goes on into work by itself
      const { status: to } = await writes.status({ status, ...extra })
      toast.success(`Стан змінено: ${ORDER_STATUS_LABEL[from]} → ${ORDER_STATUS_LABEL[to]}`, { duration: 5000 })
      await offerMessage(status)
      return true
    } catch (e) {
      toast.error('Стан не змінено', { description: e instanceof ApiError ? e.detail : undefined })
      return false
    } finally {
      setBusy(false)
    }
  }
  const people = [
    ...(doc.manager_name && doc.manager_name !== me ? [{ id: `m-${doc.manager_id}`, name: doc.manager_name, role: 'менеджер' }] : []),
    ...doc.executor_names.filter((n) => n !== me).map((n, i) => ({ id: `e-${doc.executor_ids[i] ?? i}`, name: n, role: 'виконавець' })),
  ]

  const accept = async () => {
    setBusy(true)
    try {
      await api.post(`/orders/${encodeURIComponent(doc.number)}/accept`)
      await writes.requisites({}).catch(() => undefined)
      toast.success(`Замовлення ${doc.number} прийнято`, { description: 'Ви — відповідальний менеджер' })
      if (!sendBlock(doc)) openOrderSend({ order: doc.number, offer: true })
    } catch (e) {
      toast.error('Не вдалося прийняти замовлення', { description: e instanceof ApiError ? e.detail : undefined })
    } finally {
      setBusy(false)
    }
  }

  // «Передрук (брак)…» from the journal arrives as navigation state (the dialog opens on mount)
  useEffect(() => {
    const s = location.state as { reprint?: boolean; money?: MoneyAction } | null
    if (s?.reprint || s?.money) navigate(location.pathname, { replace: true, state: null })
  }, [location.state, location.pathname, navigate])

  // F9 — «Створити на підставі»
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F9') {
        e.preventDefault()
        setBasisOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ---- summary ----
  const lineDiscounts = doc.items.reduce((s, i) => s + i.discount, 0)
  const total = Number(doc.total_price)
  const part = money && money.received > 0 && money.due > 0 ? `Сплачено ${formatMoney(money.received).replace(/\s₴$/u, '')} із ${formatMoney(money.total)}` : null
  const canPay = caps.canEditOrder && !merged && !doc.reprint_of && !['canceled', 'returned'].includes(doc.status) && Boolean(money && money.due > 0)
  const check = async () => {
    setBusy(true)
    await attempt('Не вдалося перевірити оплату')(moneyWrites.check(doc.number), (r) => {
      if (r.payment) toast.success(`Оплату знайдено: ${formatMoney(r.payment.amount)}`)
      else toast('Оплату ще не отримано')
    })
    setBusy(false)
  }
  const payTag = doc.reprint_of ? 'Без оплати' : doc.payment_status === 'paid' ? 'Оплачено' : merged ? `У зведеному ${merged.number}` : (part ?? (doc.on_contract ? 'За договором' : 'Очікує оплати'))

  const employees = useEmployees()
  const staff = [...new Set([doc.manager_name, ...doc.executor_names, ...(employees.data?.employees ?? []).map(fullName)].filter((x): x is string => Boolean(x)))]

  return (
    <>
      {doc.reprint_of && (
        <HeaderExtra>
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-warning/60 bg-warning-soft px-2 text-[13px] font-medium text-warning">
                <Repeat className="size-3.5" />
                Передрук
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="flex w-72 flex-col gap-1.5 text-[13px]">
              <span className="font-semibold">Передрук (брак)</span>
              <span>
                Оригінал:{' '}
                <a href={`/orders/${doc.reprint_of.number}`} onClick={(e) => (e.preventDefault(), navigate(`/orders/${doc.reprint_of!.number}`))}>
                  {doc.reprint_of.number}
                </a>
              </span>
              <span>Причина: {doc.reprint_of.reason}</span>
              <span>Відповідальний: {doc.reprint_of.responsible}</span>
              {doc.reprint_of.loss > 0 && <span>Собівартість втрат: {formatMoney(doc.reprint_of.loss)}</span>}
            </PopoverContent>
          </Popover>
        </HeaderExtra>
      )}

      {/* ---- action row: state buttons · stepper · icons ---- */}
      <div className="flex min-h-9 flex-none items-center gap-4 phone:flex-wrap phone:gap-x-2 phone:gap-y-3">
        {!accepted && caps.canEditOrder ? (
          <Button size="main" onClick={accept} disabled={busy}>
            <UserCheck />
            Прийняти
          </Button>
        ) : doc.view_only ? (
          <span className="inline-flex h-9 flex-none items-center gap-2 rounded-md bg-muted px-3 text-[13px] text-muted-foreground">
            <Eye className="size-4" />
            Лише перегляд · {branchValue(branches, doc.branch_id, doc.production_branch_id)}
          </span>
        ) : (
          <StateButtons
            back={opts.back}
            forward={opts.forward}
            busy={busy}
            pulse={allReady}
            canCancel={caps.canEditOrder && !['successful', 'canceled', 'returned'].includes(doc.status)}
            onCancel={() => setCancel(true)}
            onPick={(s, dir) => (dir === 'back' ? setBack(s) : s === 'paid' && canPay ? setPosting('pay') : void move(s))}
          />
        )}
        <StateStepper status={doc.status} />
        {readyCount > 0 && stageIndex(doc.status) < stageIndex('done') && (
          <span className="num flex-none text-[13px] text-success">
            {readyCount} з {doc.items.length} готово
          </span>
        )}
        <div className="flex flex-none items-center gap-1 phone:ml-auto" aria-label="Дії із замовленням">
          <DropdownMenu open={basisOpen && !doc.view_only} onOpenChange={setBasisOpen}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" disabled={doc.view_only} aria-label="Створити на підставі · F9" title="Створити на підставі · F9">
                <FilePlus2 />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80">
              <BasisItems kind="dropdown" order={doc} onReprint={() => setReprint(true)} onMoney={setPosting} />
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Друковані форми" title="Друковані форми">
                <Printer />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              {doc.status === 'calculation' && <DropdownMenuItem onSelect={() => setQuote(true)}>Комерційна пропозиція</DropdownMenuItem>}
              <PrintItems kind="dropdown" selected={[doc]} />
            </DropdownMenuContent>
          </DropdownMenu>
          {caps.canEditOrder && !doc.view_only && (
            <Button variant="ghost" size="icon" disabled={Boolean(sendBlock(doc))} aria-label="Надіслати клієнту" title={sendBlock(doc) ? `Надіслати клієнту: ${sendBlock(doc)}` : 'Надіслати клієнту'} onClick={() => openOrderSend({ order: doc.number })}>
              <Send />
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label="Повʼязані документи" title="Повʼязані документи" onClick={() => navigate(`/orders/${doc.number}/documents`)}>
            <Link2 />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Хронологія змін" title="Хронологія змін" onClick={() => navigate(`/orders/${doc.number}/history`)}>
            <RotateCcw />
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 phone:flex-none phone:gap-3">
        <MegaMenu
          cells={cells}
          open={open}
          onOpenChange={setOpen}
          onAdd={canEdit && !(inWork && !executor) ? () => itemsRef.current?.add() : undefined}
          right={
            !executor && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <label className="flex items-center gap-2 text-[13px] whitespace-nowrap">
                    <Flag className={cn('size-4', doc.is_urgent ? 'text-destructive' : 'text-muted-foreground')} />
                    Терміново
                    <Switch checked={doc.is_urgent} disabled={!caps.canEditOrder || doc.status !== 'calculation'} onCheckedChange={(v) => void save({ is_urgent: v })} aria-label="Терміново" />
                  </label>
                </TooltipTrigger>
                {doc.status !== 'calculation' && <TooltipContent>«Терміново» змінюється лише в стані «Розрахунок»</TooltipContent>}
              </Tooltip>
            )
          }
        >
          {open === 'client' &&
            (reqClient ? (
              <ClientMega
                value={reqClient}
                editable={canEdit}
                onChange={(c) => void save({ contact_id: c.contact.id, payer_company_id: c.payerCompanyId })}
                onCreate={(kind) => navigate(`/clients/new?kind=${kind}`, { state: { returnTo: `/orders/${doc.number}` } })}
                onOpenCard={(path) => navigate(path, { state: { returnTo: `/orders/${doc.number}` } })}
              />
            ) : (
              <span className="text-[13px] text-muted-foreground">Контакт не привʼязано</span>
            ))}
          {open === 'payment' &&
            (merged ? (
              <MergedMega info={merged} order={{ id: doc.id, number: doc.number, sum: Number(doc.total_price) }} editable={caps.canEditOrder} />
            ) : doc.payment_status !== 'pending' ? (
              money ? <PaymentPaid order={doc} money={money} editable={caps.canEditOrder} onReceipt={() => setPosting('receipt')} /> : <span className="text-[13px] text-muted-foreground">Оплачено</span>
            ) : (
              <PaymentMega
                method={doc.payment_method}
                organizationId={doc.company_id}
                editable={canEdit}
                onChange={(p) => void save({ payment_method: p.method, organization_id: p.organizationId })}
                badge={<span className="inline-flex h-6 items-center gap-1 rounded-sm border px-2 text-xs font-medium text-muted-foreground"><Clock3 className="size-3" />{doc.reprint_of ? 'Без оплати' : (part ?? 'Очікує оплати')}</span>}
                action={
                  canPay && (
                    <span className="flex items-center gap-1">
                      <Button variant="ghost" size="sm" disabled={busy} onClick={() => void check()}>
                        <RefreshCw />
                        Перевірити оплату
                      </Button>
                      <Button size="sm" onClick={() => setPosting('pay')}>
                        <Banknote />
                        Провести оплату
                      </Button>
                    </span>
                  )
                }
                methodAction={(m) => (
                  <span title={m === 'bank' ? 'Рахунок-фактура' : m === 'cash' ? 'Чек у касі' : m === 'card' ? 'Термінал' : 'Посилання на оплату'} className="grid size-7 place-items-center rounded-md border bg-background text-muted-foreground [&_svg]:size-3.5">
                    {m === 'bank' ? <Landmark /> : <ReceiptText />}
                  </span>
                )}
                footer={
                  <>
                    <div className="mt-1 grid grid-cols-3 phone:grid-cols-1 gap-2 rounded-md bg-muted px-3 py-2.5">
                      <Stat label="До сплати" value={formatMoney(money?.due ?? total)} strong />
                      <Stat label="Надійшло" value={formatMoney(money?.received ?? 0)} />
                      <Stat label="Фіскалізовано" value={formatMoney(money?.fiscalized ?? 0)} />
                    </div>
                    {money && money.missing > 0 && caps.canEditOrder && (
                      <Button variant="outline" size="sm" onClick={() => setPosting('receipt')}>
                        <ReceiptText />
                        {fiscal ? 'Фіскалізувати чек' : 'Внести чек'}
                      </Button>
                    )}
                    {money && <Payments money={money} editable={caps.canEditOrder} />}
                    {doc.payment_method === 'bank' && caps.canSeePrices && <BankDocs number={doc.number} />}
                  </>
                }
              />
            ))}
          {open === 'delivery' && (
            <DeliveryMega
              value={delivery}
              total={total}
              orderNumber={doc.number}
              editable={canEdit}
              branchId={doc.branch_id}
              productionBranchId={doc.production_branch_id}
              doc={{
                ttn: doc.delivery.ttn,
                manualTtn: Boolean(doc.delivery.manual),
                stage: deliveryStage(doc, allReady),
                staff: caps.canEditOrder,
              }}
              onChange={(d) =>
                void save({
                  delivery: {
                    type: d.type,
                    ttn: doc.delivery.ttn,
                    city: d.type === 'np' ? d.city : 'Київ',
                    point: d.type === 'np' ? d.warehouse : d.type === 'pickup' ? null : d.address,
                  },
                })
              }
            />
          )}
          {open === 'branch' && (
            <BranchMega
              branchId={doc.branch_id}
              productionBranchId={doc.production_branch_id}
              items={doc.items}
              order={doc.number}
              onBranch={canEdit ? (id) => void save({ branch_id: id }) : undefined}
              onProduction={caps.canEditOrder && accepted && stageIndex(doc.status) >= 0 && stageIndex(doc.status) < stageIndex('printing') ? (id) => void save({ production_branch_id: id }) : undefined}
            />
          )}
          {open === 'deadline' && (
            <DeadlineMega
              value={doc.finish_at}
              onChange={(iso) => void save({ finish_at: iso })}
              items={doc.items}
              order={doc.number}
              branches={{ branchId: doc.branch_id, productionBranchId: doc.production_branch_id }}
              statusLabel={ORDER_STATUS_LABEL[doc.status]}
              editable={caps.canEditOrder && accepted && !['successful', 'canceled', 'returned'].includes(doc.status)}
            />
          )}
          {open === 'channel' && <ChannelMega value={SALES_TO_REQ[doc.channel] ?? null} onChange={(c) => (void save({ channel: REQ_TO_SALES[c] }), setOpen(null))} editable={canEdit && doc.channel !== 'site'} />}
        </MegaMenu>

        <ItemsCard
          ref={itemsRef}
          items={doc.items}
          onChange={(xs) => void writes.items(xs as DocItem[]).catch((e: unknown) => toast.error('Вироби не збережено', { description: e instanceof ApiError ? e.detail : undefined }))}
          showPrices={caps.canSeePrices}
          editable={canEdit}
          locked={inWork && !executor}
          reportLinks={(i) => ({ preflight: `/preflight/${doc.number}-${i + 1}`, imposition: `/imposition/${doc.number}-${i + 1}` })}
          replaceLayout={(it, i) =>
            // the file may be changed until the printing starts; a design of the editor only before the work
            canPrepress(rolesOf(user)) && !doc.view_only && stageIndex(doc.status) >= 0 && stageIndex(doc.status) < stageIndex('printing') && it.files.layout && !it.files.layouts
              ? () => setReplacing(i)
              : undefined
          }
          renderRowExtra={(it) =>
            executor && stageIndex(doc.status) >= stageIndex('execution') ? (
              <button
                type="button"
                aria-label={(it as DocItem).ready ? 'Виріб готовий — повернути в роботу' : 'Позначити виріб готовим'}
                title={(it as DocItem).ready ? 'Готово' : 'В роботі'}
                aria-pressed={Boolean((it as DocItem).ready)}
                onClick={() => void writes.itemReady(it.id, !(it as DocItem).ready)}
                className={cn(
                  'grid size-8 flex-none cursor-pointer place-items-center rounded-full border',
                  (it as DocItem).ready ? 'border-success bg-success text-white' : 'bg-background text-muted-foreground hover:text-foreground',
                )}
              >
                {(it as DocItem).ready ? <Check className="size-4" strokeWidth={3} /> : <Clock3 className="size-4" />}
              </button>
            ) : (it as DocItem).ready ? (
              <span className="inline-flex h-6 items-center gap-1 rounded-sm bg-success-soft px-2 text-xs font-medium text-success">
                <Check className="size-3.5" />
                Готово
              </span>
            ) : null
          }
          renderAddPanel={(ctx) => (
            <Calculator
              ctx={ctx}
              showPrices={caps.canSeePrices}
              canDiscount
              // «Понизити стан…» → the return dialog to the last stage before production
              onDowngrade={caps.canEditOrder ? () => setBack(opts.back.find((b) => EDITABLE_STATUSES.includes(b.status) && !b.disabled)?.status ?? opts.back[0]?.status ?? null) : undefined}
            />
          )}
        />

        {caps.canSeePrices && (
          <section aria-label="Підсумок" className="flex h-[76px] flex-none items-center justify-between gap-6 rounded-lg border bg-card px-5 py-3 phone:gap-3 phone:px-3">
            <Stat label="Сума" value={formatMoney(total + (doc.baf?.discount ?? 0) + lineDiscounts)} />
            {Boolean(doc.baf?.discount) && <Stat label="Ціна з BAF" value={`−${formatMoney(doc.baf!.discount!)}`} />}
            <Stat label="Ручна знижка" value={lineDiscounts ? `−${formatMoney(lineDiscounts)}` : formatMoney(0)} />
            <div className="flex flex-col items-end">
              <span className={cn('flex items-center gap-1 text-xs leading-4', payTag === 'Оплачено' ? 'text-success' : 'text-muted-foreground')}>
                {payTag === 'Оплачено' && <Check className="size-3.5" />}
                {payTag}
              </span>
              <span className="num text-[22px] leading-[30px] font-semibold">{formatMoney(total)}</span>
            </div>
          </section>
        )}
      </div>

      <RailStack tabs={[{ label: 'Коментарі', icon: MessageSquare, badge: doc.comments.filter((c) => !c.system).length || undefined, onClick: () => setChat(true) }]} />
      {quote && <QuoteDialog doc={doc} contactName={contactQ.data?.name ?? doc.contact_name} open onOpenChange={setQuote} />}
      <CommentsSheet open={chat} onOpenChange={setChat} number={doc.number} comments={doc.comments} me={me} onSend={writes.comment} />

      <StateBackDialog
        target={back}
        people={people}
        onClose={() => setBack(null)}
        onConfirm={async (b) => {
          const ok = await move(back!, b)
          if (ok) setBack(null)
        }}
      />
      <CancelDialog
        order={doc.number}
        open={cancel}
        onClose={() => setCancel(false)}
        onConfirm={async (b) => {
          const ok = await move('canceled', b)
          if (ok) setCancel(false)
        }}
      />
      {notify && (
        <NotifyDialog
          {...notify}
          number={doc.number}
          name={contactQ.data?.name ?? doc.contact_name}
          onClose={() => setNotify(null)}
          onSend={async (channel, text) => {
            try {
              await writes.notify(channel, text)
              toast.success(`Повідомлення надіслано (${MESSAGE_CHANNEL[channel]})`)
              setNotify(null)
            } catch (e) {
              toast.error('Повідомлення не надіслано', { description: e instanceof ApiError ? e.detail : undefined })
            }
          }}
        />
      )}
      {reprint && (
        <ReprintDialog
          doc={doc}
          open
          staff={staff}
          onClose={() => setReprint(false)}
          onCreate={async (b) => {
            try {
              const r = await writes.reprint(b)
              setReprint(false)
              toast.success(`Створено передрук ${r.number}`, { description: `${formatInt(b.items.length)} ${plural(b.items.length, ['позиція', 'позиції', 'позицій'])} · до сплати 0 ₴` })
              navigate(`/orders/${r.number}`)
            } catch (e) {
              toast.error('Передрук не створено', { description: e instanceof ApiError ? e.detail : undefined })
            }
          }}
        />
      )}
      {replacing !== null && doc.items[replacing] && (
        <ReplaceDialog
          r={{ id: `${doc.number}-${replacing + 1}`, order: doc.number, client: doc.customer_name, item: doc.items[replacing].name, qty: doc.items[replacing].qty, unit: doc.items[replacing].unit, file: doc.items[replacing].files.layout ?? '' }}
          onClose={() => setReplacing(null)}
        />
      )}
      <OrderBreakdownDialog />
      <ShipmentDialogs />
      {posting === 'pay' && money && money.due > 0 && <PayDialog money={money} onClose={() => setPosting(null)} />}
      {posting === 'receipt' && money && <ReceiptDialog order={money} onClose={() => setPosting(null)} />}
      {posting === 'return' && <ReturnDialog orderRef={doc.number} onClose={() => setPosting(null)} />}
    </>
  )
}

/** tracking strip position of the delivery (NP: created → … → received; pickup / taxi: 3 steps) */
function deliveryStage(doc: OrderDoc, allReady: boolean) {
  const st = stageIndex(doc.status)
  if (doc.delivery.type === 'np') return !doc.delivery.ttn ? 0 : doc.status === 'successful' ? 5 : doc.status === 'shipped' ? 3 : 1
  // made in another branch: «Їде у філію» once the workshop has finished every item
  if (doc.delivery.type === 'pickup' && doc.branch_id !== doc.production_branch_id) return doc.status === 'successful' ? 4 : st >= stageIndex('done') ? 3 : allReady ? 2 : 1
  return doc.status === 'successful' ? 3 : st >= stageIndex('done') ? 2 : 1
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex flex-col">
      <span className="text-xs leading-4 whitespace-nowrap text-muted-foreground">{label}</span>
      <span className={cn('num', strong && 'text-[17px] font-semibold')}>{value}</span>
    </div>
  )
}

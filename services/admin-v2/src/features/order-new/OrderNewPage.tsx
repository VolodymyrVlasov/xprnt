import { useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Calculator as CalculatorIcon, Check, Flag, LoaderCircle, Pencil, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { type PathValue, useForm, useWatch } from 'react-hook-form'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'

import { ItemsCard } from '@/components/order/ItemsCard'
import { BranchMega } from '@/components/order/requisites/BranchMega'
import { ChannelMega } from '@/components/order/requisites/ChannelMega'
import { ClientMega } from '@/components/order/requisites/ClientMega'
import { DeadlineMega } from '@/components/order/requisites/DeadlineMega'
import { DeliveryMega } from '@/components/order/requisites/DeliveryMega'
import { branchValue, deliveryComplete, emptyDelivery, planItems } from '@/components/order/requisites/helpers'
import { MegaMenu, type ReqCell } from '@/components/order/requisites/MegaMenu'
import { PaymentMega } from '@/components/order/requisites/PaymentMega'
import { getContact, useBranches, useOrganizations } from '@/components/order/requisites/api'
import { CHANNEL_REQ_LABEL, clientValue, defaultPayer, PAYMENT_LABEL, type ReqClient, type ReqKey, type Requisites } from '@/components/order/requisites/types'
import type { OrderItem } from '@/components/order/types'
import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { useCurrentUser } from '@/features/auth/authStore'
import { useBranchScope } from '@/features/branches/scope'
import { companyFor } from '@/features/companies/model'
import { useDiscountLimits } from '@/features/settings/api'
import { maxDiscount } from '@/features/settings/model'
import { api, ApiError } from '@/lib/api'
import type { BafOrderView } from '@/features/baf/types'
import { useReady } from '@/features/production/api'
import type { OrderBranches } from '@/features/production/types'
import { now } from '@/lib/clock'
import { formatMoney } from '@/lib/format'
import { CAPABILITIES } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import type { Order, SalesChannel } from '@/types'

import { Calculator } from '@/features/calculator/Calculator'
import { Sum } from '@/features/baf/BafOrderPage'
import { useCart } from '@/features/products/cart'

import { type BafSource, bafDiscount, bafSource, keepLines, waiting } from './baf'
import { DRAFT_KEY } from './draft'
import { MissingDialog } from './MissingDialog'

interface Discount {
  kind: 'pct' | 'uah'
  value: number
  reason: string
}

interface FormValues extends Requisites {
  items: OrderItem[]
  discount: Discount | null
  baf: BafSource | null
  /** null — the chosen branch of the header or the main one of the manager */
  branchId: string | null
  /** null — the branch that hands over, or the first one with the needed machines */
  productionBranchId: string | null
}

const DEFAULTS: FormValues = {
  client: null,
  payment: null,
  organizationId: null,
  delivery: null,
  deadline: null,
  channel: null,
  urgent: false,
  items: [],
  discount: null,
  baf: null,
  branchId: null,
  productionBranchId: null,
}

// ---- Zod: what «Оформити» and «Зберегти як розрахунок» need (logic/08 «Щоб оформити») ----
const itemOk = (i: OrderItem) => i.layoutOk && i.preflightOk
const placeSchema = z.object({
  client: z.object({ contact: z.object({ id: z.string() }) }, { message: 'client' }),
  delivery: z.any().refine(deliveryComplete, 'delivery'),
  deadline: z.string({ message: 'deadline' }),
  payment: z.string({ message: 'payment' }),
  channel: z.string({ message: 'channel' }),
  items: z.array(z.any()).min(1, 'items').refine((xs: OrderItem[]) => xs.every(itemOk), 'layouts'),
})
const quoteSchema = z.object({
  client: z.object({ contact: z.object({ id: z.string() }) }, { message: 'client' }),
  items: z.array(z.any()).min(1, 'items'),
})

const CHANNEL_TO_SALES: Record<NonNullable<Requisites['channel']>, SalesChannel> = { viber: 'viber', telegram: 'telegram', email: 'email', phone: 'offline', office: 'offline' }

/** Нове замовлення (screens/08-order-new, logic/08-order-new.md, mega-menus logic/09). */
export function OrderNewPage() {
  const user = useCurrentUser()
  const caps = CAPABILITIES[user.role.role]
  if (!caps.canCreateOrder) return <ForbiddenPage />
  return <OrderNewForm canSeePrices={caps.canSeePrices} />
}

function OrderNewForm({ canSeePrices }: { canSeePrices: boolean }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const user = useCurrentUser()
  const form = useForm<FormValues>({ defaultValues: DEFAULTS })
  const v = useWatch({ control: form.control }) as FormValues
  // top-level keys only, so FormValues[K] is the exact path value (RHF's PathValue can't infer it generically)
  const set = <K extends keyof FormValues>(k: K, val: FormValues[K]) => form.setValue(k, val as PathValue<FormValues, K>, { shouldDirty: true })

  const [open, setOpen] = useState<ReqKey | null>(null)
  const [missing, setMissing] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const [focusItem, setFocusItem] = useState<string | null>(null)
  const [busy, setBusy] = useState<'place' | 'quote' | null>(null)

  // who sells: chosen by hand, else the default one that takes this way of payment
  const orgs = useOrganizations().data ?? []
  const branches = useBranches().data
  const seller = orgs.find((o) => o.id === v.organizationId) ?? companyFor(orgs, undefined, v.payment)
  const items = v.items ?? []
  const sum = items.reduce((s, i) => s + i.price, 0)
  const lineDiscounts = items.reduce((s, i) => s + i.discount, 0)
  const baf = v.baf ?? null
  const left = waiting(baf)
  // the price of an old order is agreed: only «Сума як у BAF» changes the calculated one
  const manual = lineDiscounts + (baf ? bafDiscount(baf, sum - lineDiscounts) : v.discount ? (v.discount.kind === 'pct' ? Math.round((sum * v.discount.value) / 100) : v.discount.value) : 0)
  const total = Math.max(0, sum - manual)
  const dirty = form.formState.isDirty || items.length > 0
  const overdue = Boolean(v.deadline && new Date(v.deadline).getTime() <= now().getTime())

  // the deadline follows «Найближчий час готовності» until the manager sets another one
  const [ownDeadline, setOwnDeadline] = useState(false)
  const { home } = useBranchScope()
  const branchId = v.branchId ?? home
  const asked: OrderBranches = { branchId: branchId ?? undefined, productionBranchId: v.productionBranchId ?? undefined }
  const ready = useReady(planItems(items), undefined, asked).data
  const readyAt = ready?.readyAt
  const productionBranchId = v.productionBranchId ?? (items.length ? ready?.productionBranchId : undefined) ?? branchId
  const nearest = readyAt && items.length ? new Date(readyAt).toISOString() : null
  useEffect(() => {
    if (!ownDeadline) form.setValue('deadline', nearest)
  }, [form, nearest, ownDeadline])

  const cancel = () => (dirty ? setConfirmClose(true) : navigate(-1))

  // Esc on the form = «Скасувати» (mega-menus and dialogs handle their own Esc first)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || open || document.querySelector('[role="dialog"][data-state="open"]')) return
      const t = e.target as HTMLElement
      if (t.closest('input, textarea')) return
      cancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const contactPhone = (c: ReqClient['contact'] | undefined) => c?.points.find((p) => p.kind === 'phone')?.value ?? ''
  const pickClient = (c: ReqClient) => {
    set('client', c)
    // pre-fill the delivery recipient from the contact
    if (v.delivery && !v.delivery.recipient) set('delivery', { ...v.delivery, recipient: c.contact.name, phone: contactPhone(c.contact) })
  }
  const contact = v.client ? { name: v.client.contact.name, phone: contactPhone(v.client.contact) } : null

  // «Створити контакт / компанію» and the card pencils open separate screens: the draft is kept and
  // restored on return; the client screen sends back `pick` with the created / edited contact.
  const location = useLocation()
  const leaveTo = (path: string) => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(form.getValues()))
    navigate(path, { state: { returnTo: '/orders/new' } })
  }
  const restored = useRef(false)
  useEffect(() => {
    if (restored.current) return
    restored.current = true
    const raw = sessionStorage.getItem(DRAFT_KEY)
    const pick = (location.state as { pick?: { contactId: string; payerCompanyId?: string | null } } | null)?.pick
    if (raw) {
      sessionStorage.removeItem(DRAFT_KEY)
      form.reset({ ...DEFAULTS, ...(JSON.parse(raw) as Partial<FormValues>) }, { keepDefaultValues: true })
    }
    if (pick)
      void getContact(pick.contactId).then((c) => {
        set('client', { contact: c, payerCompanyId: pick.payerCompanyId !== undefined ? pick.payerCompanyId : defaultPayer(c) })
        toast.success(`«${c.name}» підставлено в замовлення`)
      })
    if (raw || pick) navigate(location.pathname, { replace: true, state: null })
  }, [form, location.state, location.pathname, navigate]) // eslint-disable-line react-hooks/exhaustive-deps
  // ?baf= — an order imported from BAF: what is known of it is filled in once
  const [params, setParams] = useSearchParams()
  const bafId = params.get('baf')
  const from = useRef<string | null>(null)
  useEffect(() => {
    if (!bafId || from.current === bafId) return
    from.current = bafId
    void (async () => {
      try {
        const o = await api.get<BafOrderView>(`/baf/orders/${encodeURIComponent(bafId)}`)
        if (o.orderNumber) return void navigate(`/orders/baf/${o.id}`, { replace: true })
        const c = o.contactId ? await getContact(o.contactId) : null
        form.reset(DEFAULTS)
        set('baf', bafSource(o))
        if (c) set('client', { contact: c, payerCompanyId: o.companyId && c.companies.some((x) => x.company.id === o.companyId) ? o.companyId : null })
        if (o.method) set('payment', o.method)
        if (o.open && o.deadline && new Date(o.deadline) > now()) {
          setOwnDeadline(true)
          set('deadline', new Date(o.deadline).toISOString())
        }
        setParams({}, { replace: true })
      } catch (e) {
        toast.error('Не вдалося відкрити замовлення BAF', { description: e instanceof ApiError ? e.detail : undefined })
      }
    })()
  }, [bafId]) // eslint-disable-line react-hooks/exhaustive-deps
  const deliveryValue = useMemo(() => {
    const d = v.delivery
    if (!d || !deliveryComplete(d)) return null
    if (d.type === 'pickup') return `Самовивіз · ${branches?.find((b) => b.id === branchId)?.name ?? ''}`
    if (d.type === 'taxi') return `Таксі · ${d.address}`
    return `НП · ${d.city}, ${d.warehouse?.split(' · ')[0].replace('Відділення ', 'відд. ')}`
  }, [v.delivery, branches, branchId])

  const cells: ReqCell[] = [
    { key: 'client', label: 'Контакт · Платник', flex: 2, value: v.client ? clientValue(v.client) : null },
    { key: 'payment', label: 'Оплата', flex: 1, value: v.payment ? PAYMENT_LABEL[v.payment] : null, danger: seller?.limit === 'over' },
    { key: 'delivery', label: 'Доставка', flex: 1, value: deliveryValue },
    ...((branches?.length ?? 0) > 1 ? [{ key: 'branch' as const, label: 'Філія', flex: 1.2, value: branchValue(branches, branchId, productionBranchId) }] : []),
    { key: 'deadline', label: 'Дедлайн', flex: 1, value: v.deadline ? <span className="num">{format(new Date(v.deadline), 'dd.MM · HH:mm')}</span> : null, danger: overdue },
    { key: 'channel', label: 'Канал звернення', flex: 1, value: v.channel ? CHANNEL_REQ_LABEL[v.channel] : null },
  ]

  const layoutsOk = items.filter(itemOk).length
  const checklist: Array<{ label: string; ok: boolean; onClick: () => void }> = [
    { label: 'Контакт · Платник', ok: Boolean(v.client), onClick: () => setOpen('client') },
    { label: 'Оплата', ok: Boolean(v.payment), onClick: () => setOpen('payment') },
    { label: 'Доставка', ok: deliveryComplete(v.delivery), onClick: () => openDelivery() },
    { label: 'Дедлайн', ok: Boolean(v.deadline) && !overdue, onClick: () => setOpen('deadline') },
    { label: 'Канал звернення', ok: Boolean(v.channel), onClick: () => setOpen('channel') },
    ...(left.length ? [{ label: `Вироби · ${baf!.lines.length - left.length} з ${baf!.lines.length}`, ok: false, onClick: () => undefined }] : [{
      label: items.length ? `Макети · ${layoutsOk} з ${items.length}` : 'Вироби · 0',
      ok: items.length > 0 && layoutsOk === items.length,
      onClick: () => {
        const bad = items.find((i) => !itemOk(i))
        if (bad) {
          setFocusItem(bad.id)
          window.setTimeout(() => setFocusItem(null), 2500)
        }
      },
    }]),
  ]

  const openDelivery = () => {
    if (!v.delivery) set('delivery', emptyDelivery('np', contact?.name ?? '', contact?.phone ?? ''))
    setOpen('delivery')
  }

  // ---- submit ----
  const submit = async (asQuote: boolean, extra?: Partial<FormValues>) => {
    const values = { ...form.getValues(), ...extra }
    setBusy(asQuote ? 'quote' : 'place')
    try {
      const o = await api.post<Order>('/orders', {
        contact_id: values.client!.contact.id,
        payer_company_id: values.client!.payerCompanyId,
        payment_method: values.payment ?? 'bank',
        organization_id: seller?.id,
        branch_id: values.branchId ?? home ?? undefined,
        production_branch_id: values.productionBranchId ?? undefined,
        delivery: values.delivery
          ? {
              type: values.delivery.type,
              ttn: null,
              city: values.delivery.type === 'np' ? values.delivery.city : 'Київ',
              point: values.delivery.type === 'np' ? values.delivery.warehouse?.split(' · ')[0].replace('Відділення ', 'відд. ') : values.delivery.type === 'pickup' ? null : values.delivery.address,
            }
          : { type: 'pickup', ttn: null, city: 'Київ', point: null },
        deadline: values.deadline ?? new Date(now().getTime() + 3 * 86_400_000).toISOString(),
        deadline_has_time: true,
        channel: values.channel ? CHANNEL_TO_SALES[values.channel] : 'offline',
        urgent: values.urgent,
        as_quote: asQuote,
        // the discounts of the lines are in the lines
        discount: manual - lineDiscounts,
        baf_order_id: values.baf?.id,
        // full lines (as the calculator produced them): the document shows materials, files and reopens the calculator
        items: values.items.map(({ id: _id, ...i }) => i),
      })
      await Promise.all([['orders'], ['baf'], ['clients']].map((queryKey) => qc.invalidateQueries({ queryKey })))
      // the lines brought from the cart of «Вироби» are sold: they leave it
      useCart.getState().remove(user.id, values.items.map((i) => i.id))
      toast.success(asQuote ? `Розрахунок ${o.number} збережено` : `Замовлення ${o.number} оформлено`, {
        description: o.payment_status === 'paid' ? 'Стан «Оплачено» · оплату зараховано з BAF' : asQuote ? 'Стан «Розрахунок». Через 3 дні без підтвердження — «Нагадати».' : 'Стан «Очікує» · воно підсвічене в журналі',
      })
      form.reset(DEFAULTS)
      navigate('/orders', { state: { highlight: o.id } })
    } catch (e) {
      toast.error(asQuote ? 'Не вдалося зберегти розрахунок' : 'Не вдалося оформити замовлення', { description: e instanceof ApiError ? e.detail : undefined })
    } finally {
      setBusy(null)
    }
  }

  const place = () => {
    const r = placeSchema.safeParse(form.getValues())
    if (r.success) return void submit(false)
    const issues = new Set(r.error.issues.map((i) => i.message))
    // fields with search — no dialog: highlight + open the first missing one
    if (issues.has('client')) return setOpen('client')
    if (issues.has('delivery')) return openDelivery()
    if (issues.has('deadline')) return setOpen('deadline')
    if (issues.has('items')) return void toast.error('Додайте хоча б один виріб', { description: 'Кнопка «Додати» над списком виробів' })
    setMissing(true)
  }

  const saveQuote = () => {
    const r = quoteSchema.safeParse(form.getValues())
    setMissing(false)
    if (r.success) return void submit(true)
    if (r.error.issues.some((i) => i.message === 'client')) {
      toast.error('Для розрахунку потрібен клієнт', { description: 'Щоб звʼязатися й нагадати' })
      return setOpen('client')
    }
    toast.error('Додайте хоча б один виріб')
  }

  const values = form.getValues()
  const badItems = items.map((i, idx) => (itemOk(i) ? 0 : idx + 1)).filter(Boolean)

  return (
    <>
      {/* actions row: «Оформити замовлення» is the leftmost primary button */}
      <div className="flex min-h-9 flex-none items-center gap-2 phone:flex-wrap">
        <Button onClick={place} disabled={busy !== null || left.length > 0} title={left.length ? 'Виберіть вироби для всіх рядків BAF' : undefined} aria-busy={busy === 'place' || undefined}>
          {busy === 'place' ? <LoaderCircle className="animate-spin" /> : <Check />}
          {busy === 'place' ? 'Оформлюємо…' : 'Оформити замовлення'}
        </Button>
        <Button variant="outline" onClick={saveQuote} disabled={busy !== null || left.length > 0}>
          {busy === 'quote' ? <LoaderCircle className="animate-spin" /> : <CalculatorIcon />}
          {busy === 'quote' ? 'Зберігаємо…' : 'Зберегти як розрахунок'}
        </Button>
        <Button variant="ghost" onClick={cancel} disabled={busy !== null}>
          Скасувати
        </Button>
        {baf && <span className="num ml-auto inline-flex h-[22px] items-center rounded-sm bg-muted px-2 text-xs font-medium text-muted-foreground">З BAF · {baf.number}</span>}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 phone:flex-none phone:gap-3">
        <MegaMenu
          cells={cells}
          open={open}
          onOpenChange={(k) => (k === 'delivery' ? openDelivery() : setOpen(k))}
          right={
            <label className="flex items-center gap-2 text-[13px] whitespace-nowrap">
              <Flag className={cn('size-4', v.urgent ? 'text-destructive' : 'text-muted-foreground')} />
              Терміново
              <Switch checked={v.urgent} onCheckedChange={(x) => set('urgent', x)} aria-label="Терміново" />
            </label>
          }
        >
          {open === 'client' && (
            <ClientMega value={v.client} onChange={pickClient} onCreate={(kind) => leaveTo(`/clients/new?kind=${kind}`)} onOpenCard={leaveTo} editable />
          )}
          {open === 'payment' && (
            <PaymentMega
              method={v.payment}
              organizationId={v.organizationId}
              editable
              onChange={(p) => {
                if (p.method) set('payment', p.method)
                if (p.organizationId) set('organizationId', p.organizationId)
              }}
            />
          )}
          {open === 'delivery' && v.delivery && <DeliveryMega value={v.delivery} onChange={(d) => set('delivery', d)} total={total} orderNumber={null} editable branchId={branchId} productionBranchId={productionBranchId} />}
          {open === 'branch' && branchId && productionBranchId && <BranchMega branchId={branchId} productionBranchId={productionBranchId} items={items} onBranch={(id) => set('branchId', id)} onProduction={(id) => set('productionBranchId', id)} />}
          {open === 'deadline' && <DeadlineMega value={v.deadline} onChange={(iso) => (setOwnDeadline(iso !== nearest), set('deadline', iso))} items={items} branches={asked} statusLabel={null} editable />}
          {open === 'channel' && <ChannelMega value={v.channel} onChange={(c) => (set('channel', c), setOpen(null))} editable />}
        </MegaMenu>

        <ItemsCard
          items={items}
          onChange={(xs) => {
            set('items', xs)
            if (baf) set('baf', keepLines(baf, xs))
          }}
          pending={left}
          onPickPending={(line, item) => {
            set('items', [...items, item])
            set('baf', { ...baf!, lines: baf!.lines.map((l) => (l.id === line.id ? { ...l, itemId: item.id } : l)) })
          }}
          onDropPending={(line) => set('baf', { ...baf!, lines: baf!.lines.filter((l) => l.id !== line.id) })}
          renderNote={
            baf && canSeePrices
              ? (id) => {
                  const l = baf.lines.find((x) => x.id === id || x.itemId === id)
                  return l && <span className="num flex-none text-[13px] text-muted-foreground">у BAF {formatMoney(l.sum)}</span>
                }
              : undefined
          }
          showPrices={canSeePrices}
          focusId={focusItem}
          renderAddPanel={(ctx) => <Calculator ctx={ctx} showPrices={canSeePrices} canDiscount />}
        />

        {/* bottom: checklist + summary, glued to the bottom of the screen */}
        <div className="grid flex-none grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] phone:grid-cols-1 gap-4 phone:gap-3">
          <section aria-label="Чекліст оформлення" className="flex h-[76px] flex-col justify-center rounded-lg border bg-card px-5 py-3 phone:h-auto phone:px-3">
            <div className="grid w-full grid-cols-3 phone:grid-cols-2 gap-x-5 gap-y-1 phone:gap-y-2">
              {checklist.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={c.onClick}
                  className={cn('flex cursor-pointer items-center gap-1.5 border-none bg-transparent p-0 text-left text-[13px] leading-[18px] whitespace-nowrap', c.ok ? 'text-foreground' : 'text-destructive')}
                >
                  {c.ok ? <Check className="size-4 text-success" /> : <X className="size-4" />}
                  {c.label}
                </button>
              ))}
            </div>
          </section>
          {canSeePrices && baf && (
            <section aria-label="Підсумок" className="flex h-[76px] items-center justify-between gap-4 rounded-lg border bg-card px-5 py-3 phone:h-auto phone:flex-wrap phone:px-3">
              <Sum label="Сума в BAF" value={baf.total} />
              <Sum label="Оплачено в BAF" value={baf.paid} />
              <Button variant="outline" aria-pressed={baf.same} disabled={left.length > 0 || !items.length || sum - lineDiscounts <= baf.total} className={cn(baf.same && 'border-primary text-primary')} onClick={() => set('baf', { ...baf, same: !baf.same })}>
                {baf.same && <Check />}
                Сума як у BAF
              </Button>
              <Sum label="Разом" value={total} big />
            </section>
          )}
          {canSeePrices && !baf && (
            <section aria-label="Підсумок" className="flex h-[76px] items-center justify-between gap-6 rounded-lg border bg-card px-5 py-3 phone:gap-3 phone:px-3">
              <Stat label="Сума" value={formatMoney(sum)} />
              <div className="flex flex-col">
                <span className="text-xs leading-4 whitespace-nowrap text-muted-foreground">Ручна знижка</span>
                <span className="flex items-center gap-1">
                  <span className="num">{manual ? `−${formatMoney(manual)}` : formatMoney(0)}</span>
                  <DiscountPopover sum={sum} given={lineDiscounts} value={values.discount} onApply={(d) => set('discount', d)} />
                </span>
              </div>
              <div className="flex flex-col items-end">
                <span className="text-xs leading-4 text-muted-foreground">Разом</span>
                <span className="num text-[22px] leading-[30px] font-semibold">{formatMoney(total)}</span>
              </div>
            </section>
          )}
        </div>
      </div>

      <MissingDialog
        key={String(missing)}
        open={missing}
        onOpenChange={setMissing}
        needChannel={!values.channel}
        needPayment={!values.payment}
        badItems={badItems}
        onSaveQuote={saveQuote}
        onConfirm={({ channel, payment }) => {
          if (channel) set('channel', channel)
          if (payment) set('payment', payment)
          setMissing(false)
          void submit(false, { channel: channel ?? values.channel, payment: payment ?? values.payment })
        }}
      />
      <Dialog open={confirmClose} onOpenChange={setConfirmClose}>
        <DialogContent className="w-[440px] sm:max-w-[440px]" showCloseButton={false}>
          <DialogTitle className="text-xl leading-7">Закрити без збереження?</DialogTitle>
          <DialogDescription>Внесені дані буде втрачено.</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmClose(false)} autoFocus>
              Залишитись
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmClose(false)
                form.reset(DEFAULTS)
                navigate(-1)
              }}
            >
              Закрити
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-xs leading-4 whitespace-nowrap text-muted-foreground">{label}</span>
      <span className="num">{value}</span>
    </div>
  )
}

/** Manual order discount: % or ₴ + required reason (manager / admin). */
function DiscountPopover({ sum, given, value, onApply }: { /** of the positions, ₴ */ sum: number; /** discounts of the positions */ given: number; value: Discount | null; onApply: (d: Discount | null) => void }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<Discount['kind']>(value?.kind ?? 'pct')
  const [amount, setAmount] = useState(value ? String(value.value) : '')
  const [reason, setReason] = useState(value?.reason ?? '')
  const num = Number(amount.replace(',', '.'))
  const { managerOrderPct } = useDiscountLimits()
  // together with the discounts of the positions
  const max = Math.max(0, maxDiscount(sum, managerOrderPct) - given)
  const over = (kind === 'pct' ? Math.round((sum * num) / 100) : num) > max + 0.01
  const limit = kind === 'pct' ? `${String(sum > 0 ? Math.floor((max / sum) * 1000) / 10 : 0).replace('.', ',')} %` : formatMoney(max)
  const valid = num > 0 && !over && (kind === 'uah' || num <= 100) && reason.trim().length >= 3
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label="Змінити ручну знижку"
        title="Ручна знижка (менеджер)"
        className="grid size-[22px] cursor-pointer place-items-center rounded-sm border-none bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <Pencil className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-72 flex-col gap-3">
        <span className="font-medium">Ручна знижка на замовлення</span>
        <Segmented ariaLabel="Тип знижки" value={kind} onChange={setKind} className="self-start" options={[{ value: 'pct', label: '%' }, { value: 'uah', label: '₴' }]} />
        <Field label="Розмір знижки" error={over ? `До ${limit}` : undefined}>
          <InputWithUnit unit={kind === 'pct' ? '%' : '₴'} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Розмір знижки" aria-invalid={over || undefined} />
        </Field>
        <Field label="Причина">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Причина знижки" aria-invalid={reason.length > 0 && reason.trim().length < 3 ? true : undefined} />
        </Field>
        <div className="flex justify-end gap-2">
          {value && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                onApply(null)
                setOpen(false)
              }}
            >
              Прибрати
            </Button>
          )}
          <Button
            size="sm"
            disabled={!valid}
            onClick={() => {
              onApply({ kind, value: num, reason: reason.trim() })
              setOpen(false)
            }}
          >
            Застосувати
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

import { useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Calculator, Check, Flag, LoaderCircle, Pencil, Plus, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { type PathValue, useForm, useWatch } from 'react-hook-form'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'

import { ItemsCard } from '@/components/order/ItemsCard'
import { ChannelMega } from '@/components/order/requisites/ChannelMega'
import { ClientMega } from '@/components/order/requisites/ClientMega'
import { DeadlineMega } from '@/components/order/requisites/DeadlineMega'
import { DeliveryMega } from '@/components/order/requisites/DeliveryMega'
import { deliveryComplete, emptyDelivery } from '@/components/order/requisites/helpers'
import { MegaMenu, type ReqCell } from '@/components/order/requisites/MegaMenu'
import { NewClientDialog } from '@/components/order/requisites/NewClientDialog'
import { PaymentMega } from '@/components/order/requisites/PaymentMega'
import { CHANNEL_REQ_LABEL, PAYMENT_LABEL, type ReqKey, type Requisites } from '@/components/order/requisites/types'
import type { OrderItem } from '@/components/order/types'
import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { useCurrentUser } from '@/features/auth/authStore'
import { api, ApiError } from '@/lib/api'
import { now } from '@/lib/clock'
import { formatMoney } from '@/lib/format'
import { CAPABILITIES } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import type { ClientCompany, Order, SalesChannel } from '@/types'

import { MissingDialog } from './MissingDialog'
import { makeTestItem } from './testItems'

interface Discount {
  kind: 'pct' | 'uah'
  value: number
  reason: string
}

interface FormValues extends Requisites {
  items: OrderItem[]
  discount: Discount | null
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
}

// ---- Zod: what «Оформити» and «Зберегти як розрахунок» need (logic/08 «Щоб оформити») ----
const itemOk = (i: OrderItem) => i.layoutOk && i.preflightOk
const placeSchema = z.object({
  client: z.object({ company: z.object({ id: z.string() }) }, { message: 'client' }),
  delivery: z.any().refine(deliveryComplete, 'delivery'),
  deadline: z.string({ message: 'deadline' }),
  payment: z.string({ message: 'payment' }),
  channel: z.string({ message: 'channel' }),
  items: z.array(z.any()).min(1, 'items').refine((xs: OrderItem[]) => xs.every(itemOk), 'layouts'),
})
const quoteSchema = z.object({
  client: z.object({ company: z.object({ id: z.string() }) }, { message: 'client' }),
  items: z.array(z.any()).min(1, 'items'),
})

/** Volume discount: 5,5 % from 5 000 ₴ (Order-New: 11 590 → −640). */
const autoDiscount = (sum: number) => (sum >= 5000 ? Math.round((sum * 0.055) / 10) * 10 : 0)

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
  const form = useForm<FormValues>({ defaultValues: DEFAULTS })
  const v = useWatch({ control: form.control }) as FormValues
  // top-level keys only, so FormValues[K] is the exact path value (RHF's PathValue can't infer it generically)
  const set = <K extends keyof FormValues>(k: K, val: FormValues[K]) => form.setValue(k, val as PathValue<FormValues, K>, { shouldDirty: true })

  const [open, setOpen] = useState<ReqKey | null>(null)
  const [newClient, setNewClient] = useState(false)
  const [missing, setMissing] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const [focusItem, setFocusItem] = useState<string | null>(null)
  const [busy, setBusy] = useState<'place' | 'quote' | null>(null)

  // default organization = first legal entity of the print shop
  const items = v.items ?? []
  const sum = items.reduce((s, i) => s + i.price, 0)
  const lineDiscounts = items.reduce((s, i) => s + i.discount, 0)
  const auto = autoDiscount(sum)
  const manual = v.discount ? (v.discount.kind === 'pct' ? Math.round(((sum - auto) * v.discount.value) / 100) : v.discount.value) + lineDiscounts : lineDiscounts
  const total = Math.max(0, sum - auto - manual)
  const dirty = form.formState.isDirty || items.length > 0
  const overdue = Boolean(v.deadline && new Date(v.deadline).getTime() <= now().getTime())

  const cancel = () => (dirty ? setConfirmClose(true) : navigate(-1))

  // Esc on the form = «Скасувати» (mega-menus and dialogs handle their own Esc first)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || open || document.querySelector('[role="dialog"][data-state="open"]')) return
      const t = e.target as HTMLElement
      if (t.closest('input, textarea')) return
      cancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const pickClient = (c: ClientCompany) => {
    const contact = c.contacts[0]
    set('client', { company: c, contactId: contact?.id ?? '' })
    // pre-fill the delivery recipient from the contact
    if (v.delivery && !v.delivery.recipient) set('delivery', { ...v.delivery, recipient: contact?.name ?? '', phone: contact?.phone ?? '' })
  }

  const contact = v.client ? (v.client.company.contacts.find((c) => c.id === v.client!.contactId) ?? v.client.company.contacts[0]) : null
  const deliveryValue = useMemo(() => {
    const d = v.delivery
    if (!d || !deliveryComplete(d)) return null
    if (d.type === 'pickup') return `Самовивіз · ${d.branchId === 'livyi' ? 'Лівий берег' : 'Поділ'}`
    if (d.type === 'taxi') return `Таксі · ${d.address}`
    return `НП · ${d.city}, ${d.warehouse?.split(' · ')[0].replace('Відділення ', 'відд. ')}`
  }, [v.delivery])

  const cells: ReqCell[] = [
    { key: 'client', label: 'Клієнт', flex: 2, value: v.client ? (v.client.company.kind === 'person' ? v.client.company.name : `${v.client.company.name} · ${contact?.name ?? ''}`) : null },
    { key: 'payment', label: 'Оплата', flex: 1, value: v.payment ? PAYMENT_LABEL[v.payment] : null },
    { key: 'delivery', label: 'Доставка', flex: 1, value: deliveryValue },
    { key: 'deadline', label: 'Дедлайн', flex: 1, value: v.deadline ? <span className="num">{format(new Date(v.deadline), 'dd.MM · HH:mm')}</span> : null, danger: overdue },
    { key: 'channel', label: 'Канал звернення', flex: 1, value: v.channel ? CHANNEL_REQ_LABEL[v.channel] : null },
  ]

  const layoutsOk = items.filter(itemOk).length
  const checklist: Array<{ label: string; ok: boolean; onClick: () => void }> = [
    { label: 'Клієнт', ok: Boolean(v.client), onClick: () => setOpen('client') },
    { label: 'Оплата', ok: Boolean(v.payment), onClick: () => setOpen('payment') },
    { label: 'Доставка', ok: deliveryComplete(v.delivery), onClick: () => openDelivery() },
    { label: 'Дедлайн', ok: Boolean(v.deadline) && !overdue, onClick: () => setOpen('deadline') },
    { label: 'Канал звернення', ok: Boolean(v.channel), onClick: () => setOpen('channel') },
    {
      label: items.length ? `Макети · ${layoutsOk} з ${items.length}` : 'Вироби · 0',
      ok: items.length > 0 && layoutsOk === items.length,
      onClick: () => {
        const bad = items.find((i) => !itemOk(i))
        if (bad) {
          setFocusItem(bad.id)
          window.setTimeout(() => setFocusItem(null), 2500)
        }
      },
    },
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
        client_id: values.client!.company.id,
        contact_id: values.client!.contactId,
        payment_method: values.payment ?? 'bank',
        organization_id: values.organizationId,
        delivery: values.delivery
          ? {
              type: values.delivery.type,
              ttn: null,
              city: values.delivery.type === 'np' ? values.delivery.city : 'Київ',
              point: values.delivery.type === 'np' ? values.delivery.warehouse?.split(' · ')[0].replace('Відділення ', 'відд. ') : values.delivery.type === 'pickup' ? (values.delivery.branchId === 'livyi' ? 'Лівий берег' : 'Поділ') : values.delivery.address,
            }
          : { type: 'pickup', ttn: null, city: 'Київ', point: 'Поділ' },
        deadline: values.deadline ?? new Date(now().getTime() + 3 * 86_400_000).toISOString(),
        deadline_has_time: true,
        channel: values.channel ? CHANNEL_TO_SALES[values.channel] : 'offline',
        urgent: values.urgent,
        as_quote: asQuote,
        discount: auto + manual,
        items: values.items.map((i) => ({ name: i.name, params: i.params, qty: i.qty, unit: i.unit, price: i.price - i.discount, layout: i.layoutOk, preflight: i.preflightOk, imposition: i.imposeOk })),
      })
      await qc.invalidateQueries({ queryKey: ['orders'] })
      toast.success(asQuote ? `Розрахунок ${o.number} збережено` : `Замовлення ${o.number} оформлено`, {
        description: asQuote ? 'Стан «Розрахунок». Через 3 дні без підтвердження — «Нагадати».' : 'Стан «Очікує» · воно підсвічене в журналі',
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
      <div className="flex min-h-9 flex-none items-center gap-2">
        <Button onClick={place} disabled={busy !== null} aria-busy={busy === 'place' || undefined}>
          {busy === 'place' ? <LoaderCircle className="animate-spin" /> : <Check />}
          {busy === 'place' ? 'Оформлюємо…' : 'Оформити замовлення'}
        </Button>
        <Button variant="outline" onClick={saveQuote} disabled={busy !== null}>
          {busy === 'quote' ? <LoaderCircle className="animate-spin" /> : <Calculator />}
          {busy === 'quote' ? 'Зберігаємо…' : 'Зберегти як розрахунок'}
        </Button>
        <Button variant="ghost" onClick={cancel} disabled={busy !== null}>
          Скасувати
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4">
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
          {open === 'client' && <ClientMega value={v.client} onChange={(c) => set('client', c)} onCreate={() => setNewClient(true)} editable />}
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
          {open === 'delivery' && v.delivery && <DeliveryMega value={v.delivery} onChange={(d) => set('delivery', d)} total={total} orderNumber={null} editable />}
          {open === 'deadline' && <DeadlineMega value={v.deadline} onChange={(iso) => set('deadline', iso)} items={items} statusLabel={null} editable />}
          {open === 'channel' && <ChannelMega value={v.channel} onChange={(c) => (set('channel', c), setOpen(null))} editable />}
        </MegaMenu>

        <ItemsCard
          items={items}
          onChange={(xs) => set('items', xs)}
          showPrices={canSeePrices}
          focusId={focusItem}
          renderAddPanel={({ onSubmit, onClose, editing }) => (
            // Temporary stub — prompt 3 renders the product showcase → calculator here.
            <div className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center">
              <div className="grid size-12 place-items-center rounded-xl bg-muted text-muted-foreground">
                <Calculator className="size-6" />
              </div>
              <h2 className="m-0 text-base font-semibold">Калькулятор — наступний етап</h2>
              <p className="m-0 max-w-[420px] text-muted-foreground">
                {editing ? `Тут відкриється калькулятор виробу «${editing.name}» з поточними параметрами.` : 'Тут буде вітрина виробів і калькулятор. Поки що можна додати тестовий виріб, щоб пройти форму до кінця.'}
              </p>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={onClose}>
                  <X />
                  Закрити
                </Button>
                <Button onClick={() => onSubmit(editing ? { ...editing, layoutOk: true, preflightOk: true } : makeTestItem())}>
                  {editing ? <Check /> : <Plus />}
                  {editing ? 'Позначити макет завантаженим' : 'Додати тестовий виріб'}
                </Button>
              </div>
            </div>
          )}
        />

        {/* bottom: checklist + summary, glued to the bottom of the screen */}
        <div className="grid flex-none grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-4">
          <section aria-label="Чекліст оформлення" className="flex h-[76px] flex-col justify-center rounded-lg border bg-card px-5 py-3">
            <div className="grid w-full grid-cols-3 gap-x-5 gap-y-1">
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
          {canSeePrices && (
            <section aria-label="Підсумок" className="flex h-[76px] items-center justify-between gap-6 rounded-lg border bg-card px-5 py-3">
              <Stat label="Сума" value={formatMoney(sum)} />
              <Stat label="Автознижка" value={auto ? `−${formatMoney(auto)}` : formatMoney(0)} />
              <div className="flex flex-col">
                <span className="text-xs leading-4 whitespace-nowrap text-muted-foreground">Ручна знижка</span>
                <span className="flex items-center gap-1">
                  <span className="num">{manual ? `−${formatMoney(manual)}` : formatMoney(0)}</span>
                  <DiscountPopover value={values.discount} onApply={(d) => set('discount', d)} />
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

      <NewClientDialog
        open={newClient}
        onOpenChange={setNewClient}
        onCreated={(c) => {
          setNewClient(false)
          pickClient(c)
          void qc.invalidateQueries({ queryKey: ['companies'] })
          toast.success(`Клієнта «${c.name}» створено`, { description: 'Його підставлено в замовлення' })
        }}
        onPickExisting={async (id) => {
          const c = await api.get<ClientCompany>(`/companies/${id}`)
          setNewClient(false)
          pickClient(c)
        }}
      />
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
function DiscountPopover({ value, onApply }: { value: Discount | null; onApply: (d: Discount | null) => void }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<Discount['kind']>(value?.kind ?? 'pct')
  const [amount, setAmount] = useState(value ? String(value.value) : '')
  const [reason, setReason] = useState(value?.reason ?? '')
  const num = Number(amount.replace(',', '.'))
  const valid = num > 0 && (kind === 'uah' || num <= 100) && reason.trim().length >= 3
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
        <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder={kind === 'pct' ? 'Наприклад, 5' : 'Наприклад, 200'} className="num" aria-label="Розмір знижки" />
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Причина (обовʼязково)" aria-label="Причина знижки" aria-invalid={reason.length > 0 && reason.trim().length < 3 ? true : undefined} />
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

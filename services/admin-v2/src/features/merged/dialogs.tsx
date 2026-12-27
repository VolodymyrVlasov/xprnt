import { format } from 'date-fns'
import { Banknote, Check, ChevronDown, CreditCard, Landmark, Layers, ListPlus, ReceiptText, Ungroup } from 'lucide-react'
import { useMemo, useState } from 'react'

import { useOrganizations } from '@/components/order/requisites/api'
import { DateInput } from '@/components/shared/DateInput'
import { Segmented } from '@/components/shared/Segmented'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { SALE_TEXT, saleCheck, suggestCompany } from '@/features/companies/model'
import { now } from '@/lib/clock'
import { formatDate, formatInt, formatMoney, plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Order } from '@/types'

import { defaultMergedFilters, useMergedCandidates, useMergedFacets, useMergedPayers, useOpenMerged } from './api'
import { addWorkdays, allocate, amountText, autoTitle, cents, parseAmount, periodText } from './model'
import type { CreateMerged } from './api'
import type { MergedCandidate, MergedChannel, MergedPayer, MergedPayMethod, MergedRule, MergedView } from './types'

const day = (d: Date) => format(d, 'yyyy-MM-dd')
const sumOf = (xs: Array<{ sum: number }>) => cents(xs.reduce((n, x) => n + x.sum, 0))
const orders = (n: number) => `${formatInt(n)} ${plural(n, ['замовлення', 'замовлення', 'замовлень'])}`

/** Buttons of a dialog: busy while the request runs, the dialog closes itself on success. */
function Shell({ title, description, width = 560, children, action, onClose }: { title: string; description?: string; width?: number; children?: React.ReactNode; action: { label: string; icon: React.ReactNode; disabled?: boolean; destructive?: boolean; run: () => Promise<unknown> }; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      await action.run()
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-48px)] overflow-y-auto" style={{ maxWidth: width }} aria-describedby={description ? undefined : ''}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Скасувати
          </Button>
          <Button variant={action.destructive ? 'destructive' : 'default'} disabled={busy || action.disabled} aria-busy={busy || undefined} onClick={() => void run()}>
            {action.icon}
            {action.label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Total({ label, value }: { label: React.ReactNode; value: number }) {
  return (
    <div className="flex items-center justify-between text-sm font-semibold">
      <span className="num">{label}</span>
      <span className="num">{formatMoney(value)}</span>
    </div>
  )
}

const listClass = 'max-h-[242px] overflow-auto rounded-md border [&>*]:border-b [&>*:last-child]:border-b-0'
const rowClass = 'flex min-h-11 items-center gap-2.5 px-3 py-1.5 text-[13px]'

/** unpaid orders with checkboxes; `off` keeps the unchecked ones, so everything is checked at first */
function OrderChecks({ items, off, onOff, loading }: { items: MergedCandidate[]; off: string[]; onOff: (ids: string[]) => void; loading: boolean }) {
  if (loading) return <Skeleton className="h-24 w-full" />
  const all = off.length === 0
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-[13px]">
        <span className="font-medium">
          Неоплачені замовлення <span className="num text-muted-foreground">{items.length}</span>
        </span>
        {items.length > 0 && (
          <Button variant="link" size="sm" className="h-auto p-0" onClick={() => onOff(all ? items.map((o) => o.id) : [])}>
            {all ? 'Зняти всі' : 'Вибрати всі'}
          </Button>
        )}
      </div>
      {items.length > 0 && (
        <div className={listClass}>
          {items.map((o) => (
            <label key={o.id} className={cn(rowClass, 'cursor-pointer')}>
              <Checkbox checked={!off.includes(o.id)} onCheckedChange={(v) => onOff(v ? off.filter((x) => x !== o.id) : [...off, o.id])} aria-label={o.number} />
              <span className="mono w-16">{o.number}</span>
              <span className="num w-[84px] text-muted-foreground">{formatDate(o.createdAt)}</span>
              <span className="flex-1">
                <StatusBadge status={o.status} />
              </span>
              <span className="num">{formatMoney(o.sum)}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

function PayerSelect({ value, onChange }: { value: MergedPayer | null; onChange: (p: MergedPayer) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const list = useMergedPayers({ q }, open)
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <button type="button" role="combobox" aria-expanded={open} aria-label="Платник" className="flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-left text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <span className="truncate">{value?.name ?? ''}</span>
          <ChevronDown className="size-4 flex-none text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        <Command shouldFilter={false}>
          <CommandInput value={q} onValueChange={setQ} placeholder="Назва або ПІБ" />
          <CommandList>
            <CommandEmpty>{list.isFetching ? 'Шукаємо…' : 'Нікого не знайдено'}</CommandEmpty>
            {list.data?.map((p) => (
              <CommandItem key={p.id} value={p.id} onSelect={() => (onChange(p), setOpen(false))}>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{p.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{[p.contactName, p.contract && `договір ${p.contract}`].filter(Boolean).join(' · ') || 'приватна особа'}</span>
                </span>
                {p.unpaidCount > 0 && <span className="num text-xs text-muted-foreground">{`${p.unpaidCount} · ${formatMoney(p.unpaidSum)}`}</span>}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

/** condition of the invoice: kind + its parameter; `null` while the sum is not a number */
interface RuleDraft {
  kind: MergedRule['kind']
  every: 'month' | 'twoWeeks'
  amount: string
}
const ruleDraft = (r: MergedRule): RuleDraft => ({ kind: r.kind, every: r.kind === 'period' ? r.every : 'month', amount: r.kind === 'sum' ? amountText(r.amount) : '' })
function ruleOf(d: RuleDraft): MergedRule | null {
  if (d.kind === 'manual') return { kind: 'manual' }
  if (d.kind === 'period') return { kind: 'period', every: d.every }
  const amount = parseAmount(d.amount)
  return amount ? { kind: 'sum', amount } : null
}

function RuleFields({ value, onChange, disabled }: { value: RuleDraft; onChange: (v: RuleDraft) => void; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Умова рахунку" className={cn(value.kind === 'manual' && 'col-span-2')}>
        <Select value={value.kind} disabled={disabled} onValueChange={(kind) => onChange({ ...value, kind: kind as RuleDraft['kind'] })}>
          <SelectTrigger className="w-full" aria-label="Умова рахунку">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="sum">За сумою</SelectItem>
            <SelectItem value="period">За період</SelectItem>
            <SelectItem value="manual">Вручну</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {value.kind === 'sum' && (
        <Field label="Сума, ₴">
          <Input inputMode="decimal" className="num" disabled={disabled} aria-label="Сума для рахунку" aria-invalid={(value.amount !== '' && !parseAmount(value.amount)) || undefined} value={value.amount} onChange={(e) => onChange({ ...value, amount: e.target.value })} />
        </Field>
      )}
      {value.kind === 'period' && (
        <Field label="Період">
          <Select value={value.every} disabled={disabled} onValueChange={(every) => onChange({ ...value, every: every as RuleDraft['every'] })}>
            <SelectTrigger className="w-full" aria-label="Період">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="month">Місяць</SelectItem>
              <SelectItem value="twoWeeks">Два тижні</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      )}
    </div>
  )
}

function ManagerSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const user = useCurrentUser()
  const facets = useMergedFacets('all', defaultMergedFilters(), true)
  const names = [...new Set([value, `${user.name} ${user.lastname ?? ''}`.trim(), ...(facets.data?.managers ?? [])])].filter((x) => x && x !== '—')
  return (
    <Field label="Відповідальний">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-full" aria-label="Відповідальний">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {names.map((n) => (
            <SelectItem key={n} value={n}>
              {n}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

/** «Нове зведене замовлення» (Merged-New) */
export function NewMergedDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (b: CreateMerged) => Promise<unknown> }) {
  const user = useCurrentUser()
  const [payer, setPayer] = useState<MergedPayer | null>(null)
  const [rule, setRule] = useState<RuleDraft>(ruleDraft({ kind: 'manual' }))
  const [off, setOff] = useState<string[]>([])
  const [title, setTitle] = useState<string | null>(null)
  const [manager, setManager] = useState(`${user.name} ${user.lastname ?? ''}`.trim())
  const q = useMergedCandidates(payer?.id ?? null)
  const items = q.data ?? []
  const picked = items.filter((o) => !off.includes(o.id))
  const auto = payer ? autoTitle(payer.name, picked.at(-1)?.createdAt ?? null, picked[0]?.createdAt ?? null) : ''
  const built = ruleOf(rule)
  return (
    <Shell
      title="Нове зведене замовлення"
      width={600}
      onClose={onClose}
      action={{
        label: 'Створити',
        icon: <Layers />,
        // a payer with a contract may start with an empty document: new orders come by themselves
        disabled: !payer || q.isLoading || !built || (!picked.length && !payer.contract),
        run: () => onCreate({ payerId: payer!.id, title: title?.trim() && title.trim() !== auto ? title : null, managerName: manager, rule: built!, orderIds: picked.map((o) => o.id) }),
      }}
    >
      <Field label="Платник">
        <PayerSelect
          value={payer}
          onChange={(p) => {
            setPayer(p)
            setRule(ruleDraft(p.rule))
            setOff([])
          }}
        />
      </Field>
      {payer && (
        <>
          <RuleFields value={rule} onChange={setRule} />
          <OrderChecks items={items} off={off} onOff={setOff} loading={q.isLoading} />
          <Field label="Назва">
            <Input value={title ?? auto} onChange={(e) => setTitle(e.target.value)} aria-label="Назва зведеного" />
          </Field>
          <ManagerSelect value={manager} onChange={setManager} />
          <Total label={`Разом · ${orders(picked.length)}`} value={sumOf(picked)} />
        </>
      )}
    </Shell>
  )
}

/** «Додати замовлення до ЗВ-…» (Merged-Add) */
export function AddOrdersDialog({ doc, onClose, onAdd }: { doc: MergedView; onClose: () => void; onAdd: (ids: string[]) => Promise<unknown> }) {
  const [off, setOff] = useState<string[]>([])
  const q = useMergedCandidates(doc.payerId)
  const items = q.data ?? []
  const picked = items.filter((o) => !off.includes(o.id))
  return (
    <Shell title={`Додати замовлення до ${doc.number}`} onClose={onClose} action={{ label: 'Додати', icon: <ListPlus />, disabled: !picked.length, run: () => onAdd(picked.map((o) => o.id)) }}>
      <OrderChecks items={items} off={off} onOff={setOff} loading={q.isLoading} />
      <Total label="Стане у зведеному" value={cents(doc.total + sumOf(picked))} />
    </Shell>
  )
}

/** «Реквізити зведеного»: title, condition (until the invoice), manager */
export function RequisitesDialog({ doc, onClose, onSave }: { doc: MergedView; onClose: () => void; onSave: (b: { title: string | null; managerName: string; rule?: MergedRule }) => Promise<unknown> }) {
  const auto = autoTitle(doc.payerName, doc.from, doc.to)
  const [title, setTitle] = useState(doc.title)
  const [rule, setRule] = useState(ruleDraft(doc.rule))
  const [manager, setManager] = useState(doc.managerName)
  const locked = doc.invoice !== null
  const built = ruleOf(rule)
  return (
    <Shell
      title="Реквізити зведеного"
      width={520}
      onClose={onClose}
      action={{ label: 'Зберегти', icon: <Check />, disabled: !built, run: () => onSave({ title: title.trim() === auto ? null : title, managerName: manager, rule: locked ? undefined : built! }) }}
    >
      <Field label="Назва">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Назва зведеного" />
      </Field>
      <RuleFields value={rule} onChange={setRule} disabled={locked} />
      <ManagerSelect value={manager} onChange={setManager} />
    </Shell>
  )
}

const CHANNEL: Record<MergedChannel, string> = { email: 'Email', edo: 'Вчасно.ЕДО', telegram: 'Telegram' }

/** «Виставити рахунок» (Merged-Invoice) */
export function InvoiceDialog({ doc, onClose, onIssue }: { doc: MergedView; onClose: () => void; onIssue: (b: { companyId: string; date: string; dueDate: string; channels: MergedChannel[] }) => Promise<unknown> }) {
  const orgs = useOrganizations()
  const [org, setOrg] = useState<string | null>(null)
  const [date, setDate] = useState<string | null>(day(now()))
  const [due, setDue] = useState<string | null>(day(addWorkdays(now(), 5)))
  const [off, setOff] = useState<MergedChannel[]>([])
  const seller = orgs.data?.find((o) => o.id === org) ?? suggestCompany(orgs.data ?? [], doc.payer)
  const companyId = seller?.id ?? null
  const check = seller ? saleCheck(seller, doc.payer) : 'ok'
  const wrong = Boolean(date && due && due < date)
  return (
    <Shell
      title="Виставити рахунок"
      width={520}
      onClose={onClose}
      action={{
        label: 'Виставити рахунок',
        icon: <ReceiptText />,
        disabled: !companyId || !date || !due || wrong,
        run: () => onIssue({ companyId: companyId!, date: date!, dueDate: due!, channels: doc.channels.map((c) => c.id).filter((c) => !off.includes(c)) }),
      }}
    >
      <Field label="Організація" hint={check !== 'ok' && <span className="text-foreground">{SALE_TEXT[check]}</span>}>
        <Select value={companyId ?? ''} onValueChange={setOrg}>
          <SelectTrigger className="w-full" aria-label="Організація">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {orgs.data?.map((o) => (
              <SelectItem key={o.id} value={o.id}>
                {o.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Дата">
          <DateInput ariaLabel="Дата рахунку" value={date} onChange={setDate} invalid={!date} />
        </Field>
        <Field label="Сплатити до" error={wrong && 'Раніше за дату рахунку'}>
          <DateInput ariaLabel="Сплатити до" value={due} onChange={setDue} invalid={!due || wrong} />
        </Field>
      </div>
      {doc.channels.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-medium">Надіслати клієнту</span>
          <div className={listClass}>
            {doc.channels.map((c) => (
              <label key={c.id} className={cn(rowClass, 'cursor-pointer')}>
                <Checkbox checked={!off.includes(c.id)} onCheckedChange={(v) => setOff(v ? off.filter((x) => x !== c.id) : [...off, c.id])} aria-label={CHANNEL[c.id]} />
                <span className="flex-1">{CHANNEL[c.id]}</span>
                <span className="num truncate text-muted-foreground">{c.address}</span>
              </label>
            ))}
          </div>
        </div>
      )}
      <Total label={`До сплати · ${orders(doc.ordersCount)}`} value={doc.due} />
    </Shell>
  )
}

/** «Внести оплату» (Merged-Payment): the list shows what this sum closes */
export function PaymentDialog({ doc, onClose, onPay }: { doc: MergedView; onClose: () => void; onPay: (b: { method: MergedPayMethod; amount: number; date: string }) => Promise<unknown> }) {
  const [method, setMethod] = useState<MergedPayMethod>('bank')
  const [text, setText] = useState(amountText(doc.due))
  const [date, setDate] = useState<string | null>(day(now()))
  const amount = parseAmount(text)
  const tooMuch = amount !== null && amount > doc.due
  const closes = useMemo(() => {
    const left = doc.orders.filter((o) => !o.excluded && !o.paid && o.paidAmount < o.sum).map((o) => ({ ...o, full: o.sum, sum: cents(o.sum - o.paidAmount) }))
    return allocate(left, amount ?? 0)
  }, [doc.orders, amount])
  return (
    <Shell title="Внести оплату" width={520} onClose={onClose} action={{ label: 'Внести', icon: <Check />, disabled: !amount || tooMuch || !date, run: () => onPay({ method, amount: amount!, date: date! }) }}>
      <Segmented
        ariaLabel="Спосіб"
        value={method}
        onChange={setMethod}
        className="w-full [&>button]:flex-1 [&>button]:justify-center"
        options={[
          { value: 'bank', label: <><Landmark />На рахунок</> },
          { value: 'cash', label: <><Banknote />Готівка</> },
          { value: 'card', label: <><CreditCard />Картка</> },
        ]}
      />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Сума, ₴" error={tooMuch && `Залишок ${formatMoney(doc.due)}`}>
          <Input inputMode="decimal" className="num" aria-label="Сума оплати" aria-invalid={!amount || tooMuch || undefined} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Field label="Дата">
          <DateInput ariaLabel="Дата оплати" value={date} onChange={setDate} invalid={!date} />
        </Field>
      </div>
      {closes.length > 0 && !tooMuch && (
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-medium">Закриє замовлення</span>
          <div className={listClass}>
            {closes.map(({ order: o, amount: part, full }) => (
              <div key={o.id} className={rowClass}>
                <span className="mono flex-1">{o.number}</span>
                {full && <Check className="size-4 text-success" aria-label="Закрито повністю" />}
                <span className="num">
                  {formatMoney(part)}
                  {(!full || part < o.full) && <span className="text-muted-foreground"> з {formatMoney(o.full)}</span>}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      <Total label="Залишиться" value={Math.max(0, cents(doc.due - (amount ?? 0)))} />
    </Shell>
  )
}

/** «Розформувати ЗВ-…?» (Merged-Disband) */
export function DisbandDialog({ doc, onClose, onConfirm }: { doc: Pick<MergedView, 'number' | 'ordersCount'>; onClose: () => void; onConfirm: () => Promise<unknown> }) {
  const n = doc.ordersCount
  return (
    <Shell
      title={`Розформувати ${doc.number}?`}
      description={n ? `${orders(n)} ${n === 1 ? 'лишиться як є й оплачуватиметься окремо' : 'лишаться як є, кожне оплачуватиметься окремо'}.` : 'У ньому немає замовлень.'}
      width={440}
      onClose={onClose}
      action={{ label: 'Розформувати', icon: <Ungroup />, destructive: true, run: onConfirm }}
    />
  )
}

/** «Додати W-… до зведеного» (Orders-Merge-Add): an open document of the payer or a new one */
export function AddToMergedDialog({ order, onClose, onAdd }: { order: Order; onClose: () => void; onAdd: (number: string | null) => Promise<unknown> }) {
  const q = useOpenMerged(order.customer_name)
  const [picked, setPicked] = useState<string | null>(null)
  const list = q.data ?? []
  const value = picked ?? list[0]?.number ?? 'new'
  const target = list.find((r) => r.number === value)
  return (
    <Shell title={`Додати ${order.number} до зведеного`} width={520} onClose={onClose} action={{ label: 'Додати', icon: <Layers />, disabled: q.isLoading, run: () => onAdd(target?.number ?? null) }}>
      {q.isLoading ? (
        <Skeleton className="h-[104px] w-full" />
      ) : (
        <RadioGroup value={value} onValueChange={setPicked} aria-label="Зведене" className={cn(listClass, 'gap-0')}>
          {list.map((r) => (
            <label key={r.number} className={cn(rowClass, 'min-h-13 cursor-pointer')}>
              <RadioGroupItem value={r.number} aria-label={r.number} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">
                  <span className="mono">{r.number}</span> · {r.payerName}
                </span>
                <span className="num text-xs text-muted-foreground">
                  {periodText(r.from, r.to)} · {orders(r.ordersCount)}
                </span>
              </span>
              <span className="num">{formatMoney(r.total)}</span>
            </label>
          ))}
          <label className={cn(rowClass, 'min-h-13 cursor-pointer')}>
            <RadioGroupItem value="new" aria-label="Нове зведене" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">Нове зведене</span>
              <span className="num truncate text-xs text-muted-foreground">{autoTitle(order.customer_name, order.created_at, order.created_at)}</span>
            </span>
          </label>
        </RadioGroup>
      )}
      <Total label="Стане у зведеному" value={cents((target?.total ?? 0) + Number(order.total_price))} />
    </Shell>
  )
}

import { ArrowLeft, ArrowDownToLine, ArrowUpFromLine, Building2, Printer, ReceiptText, RefreshCw, Search, Send, Undo2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import { JournalFooter } from '@/components/shared/JournalFooter'
import { Segmented } from '@/components/shared/Segmented'
import { StateBlock } from '@/components/shared/StateBlock'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { chooseBranch, useBranchScope } from '@/features/branches/scope'
import { CashTabs } from '@/features/cash/CashPage'
import { CashDialog } from '@/features/cash/dialogs'
import { parseAmount } from '@/features/merged/model'
import { KeyValue } from '@/features/merged/parts'
import { useModuleOn } from '@/features/modules/api'
import { useMoneyWrites, useShifts } from '@/features/money/api'
import { attempt, receiptDone } from '@/features/money/form'
import { WAY_LABEL } from '@/features/money/model'
import { Card, Chip, Note, ReceiptBadge, WayLabel } from '@/features/money/parts'
import { Toggle } from '@/features/money/PayDialog'
import { printReceipt } from '@/features/money/print'
import { ReturnDialog } from '@/features/money/ReturnDialog'
import type { PayWay } from '@/features/money/types'
import { formatDateTime, formatInt, formatMoney } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'

import { usePosOrder, usePosOrders } from './api'
import { changeOf, failedSale, lastSale, POS_WAYS, type PosStep, stepOf, unissuedWay } from './model'
import type { PosOrder, PosTab } from './types'

interface PayForm {
  /** idempotency key: a second click or a repeat after a lost answer changes nothing */
  key: string
  method: PayWay
  given: string
  /** the phone terminal is not connected to the system: the cashier says that the money has come */
  confirmed: boolean
  send: boolean
}
const freshForm = (): PayForm => ({ key: crypto.randomUUID(), method: 'cash', given: '', confirmed: false, send: true })

/** the money goes to the drawer of one branch: with «Усі філії» in the header a branch is chosen first */
export function PosPage() {
  const { showBranch, branches, branchId } = useBranchScope()
  if (!showBranch) return <Counter key={branchId} />
  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-2">
        <CashTabs value="pay" />
      </div>
      <section className="grid min-h-0 flex-1 place-items-center rounded-lg border bg-card">
        <StateBlock icon={<Building2 />} title="Виберіть філію">
          <span className="flex flex-wrap justify-center gap-2">
            {branches.map((b) => (
              <Button key={b.id} variant="outline" onClick={() => chooseBranch(b.id)}>
                {b.name}
              </Button>
            ))}
          </span>
        </StateBlock>
      </section>
    </>
  )
}

/** «Каса» → «Оплата» (/cash, Pos-*): one screen for a client at the counter — payment with a receipt, return, cash in and out */
function Counter() {
  const [params, setParams] = useSearchParams()
  const number = params.get('order')
  const phone = usePhone()
  /** on a phone: what belongs to the open order, and what to the list */
  const inOrder = number ? '' : 'phone:hidden'
  const inList = number ? 'phone:hidden' : ''
  const [tab, setTab] = useState<PosTab>('pay')
  const [form, setForm] = useState(freshForm)
  /** change of the payment that has just been taken */
  const [change, setChange] = useState<{ number: string; sum: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<'return' | 'cashIn' | 'cashOut' | null>(null)
  const writes = useMoneyWrites()
  const fiscal = useModuleOn()('kasa')
  const drawers = useShifts().data ?? []
  const query = usePosOrder(number)
  const o = query.data
  const money = o?.money
  const step = o ? stepOf(o) : null
  const sale = money && lastSale(money)
  const ways = POS_WAYS.filter((w) => money?.ways.includes(w))
  const method = ways.includes(form.method) ? form.method : ways[0]
  const given = parseAmount(form.given)
  const back = money ? changeOf(money.due, given) : null
  const canPay = step === 'pay' && (method === 'cash' ? back !== null && !(form.given.trim() && given === null) : form.confirmed)

  const open = (n: string) => {
    if (n === number) return
    setForm(freshForm())
    setChange(null)
    // on a phone an order is a screen of its own
    setParams({ order: n }, { replace: !(phone && !number) })
  }
  const run = async (request: Promise<void>) => {
    setBusy(true)
    await request
    setBusy(false)
  }
  const pay = () =>
    run(
      attempt('Оплату не проведено')(writes.pay(money!.number, { key: form.key, method, amount: money!.due, receipt: true, send: form.send }), ({ receipt }) => {
        const sum = method === 'cash' ? (back ?? 0) : 0
        setChange({ number: money!.number, sum })
        setForm(freshForm())
        if (!receipt) return
        receiptDone(receipt, sum)
        if (receipt.state === 'done') setTab('receipts')
      }),
    )
  const issue = () => {
    const failed = failedSale(money!)
    return run(
      attempt('Чек не фіскалізовано')(
        failed ? writes.retry(failed.id) : writes.issue({ key: form.key, orderId: money!.orderId, method: unissuedWay(money!), amount: money!.missing, reason: 'Чек не фіскалізувався автоматично', send: true }),
        (r) => {
          receiptDone(r, change?.number === money!.number ? change.sum : 0)
          if (r.state === 'done') setTab('receipts')
        },
      ),
    )
  }

  return (
    <>
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        {number && (
          <Button variant="ghost" size="icon" aria-label="До списку" className="hidden phone:inline-flex" onClick={() => setParams({}, { replace: true })}>
            <ArrowLeft />
          </Button>
        )}
        {step === 'receipt' ? (
          <Button disabled={busy || !fiscal} aria-busy={busy || undefined} onClick={() => void issue()}>
            <RefreshCw />
            {failedSale(money!) ? 'Повторити фіскалізацію' : 'Фіскалізувати'}
          </Button>
        ) : (
          <Button className={inOrder} disabled={busy || !canPay} aria-busy={busy || undefined} onClick={() => void pay()}>
            <ReceiptText />
            {fiscal ? 'Фіскалізувати' : 'Провести оплату'}
          </Button>
        )}
        <div className={cn('contents phone:block phone:w-full', inList)}>
          <CashTabs value="pay" />
        </div>
        <span className="flex-1 phone:hidden" />
        <Button variant="outline" className={inOrder} disabled={!money || (money.fiscalized <= 0 && !(money.baf && money.baf.paid > money.baf.refunded))} onClick={() => setDialog('return')}>
          <Undo2 />
          Повернення
        </Button>
        <Button variant="outline" className={cn('phone:flex-1', inList)} disabled={!drawers.length} onClick={() => setDialog('cashIn')}>
          <ArrowDownToLine />
          Внесення
        </Button>
        <Button variant="outline" className={cn('phone:flex-1', inList)} disabled={!drawers.length} onClick={() => setDialog('cashOut')}>
          <ArrowUpFromLine />
          Видача готівки
        </Button>
        <div className={cn('flex items-center gap-1', inOrder)} role="group" aria-label="Дії з чеком">
          <Button variant="ghost" size="icon" aria-label="Друкувати чек" title="Друкувати чек" disabled={!sale} onClick={() => printReceipt(sale!.id)}>
            <Printer />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Надіслати чек" title="Надіслати чек" disabled={!sale} onClick={() => void attempt('Чек не надіслано')(writes.sendReceipt(sale!.id), () => toast.success('Чек надіслано'))}>
            <Send />
          </Button>
        </div>
      </div>

      <div className={cn('grid min-h-0 flex-1 grid-cols-[300px_minmax(0,1fr)_320px] gap-4 phone:grid-cols-1 phone:gap-3', number ? 'phone:flex-none phone:[&>*:first-child]:hidden' : 'phone:[&>*:not(:first-child)]:hidden')}>
        <OrderList tab={tab} onTab={setTab} selected={number} onOpen={open} />
        {!number ? (
          <Blank title="Виберіть замовлення" />
        ) : query.isError ? (
          <Blank title="Замовлення не відкрито" />
        ) : !o ? (
          <Skeleton className="rounded-lg" />
        ) : (
          <OrderCard o={o} />
        )}
        <div className="flex min-h-0 flex-col gap-4 overflow-auto phone:-order-1 phone:gap-3 phone:[&>*:last-child:not(:first-child)]:hidden">
          {o && step && (
            <PaymentCard o={o} step={step} change={change?.number === o.money.number ? change.sum : 0}>
              <Segmented ariaLabel="Спосіб оплати" value={method} onChange={(m) => setForm({ ...form, method: m })} className="w-full [&>button]:flex-1 [&>button]:justify-center" options={ways.map((m) => ({ value: m, label: <WayLabel m={m} /> }))} />
              {method === 'cash' ? (
                <>
                  <Field label="Отримано" error={back === null && 'Менше за суму'}>
                    <InputWithUnit unit="₴" aria-label="Отримано" aria-invalid={back === null || undefined} value={form.given} onChange={(e) => setForm({ ...form, given: e.target.value })} />
                  </Field>
                  <div className="flex items-center justify-between text-lg font-semibold">
                    <span>Решта</span>
                    <span className="num">{formatMoney(back ?? 0)}</span>
                  </div>
                </>
              ) : (
                <Toggle label="Оплата на терміналі пройшла" on={form.confirmed} onChange={(confirmed) => setForm({ ...form, confirmed })} />
              )}
              <Toggle label="Надіслати чек клієнту" on={form.send} onChange={(send) => setForm({ ...form, send })} />
            </PaymentCard>
          )}
          <Card title="Готівка в касі">
            <div className="flex flex-col gap-2.5 p-4 text-sm">
              {drawers.map((d) => (
                <KeyValue key={d.companyId} label={d.companyName}>
                  {formatMoney(d.drawer)}
                </KeyValue>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {dialog === 'return' && number && <ReturnDialog orderRef={number} onClose={() => setDialog(null)} />}
      {(dialog === 'cashIn' || dialog === 'cashOut') && <CashDialog shift={drawers.find((d) => d.companyId === money?.companyId) ?? drawers[0]} drawers={drawers} kind={dialog} onClose={() => setDialog(null)} />}
    </>
  )
}

const Blank = ({ title }: { title: string }) => (
  <section className="grid place-items-center rounded-lg border bg-card">
    <StateBlock icon={<Search />} title={title} />
  </section>
)

function OrderList({ tab, onTab, selected, onOpen }: { tab: PosTab; onTab: (t: PosTab) => void; selected: string | null; onOpen: (number: string) => void }) {
  const phone = usePhone()
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = window.setTimeout(() => setQ(text.trim()), 200)
    return () => window.clearTimeout(t)
  }, [text])
  const list = usePosOrders(tab, q)
  const rows = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? [], [list.data])
  // a scanned number, or the only order that fits, opens itself
  const only = q && !list.isPlaceholderData && rows.length === 1 ? rows[0].number : null
  useEffect(() => {
    if (only) onOpen(only)
    // only a new answer of the search opens an order: `onOpen` is new on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [only])
  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card">
      <h2 className="m-0 flex h-10 flex-none items-center border-b bg-muted px-4 text-sm font-semibold">Замовлення</h2>
      <div className="flex flex-none flex-col gap-3 border-b p-4">
        <div className="relative">
          <Input autoFocus={!phone} className="pr-10" placeholder="Номер, телефон, імʼя" aria-label="Пошук замовлення" value={text} onChange={(e) => setText(e.target.value)} />
          <Search className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
        </div>
        <Segmented
          ariaLabel="Список"
          // a search goes over all orders
          value={q ? null : tab}
          onChange={(t) => {
            setText('')
            setQ('')
            onTab(t)
          }}
          className="w-full [&>button]:flex-1 [&>button]:justify-center"
          options={[
            { value: 'pay', label: 'До оплати' },
            { value: 'receipts', label: 'Оплачені' },
          ]}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-auto" aria-busy={!list.data || undefined}>
        {rows.map((r) => (
          <button
            key={r.id}
            type="button"
            aria-current={r.number === selected || undefined}
            onClick={() => onOpen(r.number)}
            className={cn('flex min-h-14 w-full cursor-pointer items-center gap-2.5 border-0 border-b bg-transparent px-4 py-2 text-left outline-none focus-visible:bg-accent', r.number === selected ? 'bg-accent shadow-[inset_3px_0_0_var(--primary)]' : 'hover:bg-accent/60')}
          >
            <span className="min-w-0 flex-1">
              <span className="mono block text-[13px] font-medium">{r.number}</span>
              <span className="block truncate text-xs leading-4 text-muted-foreground">{r.client}</span>
            </span>
            <span className="num flex-none text-sm">{formatMoney(r.amount)}</span>
          </button>
        ))}
        {list.data && !rows.length && <p className="m-0 p-4 text-center text-[13px] text-muted-foreground">{list.isError ? 'Не вдалося завантажити' : q ? 'Нічого не знайдено' : tab === 'pay' ? 'Усе оплачено' : 'Чеків сьогодні ще немає'}</p>}
      </div>
      {list.hasNextPage && <JournalFooter total={list.data?.pages[0].total ?? 0} forms={['замовлення', 'замовлення', 'замовлень']} hasMore fetchingMore={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />}
    </section>
  )
}

function OrderCard({ o }: { o: PosOrder }) {
  const { money: m } = o
  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card">
      <div className="flex h-10 flex-none items-center justify-between gap-3 border-b bg-muted px-4">
        <h2 className="m-0 text-sm font-semibold">
          Замовлення{' '}
          <Link to={`/orders/${encodeURIComponent(m.number)}`} className="text-inherit no-underline hover:underline">
            {m.number}
          </Link>
        </h2>
        <StatusBadge status={o.status} />
      </div>
      <div className="flex flex-none flex-col gap-2 border-b p-4 text-sm">
        <KeyValue label="Клієнт">{m.client}</KeyValue>
        <KeyValue label="Телефон">{o.phone ? formatPhone(o.phone) : '—'}</KeyValue>
        <KeyValue label="Компанія">{m.companyName}</KeyValue>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="tbl mob-fit num w-full table-fixed border-collapse text-sm">
          <thead>
            <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:h-9 [&>th]:border-b [&>th]:bg-card [&>th]:text-xs [&>th]:font-medium [&>th]:text-muted-foreground">
              <th className="pl-4 text-left">Товар</th>
              <th className="w-24 px-3 text-right">Кількість</th>
              <th className="w-32 pr-4 text-right">Сума</th>
            </tr>
          </thead>
          <tbody>
            {o.items.map((i) => (
              <tr key={i.id} className="h-[52px] [&>td]:border-b [&>td]:py-1.5">
                <td className="pl-4">{i.name}</td>
                <td className="px-3 text-right whitespace-nowrap">
                  {formatInt(i.qty)} {i.unit}
                </td>
                <td className="pr-4 text-right whitespace-nowrap">{formatMoney(i.price - i.discount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex h-12 flex-none items-center justify-between border-t px-4 text-[13px] text-muted-foreground">
        Разом
        <span className="num text-base font-semibold text-foreground">{formatMoney(m.total)}</span>
      </div>
    </section>
  )
}

/** `children` — the form of a payment, shown while the order waits for the money */
function PaymentCard({ o, step, change, children }: { o: PosOrder; step: PosStep; change: number; children: React.ReactNode }) {
  const { money: m } = o
  const failed = failedSale(m)
  const sale = lastSale(m)
  const taken = step === 'done' || step === 'receipt'
  return (
    <>
      {step === 'receipt' && (
        <Note tone="bad">
          <b className="font-semibold">Не фіскалізовано.</b> {failed?.error?.text}
        </Note>
      )}
      {step === 'merged' && <Note tone="warn">Оплачується через {o.mergedNumber}</Note>}
      {step === 'account' && <Note tone="warn">{m.companyName} приймає лише оплату на рахунок</Note>}
      <Card title="Оплата">
        <div className="flex flex-col gap-3 p-4 text-sm">
          <div className="flex items-end justify-between gap-2">
            <div className="flex flex-col">
              <span className="text-xs leading-4 text-muted-foreground">{taken ? 'Сплачено' : 'До сплати'}</span>
              <span className="num text-[22px] leading-[30px] font-semibold">{formatMoney(taken ? m.received : step === 'closed' ? 0 : m.due)}</span>
            </div>
            {step === 'receipt' && <Chip className="bg-destructive text-white">Не фіскалізовано</Chip>}
            {step === 'done' && sale && <ReceiptBadge r={{ state: 'done', kind: m.fiscalized > 0 ? 'sale' : 'return' }} />}
          </div>
          {step === 'pay' && children}
          {taken && (
            <>
              <KeyValue label="Спосіб оплати">{WAY_LABEL[step === 'receipt' ? unissuedWay(m) : (sale?.method ?? m.method ?? 'bank')]}</KeyValue>
              {change > 0 && <KeyValue label="Решта">{formatMoney(change)}</KeyValue>}
              {step === 'done' && sale && (
                <>
                  <KeyValue label="Чек">
                    <Link to={`/cash/${sale.id}`} className="text-inherit no-underline hover:underline">
                      ФН {sale.number}
                    </Link>
                  </KeyValue>
                  <KeyValue label="Фіскалізовано">{formatDateTime(sale.at)}</KeyValue>
                </>
              )}
              {m.refunded > 0 && <KeyValue label="Повернено">{formatMoney(m.refunded)}</KeyValue>}
            </>
          )}
        </div>
      </Card>
    </>
  )
}

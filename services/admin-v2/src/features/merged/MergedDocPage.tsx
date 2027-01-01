import { format } from 'date-fns'
import { ArrowLeft, Banknote, Check, CircleAlert, Clock3, CreditCard, Landmark, ListPlus, Pencil, Printer, ReceiptText, RefreshCw, RotateCcw, Send, Trash2, TriangleAlert, Undo2, Ungroup, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { CancelPaymentDialog } from '@/components/order/requisites/PaymentPaid'
import { IcoTile } from '@/components/order/requisites/parts'
import { StateBlock } from '@/components/shared/StateBlock'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api'
import { openPrint } from '@/features/print-forms/api'
import { now } from '@/lib/clock'
import { REAL_ORDERS } from '@/lib/env'
import { formatDate, formatDateTime, formatInt, formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useMerged, useMergedWrites } from './api'
import { AddOrdersDialog, DisbandDialog, InvoiceDialog, PaymentDialog, RequisitesDialog } from './dialogs'
import { overdueDays, ruleText } from './model'
import { Collected, KeyValue, MergedHistory, PrintForms } from './parts'
import { showError } from './showError'
import type { MergedOrder, MergedPayment, MergedPayMethod, MergedView } from './types'

const PAY_ICON: Record<MergedPayMethod, typeof Landmark> = { bank: Landmark, cash: Banknote, card: CreditCard }
const PAY_LABEL: Record<MergedPayMethod, string> = { bank: 'На рахунок', cash: 'Готівка', card: 'Картка' }
const CHANNEL = { email: 'Email', edo: 'Вчасно.ЕДО', telegram: 'Telegram' }

/** Document «Зведене ЗВ-…» (/super-orders/:id, Merged-Open, Merged-Part) */
export function MergedDocPage() {
  const { id = '' } = useParams()
  const number = decodeURIComponent(id)
  const navigate = useNavigate()
  const q = useMerged(number)
  if (q.isError)
    return (
      <section className="mt-2 rounded-lg border bg-card">
        <StateBlock className="min-h-[420px]" tone="error" icon={<CircleAlert />} title={q.error instanceof ApiError && q.error.status === 404 ? `Зведене ${number} не знайдено` : 'Не вдалося завантажити зведене'}>
          <Button variant="outline" onClick={() => navigate('/super-orders')}>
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
  return <MergedDocument doc={q.data} />
}

type DialogKind = 'add' | 'invoice' | 'pay' | 'disband' | 'requisites'

function MergedDocument({ doc }: { doc: MergedView }) {
  const navigate = useNavigate()
  const writes = useMergedWrites()
  const [dialog, setDialog] = useState<DialogKind | null>(null)
  const [history, setHistory] = useState(false)
  const [canceling, setCanceling] = useState<MergedPayment | null>(null)
  const [busy, setBusy] = useState(false)
  const close = () => setDialog(null)
  const isOpen = doc.state === 'open'

  /** request → toast; the dialog stays open with an error */
  const act = async (p: Promise<unknown>, done: string, failed: string) => {
    setBusy(true)
    try {
      await p
      toast.success(done)
      close()
    } catch (e) {
      showError(failed)(e)
    } finally {
      setBusy(false)
    }
  }
  const disband = async () => {
    try {
      // leave first: the document is gone once the request is done
      navigate('/super-orders')
      await writes.disband(doc.number)
      toast.success(`${doc.number} розформовано`)
    } catch (e) {
      showError('Не розформовано')(e)
    }
  }
  const remove = (o: MergedOrder) => (doc.orders.length === 1 ? setDialog('disband') : void act(writes.removeOrder(doc.number, o.id), `${o.number} прибрано зі зведеного`, 'Замовлення не прибрано'))

  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-4">
        <div className="flex flex-none items-center gap-2">
          {isOpen && (
            <>
              <Button size="main" disabled={doc.due <= 0} onClick={() => setDialog('invoice')}>
                <ReceiptText />
                Виставити рахунок
              </Button>
              <Button variant="outline" onClick={() => setDialog('add')}>
                <ListPlus />
                Додати замовлення
              </Button>
            </>
          )}
          {(doc.state === 'invoiced' || doc.state === 'partial') && (
            <>
              <Button size="main" onClick={() => setDialog('pay')}>
                <Landmark />
                Внести оплату
              </Button>
              <Button
                variant="outline"
                disabled={busy || doc.payments.length > 0}
                title={doc.payments.length ? 'Є надходження' : undefined}
                onClick={() => void act(writes.cancelInvoice(doc.number), `Рахунок ${doc.invoice!.number} скасовано`, 'Рахунок не скасовано')}
              >
                <Undo2 />
                Скасувати рахунок
              </Button>
            </>
          )}
        </div>
        <Steps current={isOpen ? 0 : doc.state === 'paid' ? 3 : 1} />
        <div className="flex flex-none items-center gap-1" role="group" aria-label="Дії зі зведеним">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Друковані форми" title="Друковані форми">
                <Printer />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <PrintForms kind="dropdown" doc={doc} />
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="ghost" size="icon" aria-label="Хронологія змін" title="Хронологія змін" onClick={() => setHistory(true)}>
            <RotateCcw />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Розформувати зведене" title={isOpen ? 'Розформувати зведене' : 'Рахунок уже виставлено'} disabled={!isOpen} onClick={() => setDialog('disband')}>
            <Ungroup />
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4">
      <section aria-label="Реквізити зведеного" className="flex flex-none items-center gap-3 rounded-lg border bg-card px-4 py-2 phone:px-3">
        <div className="flex min-w-0 flex-1 phone:grid phone:grid-cols-2 phone:gap-y-2">
          <Req label="Платник" value={doc.payerName} flex={1.4} />
          <Req label="Назва" value={doc.title} flex={2} />
          <Req label="Умова рахунку" value={ruleText(doc.rule)} flex={1.2} />
          <Req label="Відповідальний" value={doc.managerName} flex={1} />
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Змінити реквізити" title="Змінити реквізити" onClick={() => setDialog('requisites')}>
          <Pencil />
        </Button>
      </section>

      {doc.changedTo !== null && (
        <div role="alert" className="flex flex-none items-center gap-2.5 rounded-lg border border-warning/50 bg-warning-soft px-4 py-2 text-[13px] text-warning">
          <TriangleAlert className="size-4 flex-none" />
          <span className="num flex-1">
            Сума замовлень змінилась: у рахунку {formatMoney(doc.invoice!.amount)}, зараз {formatMoney(doc.changedTo)}
          </span>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void act(writes.refreshInvoice(doc.number), `Рахунок ${doc.invoice!.number} оновлено`, 'Рахунок не оновлено')}>
            <RefreshCw />
            Оновити рахунок
          </Button>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_344px] phone:grid-cols-1 phone:flex-none gap-4">
        <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card">
          <CardHead title="Замовлення">
            <span className="num inline-flex h-[18px] min-w-[22px] items-center justify-center rounded-full bg-foreground/8 px-1.5 text-[11px] text-muted-foreground">{formatInt(doc.orders.length)}</span>
          </CardHead>
          <div className="min-h-0 flex-1 overflow-auto">
            <OrdersTable orders={doc.orders} onOpen={(n) => navigate(`/orders/${encodeURIComponent(n)}`)} onRemove={isOpen ? remove : undefined} busy={busy} />
          </div>
        </section>

        <div className="flex min-h-0 flex-col gap-4 overflow-auto">
          <section className="flex-none rounded-lg border bg-card">
            <CardHead title="Рахунок">
              {doc.invoice && (
                <span className="-mr-2 flex">
                  <Button variant="ghost" size="icon-sm" aria-label="Надіслати ще раз" title="Надіслати ще раз" disabled={busy || !doc.invoice.channels.length} onClick={() => void act(writes.sendInvoice(doc.number), `Рахунок ${doc.invoice!.number} надіслано`, 'Рахунок не надіслано')}>
                    <Send />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label="Друкувати рахунок" title="Друкувати рахунок" onClick={() => openPrint({ type: 'merged', form: 'invoice', ref: doc.number })}>
                    <Printer />
                  </Button>
                </span>
              )}
            </CardHead>
            <div className="flex flex-col gap-2.5 p-4 text-sm">{doc.invoice ? <InvoiceInfo doc={doc} /> : <RuleInfo doc={doc} />}</div>
          </section>
          <section className="flex-none rounded-lg border bg-card">
            <CardHead title="Надходження" />
            {doc.payments.length === 0 && <p className="m-0 px-4 py-3 text-xs text-muted-foreground">Надходжень ще немає</p>}
            {doc.payments.map((p) => {
              const Icon = PAY_ICON[p.method]
              return (
                <div key={p.id} className="flex items-center gap-2.5 border-b px-4 py-2.5 last:border-b-0">
                  <IcoTile tone="ok">
                    <Icon />
                  </IcoTile>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="mono text-[13px]">{p.number}</span>
                    <span className="num truncate text-xs text-muted-foreground">
                      {formatDate(p.at)} · {PAY_LABEL[p.method]}
                    </span>
                  </span>
                  <span className="num font-medium">{formatMoney(p.amount)}</span>
                  {/* the samples keep no parts of a payment to take back */}
                  {REAL_ORDERS && !p.fromBank && (
                    <Button variant="ghost" size="icon-sm" className="-mr-2" aria-label={`Скасувати ${p.number}`} title="Скасувати оплату" onClick={() => setCanceling(p)}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
              )
            })}
          </section>
        </div>
      </div>

      <section aria-label="Підсумок" className="flex h-[76px] flex-none items-center justify-between gap-6 rounded-lg border bg-card px-5 py-3">
        <Stat label="Сума замовлень" value={doc.total} />
        <Stat label="Надійшло" value={doc.received} />
        <div className="flex flex-col items-end">
          <span className={cn('flex items-center gap-1 text-xs leading-4', doc.state === 'paid' ? 'text-success' : 'text-muted-foreground')}>
            {doc.state === 'paid' && <Check className="size-3.5" />}
            {doc.state === 'paid' ? 'Оплачено' : 'До сплати'}
          </span>
          <span className="num text-[22px] leading-[30px] font-semibold">{formatMoney(doc.state === 'paid' ? doc.total : doc.due)}</span>
        </div>
      </section>

      </div>

      <MergedHistory doc={history ? doc : null} onClose={() => setHistory(false)} />
      {canceling && <CancelPaymentDialog number={canceling.number} amount={canceling.amount} cancel={(reason) => writes.cancelPayment(doc.number, canceling.id, reason)} onClose={() => setCanceling(null)} />}
      {dialog === 'add' && <AddOrdersDialog doc={doc} onClose={close} onAdd={(ids) => act(writes.addOrders(doc.number, ids), `Додано до ${doc.number}`, 'Замовлення не додано')} />}
      {dialog === 'invoice' && <InvoiceDialog doc={doc} onClose={close} onIssue={(b) => act(writes.issueInvoice(doc.number, b), 'Рахунок виставлено', 'Рахунок не виставлено')} />}
      {dialog === 'pay' && <PaymentDialog doc={doc} onClose={close} onPay={(b) => act(writes.pay(doc.number, b), `Внесено ${formatMoney(b.amount)}`, 'Оплату не внесено')} />}
      {dialog === 'requisites' && <RequisitesDialog doc={doc} onClose={close} onSave={(b) => act(writes.patch(doc.number, b), 'Реквізити збережено', 'Реквізити не збережено')} />}
      {dialog === 'disband' && <DisbandDialog doc={doc} onClose={close} onConfirm={disband} />}
    </>
  )
}

function RuleInfo({ doc }: { doc: MergedView }) {
  return (
    <>
      <Collected total={doc.due} rule={doc.rule} ruleEndsAt={doc.ruleEndsAt} ready={doc.ready} />
      <KeyValue label="Умова">{ruleText(doc.rule).split(' · ')[0]}</KeyValue>
      {doc.contract && (
        <KeyValue label="Договір">
          <Link to={`/clients/contracts/${doc.contractId}`} className="text-primary no-underline hover:underline">
            {doc.contract}
          </Link>
        </KeyValue>
      )}
      {doc.ready && (
        <span className="flex items-center gap-1.5 text-[13px] text-warning">
          <Clock3 className="size-4" />
          Час виставити рахунок
        </span>
      )}
    </>
  )
}

function InvoiceInfo({ doc }: { doc: MergedView }) {
  const i = doc.invoice!
  return (
    <>
      <KeyValue label="Номер">
        <span className="mono text-[13px]">{i.number}</span>
      </KeyValue>
      <KeyValue label="Дата">{formatDate(i.date)}</KeyValue>
      <KeyValue label="Сплатити до">
        <span className={cn(doc.overdue && 'text-destructive')} title={doc.overdue ? `Прострочено ${overdueDays(i.dueDate, now())} дн.` : undefined}>
          {formatDate(i.dueDate)}
        </span>
      </KeyValue>
      <KeyValue label="Організація">{i.companyName}</KeyValue>
      <KeyValue label="Сума" strong>
        {formatMoney(i.amount)}
      </KeyValue>
      {i.sentAt && (
        <span className="num flex items-center gap-1.5 text-xs text-muted-foreground">
          <Send className="size-3.5 flex-none" />
          Надіслано: {i.channels.map((c) => CHANNEL[c]).join(', ')} · {format(new Date(i.sentAt), 'dd.MM HH:mm')}
        </span>
      )}
      {i.problem && (
        <span role="alert" className="flex items-start gap-1.5 text-xs text-warning">
          <TriangleAlert className="mt-px size-3.5 flex-none" />
          Не надіслано. {i.problem}
        </span>
      )}
    </>
  )
}

function OrdersTable({ orders, onOpen, onRemove, busy }: { orders: MergedOrder[]; onOpen: (number: string) => void; onRemove?: (o: MergedOrder) => void; busy: boolean }) {
  const th = 'sticky top-0 z-[1] h-9 border-b bg-card px-3 text-xs font-medium whitespace-nowrap text-muted-foreground'
  return (
    <table className="tbl num [--tbl-min:860px] w-full table-fixed border-collapse text-sm">
      <thead>
        <tr>
          <th className={cn(th, 'w-14 text-center')} title="Стан оплати">
            Опл.
          </th>
          <th className={cn(th, 'w-[140px] text-left')}>Замовлення</th>
          <th className={cn(th, 'text-left')}>Контакт</th>
          <th className={cn(th, 'w-[152px] text-left')}>Стан</th>
          <th className={cn(th, 'w-[102px] text-left')}>Дедлайн</th>
          <th className={cn(th, onRemove ? 'w-[118px]' : 'w-[160px] pr-4', 'text-right')}>Сума</th>
          {onRemove && <th className={cn(th, 'w-12')} aria-label="Дії" />}
        </tr>
      </thead>
      <tbody>
        {orders.map((o) => (
          <tr key={o.id} onDoubleClick={() => onOpen(o.number)} className={cn('h-[52px] cursor-default hover:[&>td]:bg-accent/60 [&>td]:border-b [&>td]:px-3', o.excluded && 'text-muted-foreground')}>
            <td className="text-center">
              <span role="img" aria-label={o.paid ? 'Оплачено' : 'Очікує оплати'} title={o.paid ? 'Оплачено' : 'Очікує оплати'} className={cn('inline-grid size-6 place-items-center rounded-full align-middle', o.paid ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning')}>
                {o.paid ? <Check className="size-3.5" /> : <Clock3 className="size-3.5" />}
              </span>
            </td>
            <td>
              <Link to={`/orders/${encodeURIComponent(o.number)}`} className="mono text-foreground no-underline hover:text-primary hover:underline">
                {o.number}
              </Link>
              <div className="text-xs leading-4 text-muted-foreground">{formatDateTime(o.createdAt)}</div>
            </td>
            <td className="truncate">{o.contactName}</td>
            <td>
              <StatusBadge status={o.status} />
            </td>
            <td>{o.deadline ? formatDate(o.deadline) : '—'}</td>
            <td className={cn('text-right whitespace-nowrap', !onRemove && 'pr-4!')}>
              <span className={cn(o.excluded && 'line-through')}>{formatMoney(o.sum)}</span>
              {!o.paid && o.paidAmount > 0 && <div className="text-xs leading-4 text-muted-foreground">сплачено {formatMoney(o.paidAmount)}</div>}
            </td>
            {onRemove && (
              <td className="px-2!">
                <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`Прибрати зі зведеного ${o.number}`} title="Прибрати зі зведеного" onClick={() => onRemove(o)}>
                  <X />
                </Button>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function CardHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex h-10 flex-none items-center justify-between rounded-t-[7px] border-b bg-muted px-4">
      <h2 className="m-0 text-sm font-semibold">{title}</h2>
      {children}
    </div>
  )
}

function Req({ label, value, flex }: { label: string; value: string; flex: number }) {
  return (
    <div style={{ flex: `${flex} 1 0` }} className="flex min-w-0 flex-col border-l px-4 py-1 first:border-l-0 first:pl-1 phone:border-l-0 phone:px-0">
      <span className="text-xs leading-4 whitespace-nowrap text-muted-foreground">{label}</span>
      <span className="num truncate text-[13px] leading-[18px]" title={value}>
        {value}
      </span>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col">
      <span className="text-xs leading-4 whitespace-nowrap text-muted-foreground">{label}</span>
      <span className="num">{formatMoney(value)}</span>
    </div>
  )
}

const STEPS = ['Відкрите', 'Рахунок', 'Оплачено']

/** `current` = 3: everything is done */
function Steps({ current }: { current: number }) {
  return (
    <ol aria-label="Етапи зведеного" className="mx-auto flex w-full max-w-[360px] min-w-0 flex-1 items-start">
      {STEPS.map((s, i) => {
        const done = i < current
        const cur = i === current
        return (
          <li key={s} aria-current={cur ? 'step' : undefined} className="relative flex min-w-0 flex-1 flex-col items-center gap-1">
            {i > 0 && <span className={cn('absolute top-[9px] right-1/2 left-[-50%] h-px', done || cur ? 'bg-primary' : 'bg-border')} />}
            <span className={cn('num relative z-[1] grid size-[18px] place-items-center rounded-full text-[10px] font-semibold', done && 'bg-primary text-primary-foreground', cur && 'bg-background text-primary shadow-[0_0_0_2px_var(--primary),0_0_0_5px_color-mix(in_oklab,var(--primary)_18%,transparent)]', !done && !cur && 'border bg-background text-muted-foreground')}>
              {done ? <Check className="size-3" strokeWidth={3} /> : i + 1}
            </span>
            <span className={cn('text-[11px] leading-[14px]', cur ? 'font-semibold text-primary' : done ? 'text-foreground' : 'text-muted-foreground')}>{s}</span>
          </li>
        )
      })}
    </ol>
  )
}

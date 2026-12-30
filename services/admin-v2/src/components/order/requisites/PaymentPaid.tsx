import { Banknote, ChevronRight, CreditCard, FileText, Folder, Hash, History, Landmark, Printer, ReceiptText, RefreshCw, Send, Trash2, TriangleAlert, UserRound, Wallet } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useMoneyWrites } from '@/features/money/api'
import { byText, needsReceipt, WAY_LABEL } from '@/features/money/model'
import { attempt } from '@/features/money/form'
import { printReceipt } from '@/features/money/print'
import type { OrderMoney, Payment } from '@/features/money/types'
import { useModuleOn } from '@/features/modules/api'
import { openPrint, useOrderDocs, useSendDoc } from '@/features/print-forms/api'
import { FORM_LABEL } from '@/features/print-forms/model'
import { formatDate, formatDateTime, formatMoney } from '@/lib/format'
import type { Order } from '@/types'

import { MegaTop } from './MegaMenu'
import { IcoTile, Line, SecHead, Stages } from './parts'

function Act({ icon: Icon, label, disabled, onClick }: { icon: typeof Printer; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <Button variant="outline" size="icon-sm" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      <Icon />
    </Button>
  )
}

/**
 * «Оплата» of a paid order (Order-Detail-Paid — card / gateway, Order-Detail-Paid-Bank — bank transfer):
 * paid amount with stages, the payments, the fiscal receipts or the documents with actions.
 */
export function PaymentPaid({ order, money: m, editable, onReceipt }: { order: Order; money: OrderMoney; editable: boolean; onReceipt: () => void }) {
  const fiscal = useModuleOn()('kasa')
  const live = m.payments.filter((p) => !p.canceled)
  const last = live.at(-1)
  const bank = live.length ? live.every((p) => !needsReceipt(p.method)) : order.payment_method === 'bank'
  const receipts = m.receipts.filter((r) => r.kind === 'sale' || r.kind === 'return')
  const issued = receipts.findLast((r) => r.kind === 'sale' && r.state === 'done')
  const refunded = m.received > 0 && m.refunded >= m.received
  return (
    <>
      <MegaTop
        left={
          <>
            <IcoTile tone="primary">
              <Wallet />
            </IcoTile>
            <span className="text-base leading-6 font-semibold">Оплата</span>
            {refunded ? (
              <span className="inline-flex h-6 items-center rounded-sm bg-muted px-2 text-xs font-medium text-muted-foreground">Гроші повернено</span>
            ) : m.missing > 0 ? (
              <span className="num inline-flex h-6 items-center gap-1 rounded-sm bg-warning-soft px-2 text-xs font-medium text-warning">
                <TriangleAlert className="size-3" />
                Оплачено · без чека {formatMoney(m.missing)}
              </span>
            ) : (
              <span className="inline-flex h-6 items-center gap-1 rounded-sm bg-success-soft px-2 text-xs font-medium text-success">✓ Оплачено · {bank ? 'Проведено' : 'фіскалізовано'}</span>
            )}
          </>
        }
        right={
          editable &&
          m.missing > 0 && (
            <Button size="sm" onClick={onReceipt}>
              <ReceiptText />
              {fiscal ? 'Фіскалізувати чек' : 'Внести чек'}
            </Button>
          )
        }
      />
      <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)] phone:grid-cols-1 gap-0 phone:gap-4 phone:[&>*]:border-l-0 phone:[&>*]:px-0 [&>*]:min-w-0 [&>*]:border-l [&>*]:px-5 [&>*:first-child]:border-l-0 [&>*:first-child]:pl-0">
        <div className="flex flex-col gap-1">
          <span className="text-xs leading-4 text-muted-foreground">Оплачено</span>
          <span className="flex items-baseline gap-2">
            <span className="num text-[26px] leading-8 font-semibold">{formatMoney(m.received)}</span>
            {last && <span className="num text-xs text-muted-foreground">{formatDateTime(last.at)}</span>}
          </span>
          {m.refunded > 0 && <span className="num text-[13px] text-muted-foreground">Повернено {formatMoney(m.refunded)}</span>}
          <Stages
            done={bank ? 2 : m.missing > 0 ? 1 : issued?.sentAt ? 3 : 2}
            steps={
              bank
                ? [{ label: 'Рахунок' }, { label: 'Оплачено', time: last && formatDateTime(last.at) }, { label: 'Документи' }]
                : [
                    { label: 'Оплачено', time: last && formatDateTime(last.at) },
                    { label: 'Фіскалізовано', time: m.missing > 0 || !issued ? undefined : formatDateTime(issued.at) },
                    { label: 'Чек надіслано', time: issued?.sentAt ? formatDateTime(issued.sentAt) : undefined },
                  ]
            }
          />
        </div>
        <div className="flex max-h-56 flex-col gap-1.5 overflow-auto">
          <SecHead icon={<Landmark />}>Оплата</SecHead>
          <Payments money={m} editable={editable} />
        </div>
        <div className="flex max-h-56 flex-col gap-1.5 overflow-auto">
          {bank ? <BankDocs number={order.number} /> : <Receipts receipts={receipts} />}
        </div>
      </div>
    </>
  )
}

/** payments of the order: how much, how, who posted it; one posted by hand may be canceled */
export function Payments({ money, editable }: { money: OrderMoney; editable: boolean }) {
  const writes = useMoneyWrites()
  const [canceling, setCanceling] = useState<Payment | null>(null)
  return (
    <>
      {money.baf && (
        <div className="border-b pb-1.5 last:border-b-0">
          <Line icon={<History />}>
            <span className="num font-medium">
              BAF · {formatMoney(money.baf.paid)}
            </span>
          </Line>
          <Line icon={<Hash />}>
            <span className="num">{money.baf.number}</span>
          </Line>
        </div>
      )}
      {money.payments
        .filter((p) => !p.canceled)
        .map((p) => (
          <div key={p.id} className="flex items-start gap-2 border-b pb-1.5 last:border-b-0">
            <div className="min-w-0 flex-1">
              <Line icon={p.method === 'cash' ? <Banknote /> : p.method === 'bank' ? <Landmark /> : <CreditCard />}>
                <span className="num font-medium">
                  {WAY_LABEL[p.method]} · {formatMoney(p.amount)}
                </span>
              </Line>
              <Line icon={<Hash />} copy={p.externalId ?? undefined}>
                <span className="num">
                  {p.number}
                  {p.externalId && ` · ${p.method === 'bank' ? 'п/д №' : 'ID'} ${p.externalId}`}
                </span>
              </Line>
              <Line icon={<UserRound />}>
                <span className="num" title={p.posting.reason}>
                  {byText(p.posting)} · {formatDateTime(p.posting.at)}
                </span>
              </Line>
            </div>
            {/* a part of a payment of a super-order is canceled there */}
            {editable && !p.number.includes('/') && p.posting.manual && !p.confirmedAt && !p.operationId && (
              <Button variant="ghost" size="icon-sm" aria-label={`Скасувати ${p.number}`} title="Скасувати оплату" onClick={() => setCanceling(p)}>
                <Trash2 />
              </Button>
            )}
          </div>
        ))}
      {canceling && <CancelPaymentDialog number={canceling.number} amount={canceling.amount} cancel={(reason) => writes.cancelPayment(canceling.id, reason)} onClose={() => setCanceling(null)} />}
    </>
  )
}

export function CancelPaymentDialog({ number, amount, cancel, onClose }: { number: string; amount: number; cancel: (reason: string) => Promise<unknown>; onClose: () => void }) {
  const [reason, setReason] = useState('')
  return (
    <FormDialog
      title={`Скасувати оплату ${formatMoney(amount)}`}
      width={440}
      onClose={onClose}
      action={{
        label: 'Скасувати оплату',
        icon: <Trash2 />,
        destructive: true,
        disabled: !reason.trim(),
        run: () =>
          attempt('Оплату не скасовано')(cancel(reason), () => {
            toast.success(`Оплату ${number} скасовано`)
            onClose()
          }),
      }}
    >
      <Field label="Причина">
        <Input autoFocus aria-label="Причина" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </FormDialog>
  )
}

function Receipts({ receipts }: { receipts: OrderMoney['receipts'] }) {
  const navigate = useNavigate()
  const writes = useMoneyWrites()
  const last = receipts.findLast((r) => r.state === 'done')
  return (
    <>
      <SecHead icon={<ReceiptText />}>Чеки</SecHead>
      {!receipts.length && <span className="text-[13px] text-muted-foreground">Немає</span>}
      {receipts.map((r) => (
        <button key={r.id} type="button" onClick={() => navigate(`/cash/${r.id}`)} className="flex cursor-pointer items-center gap-2 rounded-md border-none bg-transparent p-1 text-left hover:bg-accent">
          {r.state === 'error' ? <RefreshCw className="size-4 flex-none text-destructive" /> : <FileText className="size-4 flex-none text-muted-foreground" />}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="num truncate text-[13px]">
              {r.kind === 'return' ? 'Повернення' : 'Чек'} {r.number ? `ФН ${r.number}` : 'не фіскалізовано'} · {formatMoney(r.amount)}
            </span>
            <span className={`num truncate text-xs ${r.state === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}>{r.state === 'error' ? r.error?.text : `${byText(r.posting)} · ${formatDateTime(r.at)}`}</span>
          </span>
          <ChevronRight className="size-4 text-muted-foreground" />
        </button>
      ))}
      {last && (
        <div className="mt-1 flex gap-1.5">
          <Act icon={Printer} label="Друк чека" onClick={() => printReceipt(last.id)} />
          <Act icon={Send} label="Надіслати чек клієнту" onClick={() => void attempt('Чек не надіслано')(writes.sendReceipt(last.id), () => toast.success('Чек надіслано'))} />
        </div>
      )}
    </>
  )
}

/** the invoice and the waybill: no file is kept, a sheet is made again from the number and the date (Doc-Order) */
export function BankDocs({ number }: { number: string }) {
  const rows = useOrderDocs(number).data ?? []
  const send = useSendDoc(number)
  if (!rows.length) return null
  return (
    <>
      <SecHead icon={<Folder />}>Документи</SecHead>
      {rows.map((d) => (
        <div key={d.kind} className="flex items-start gap-2 border-b py-1 last:border-b-0">
          <FileText className="mt-0.5 size-4 flex-none text-muted-foreground" />
          <div className="min-w-0 flex-1 text-[13px]">
            <div className="num">
              {FORM_LABEL[d.kind]} № {d.number}
              {d.date && ` від ${formatDate(d.date)}`}
            </div>
            <div className="num text-xs text-muted-foreground">{d.sent ? `Надіслано у Вчасно ${formatDateTime(d.sent.at)}` : d.made ? `Надруковано ${formatDateTime(d.made.at)}` : d.date ? 'Ще не надруковано' : 'Дата — коли замовлення буде готове'}</div>
            {d.changed && (
              <div role="status" className="flex items-center gap-1 text-xs text-warning">
                <TriangleAlert className="size-3" />
                Замовлення змінено після цього
              </div>
            )}
          </div>
          <div className="flex flex-none gap-1">
            <Act icon={Printer} label={`Друкувати: ${FORM_LABEL[d.kind]}`} onClick={() => openPrint({ type: 'orders', form: d.kind, refs: [number] })} />
            {d.edo && d.date && <Act icon={Send} label={`${d.sent ? 'Надіслати ще раз' : 'Надіслати'} у Вчасно: ${FORM_LABEL[d.kind]}`} disabled={send.isPending} onClick={() => void attempt('Не надіслано у Вчасно')(send.mutateAsync(d.kind), () => toast.success('Надіслано у Вчасно.ЕДО'))} />}
          </div>
        </div>
      ))}
    </>
  )
}

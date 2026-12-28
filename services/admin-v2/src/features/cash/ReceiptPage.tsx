import { ArrowLeft, CircleAlert, FileText, Printer, ReceiptText, RefreshCw, RotateCcw, Send, Settings, TriangleAlert, Undo2, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useRole } from '@/features/auth/authStore'
import { KeyValue } from '@/features/merged/parts'
import { useMoneyWrites, useOrderMoney, useReceipt } from '@/features/money/api'
import { byText, KIND_LABEL, WAY_LABEL, signed } from '@/features/money/model'
import { attempt, receiptDone } from '@/features/money/form'
import { Card, ReceiptBadge, Requisites } from '@/features/money/parts'
import { printReceipt } from '@/features/money/print'
import { ReceiptDialog } from '@/features/money/ReceiptDialog'
import { ReturnDialog } from '@/features/money/ReturnDialog'
import type { ReceiptView } from '@/features/money/types'
import { formatDateTime, formatInt, formatMoney } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'

/** receipt (/cash/:id, Cash-Receipt, Cash-Receipt-Error) */
export function ReceiptPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const q = useReceipt(id)
  const r = q.data
  usePageTitle(r ? (r.number ? `${KIND_LABEL[r.kind]} ФН ${r.number}` : `${KIND_LABEL[r.kind]} ${r.orderNumber ?? ''}`) : null)
  if (q.isError)
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Чек не знайдено">
          <Button variant="outline" onClick={() => navigate('/cash/receipts')}>
            <ArrowLeft />
            До каси
          </Button>
        </StateBlock>
      </section>
    )
  if (!r) return <Skeleton className="flex-1 rounded-lg" />
  return <Document r={r} />
}

function Document({ r }: { r: ReceiptView }) {
  const navigate = useNavigate()
  const isAdmin = useRole() === 'admin'
  const writes = useMoneyWrites()
  const money = useOrderMoney(r.orderNumber ?? '', r.state === 'error' && r.kind === 'sale').data
  const [dialog, setDialog] = useState<'return' | 'outside' | null>(null)
  const [busy, setBusy] = useState(false)
  const failed = r.state === 'error'
  const act = async <T,>(title: string, p: Promise<T>, done: (x: T) => void) => {
    setBusy(true)
    await attempt(title)(p, done)
    setBusy(false)
  }
  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-2">
        {failed ? (
          <>
            <Button disabled={busy} aria-busy={busy || undefined} onClick={() => void act('Чек не фіскалізовано', writes.retry(r.id), (x) => receiptDone(x))}>
              <RefreshCw />
              Повторити
            </Button>
            {r.kind === 'sale' && (
              <Button variant="outline" disabled={!money} onClick={() => setDialog('outside')}>
                <ReceiptText />
                Внести фіскалізований чек
              </Button>
            )}
            {isAdmin && (
              <Button variant="outline" onClick={() => navigate('/system/settings/payments')}>
                <Settings />
                Відкрити налаштування
              </Button>
            )}
          </>
        ) : (
          <>
            {r.orderId && (
              <Button disabled={busy} onClick={() => void act('Чек не надіслано', writes.sendReceipt(r.id), () => toast.success('Чек надіслано'))}>
                <Send />
                Надіслати
              </Button>
            )}
            {r.kind === 'sale' && (
              <Button variant="outline" disabled={r.returnable <= 0} title={r.returnable <= 0 ? 'Чек повернено повністю' : undefined} onClick={() => setDialog('return')}>
                <Undo2 />
                Чек повернення
              </Button>
            )}
          </>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Друкувати" title="Друкувати" disabled={failed} onClick={() => printReceipt(r.id)}>
            <Printer />
          </Button>
          {r.orderNumber && (
            <Button variant="ghost" size="icon" aria-label="Хронологія замовлення" title="Хронологія замовлення" onClick={() => navigate(`/orders/${r.orderNumber}/history`)}>
              <RotateCcw />
            </Button>
          )}
        </div>
      </div>
      {failed && (
        <div role="alert" className="flex flex-none items-center gap-2.5 rounded-lg border border-destructive/40 bg-destructive-soft px-4 py-2.5 text-[13px] text-destructive">
          <TriangleAlert className="size-4 flex-none" />
          <span>
            <b className="font-semibold">Чек не фіскалізовано.</b> {r.error?.text}
            {r.error?.code ? `. Код ${r.error.code}` : ''}
          </span>
        </div>
      )}
      <Requisites
        label="Реквізити чека"
        items={[
          { label: 'Компанія', value: r.companyName, flex: 1.4 },
          ...(r.orderNumber
            ? [
                { label: 'Замовлення', value: <Link className="mono text-foreground no-underline hover:text-primary hover:underline" to={`/orders/${r.orderNumber}`}>{r.orderNumber}</Link> },
                { label: 'Клієнт', value: r.client, flex: 1.4 },
              ]
            : []),
          { label: 'Спосіб оплати', value: r.kind === 'cashIn' || r.kind === 'cashOut' ? KIND_LABEL[r.kind] : WAY_LABEL[r.method] },
          { label: 'Стан', value: <ReceiptBadge r={r} /> },
        ]}
      />
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_344px] phone:grid-cols-1 phone:flex-none gap-4">
        <Card title={r.lines.length ? 'Товари' : 'Готівка'} className="flex min-h-0 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-auto">
            {r.lines.length ? <Lines r={r} /> : <p className="m-0 p-4 text-sm">{r.comment ?? KIND_LABEL[r.kind]}</p>}
          </div>
          <footer className="num flex h-12 flex-none items-center justify-between border-t px-4 text-sm">
            <span className="text-muted-foreground">Разом</span>
            <span className="text-base font-semibold">{formatMoney(signed(r))}</span>
          </footer>
        </Card>
        <div className="flex min-h-0 flex-col gap-4 overflow-auto">
          {!failed && (
            <Card title="Чек">
              <div className="flex flex-col gap-2.5 p-4 text-sm">
                <KeyValue label="Фіскалізовано">{formatDateTime(r.at)}</KeyValue>
                <KeyValue label="Каса">{r.register}</KeyValue>
                {r.shiftNumber && <KeyValue label="Зміна">№{r.shiftNumber}</KeyValue>}
                <KeyValue label="Провів">{byText(r.posting)}</KeyValue>
                {r.posting.reason && <KeyValue label="Причина">{r.posting.reason}</KeyValue>}
                {r.outside && <KeyValue label="Внесено">{formatDateTime(r.posting.at)}</KeyValue>}
                {r.baf && <KeyValue label="Підстава">Замовлення BAF {r.baf}</KeyValue>}
                {r.source && (
                  <KeyValue label="До чека">
                    <Link className="mono" to={`/cash/${r.source.id}`}>
                      ФН {r.source.number}
                    </Link>
                  </KeyValue>
                )}
                {r.vat !== null && <KeyValue label="У тому числі ПДВ">{formatMoney(r.vat)}</KeyValue>}
                {r.sentAt && <KeyValue label="Надіслано">{formatDateTime(r.sentAt)}</KeyValue>}
              </div>
            </Card>
          )}
          {r.payment && (
            <Card title="Оплата">
              <div className="flex flex-col gap-2.5 p-4 text-sm">
                <KeyValue label="Документ">
                  <span className="mono text-[13px]">{r.payment.number}</span>
                </KeyValue>
                <KeyValue label="Оплачено">{formatDateTime(r.payment.at)}</KeyValue>
                {r.payment.externalId && <KeyValue label="Транзакція">{r.payment.externalId}</KeyValue>}
                <KeyValue label="Провів">{byText(r.payment.posting)}</KeyValue>
                <KeyValue label="Сума" strong>
                  {formatMoney(r.payment.amount)}
                </KeyValue>
                {r.payout && <KeyValue label="Комісія">{formatMoney(r.payout.fee)}</KeyValue>}
                {r.payout && (
                  <KeyValue label="Виплачено на рахунок">
                    <Link to={`/bank/${r.payout.operationId}`}>{formatDateTime(r.payout.at)}</Link>
                  </KeyValue>
                )}
              </div>
            </Card>
          )}
          {r.returns.length > 0 && (
            <Card title="Повернення" count={r.returns.length}>
              {r.returns.map((x) => (
                <Link key={x.id} to={`/cash/${x.id}`} className="num flex items-center gap-2.5 border-b px-4 py-2.5 text-[13px] text-foreground no-underline last:border-b-0 hover:bg-accent">
                  <FileText className="size-4 text-muted-foreground" />
                  <span className="mono flex-1">{x.number ? `ФН ${x.number}` : 'Не фіскалізовано'}</span>
                  {formatMoney(-x.amount)}
                </Link>
              ))}
            </Card>
          )}
          {failed && (
            <Card title="Спроби" count={r.attempts.length}>
              {r.attempts.map((a) => (
                <div key={a.at + a.author} className="num flex items-center gap-2.5 border-b px-4 py-2.5 text-[13px] last:border-b-0">
                  <span className="grid size-6 flex-none place-items-center rounded-md bg-destructive-soft text-destructive">
                    <X className="size-3.5" />
                  </span>
                  <span className="flex-1">{formatDateTime(a.at)}</span>
                  <span className="truncate text-muted-foreground">{a.author}</span>
                </div>
              ))}
            </Card>
          )}
        </div>
      </div>
      {dialog === 'return' && r.orderNumber && <ReturnDialog orderRef={r.orderNumber} onClose={() => setDialog(null)} />}
      {dialog === 'outside' && money && <ReceiptDialog order={money} mode="outside" onClose={() => setDialog(null)} />}
    </>
  )
}

function Lines({ r }: { r: ReceiptView }) {
  const th = 'sticky top-0 z-[1] h-9 border-b bg-card px-3 text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-4 last:pr-4'
  return (
    <table className="tbl num w-full table-fixed border-collapse text-sm">
      <thead>
        <tr>
          <th className={`${th} text-left`}>Назва</th>
          <th className={`${th} w-24 text-right`}>Кількість</th>
          <th className={`${th} w-28 text-right`}>Ціна</th>
          <th className={`${th} w-28 text-left`}>Податок</th>
          <th className={`${th} w-32 text-right`}>Сума</th>
        </tr>
      </thead>
      <tbody>
        {r.lines.map((l, i) => (
          <tr key={i} className="h-11 [&>td]:border-b [&>td]:px-3 [&>td:first-child]:pl-4 [&>td:last-child]:pr-4">
            <td className="truncate" title={l.name}>{l.name}</td>
            <td className="text-right">{formatInt(l.quantity)}</td>
            <td className="text-right">{formatMoney(l.price)}</td>
            <td>{r.vat === null ? 'Без ПДВ' : 'ПДВ 20 %'}</td>
            <td className="text-right">{formatMoney(l.sum)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

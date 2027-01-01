import { ArrowLeft, CircleAlert, Split, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { StateBlock } from '@/components/shared/StateBlock'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { KeyValue } from '@/features/merged/parts'
import { useOperation } from '@/features/money/api'
import { formatCurrency } from '@/features/companies/model'
import { BANK_LABEL, byText, WAY_LABEL } from '@/features/money/model'
import { Card, OperationBadge, Requisites } from '@/features/money/parts'
import type { OperationView, Payout } from '@/features/money/types'
import { formatDateTime, formatMoney } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import type { OrderStatus } from '@/types'

import { type BankAction, BankDialog } from './dialogs'

/** bank operation (/bank/:id, Bank-Op) */
export function OperationPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const q = useOperation(id)
  usePageTitle(q.data ? `${q.data.amount < 0 ? 'Списання' : 'Надходження'} № ${q.data.documentNo}` : null)
  if (q.isError)
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Операцію не знайдено">
          <Button variant="outline" onClick={() => navigate('/bank')}>
            <ArrowLeft />
            До банку
          </Button>
        </StateBlock>
      </section>
    )
  if (!q.data) return <Skeleton className="flex-1 rounded-lg" />
  return <Document o={q.data} />
}

const HEAD = '[&>th]:sticky [&>th]:top-0 [&>th]:h-9 [&>th]:border-b [&>th]:bg-card [&>th]:px-3 [&>th]:text-xs [&>th]:font-medium [&>th]:whitespace-nowrap [&>th]:text-muted-foreground [&>th:first-child]:pl-4 [&>th:last-child]:pr-4'
const ROW = 'h-11 [&>td]:border-b [&>td]:px-3 [&>td:first-child]:pl-4 [&>td:last-child]:pr-4'

function Document({ o }: { o: OperationView }) {
  const [action, setAction] = useState<BankAction | null>(null)
  const open = o.kind === 'income' && o.left > 0
  const posted = o.allocations[0]?.posting
  return (
    <>
      {o.kind === 'income' && (
        <div className="flex min-h-9 flex-none items-center gap-2">
          <Button disabled={!open} onClick={() => setAction(o.state === 'over' ? 'over' : 'allocate')}>
            <Split />
            Рознести
          </Button>
          <Button variant="outline" disabled={!o.allocations.length} onClick={() => setAction('unallocate')}>
            <Undo2 />
            Скасувати рознесення
          </Button>
          <Button variant="outline" disabled={!open} onClick={() => setAction('refund')}>
            <Undo2 />
            Повернення платежу
          </Button>
        </div>
      )}
      <Requisites
        label="Реквізити операції"
        items={[
          { label: o.amount < 0 ? 'Отримувач' : 'Платник', value: o.party, flex: 1.4 },
          { label: 'Компанія', value: o.companyName, flex: 1.4 },
          { label: 'Рахунок', value: `${BANK_LABEL[o.bank]} ${o.account}` },
          { label: 'Стан', value: <OperationBadge state={o.state} /> },
        ]}
      />
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_344px] phone:grid-cols-1 phone:flex-none gap-4">
        {o.payout ? <PayoutPayments p={o.payout} /> : <Targets o={o} />}
        <div className="flex min-h-0 flex-col gap-4 overflow-auto">
          <Card title="Платіж">
            <div className="flex flex-col gap-2.5 p-4 text-sm">
              <KeyValue label={o.amount < 0 ? 'Списано' : 'Зараховано'}>{formatDateTime(o.at)}</KeyValue>
              <KeyValue label="№ документа">{o.documentNo}</KeyValue>
              {o.partyCode && <KeyValue label="Код платника">{o.partyCode}</KeyValue>}
              {o.manual && <KeyValue label="Внесено">{byText(o.manual)}</KeyValue>}
              {o.payout && (
                <>
                  <KeyValue label="Оплати клієнтів">{formatMoney(o.payout.gross)}</KeyValue>
                  <KeyValue label="Комісія з виписки">{formatMoney(-o.payout.fee)}</KeyValue>
                  {o.payout.gap !== 0 && <KeyValue label="Розбіжність">{formatMoney(o.payout.gap)}</KeyValue>}
                </>
              )}
              {o.currency && o.currency !== 'UAH' && o.foreignAmount != null && <KeyValue label="У валюті">{formatCurrency(o.foreignAmount, o.currency)}</KeyValue>}
              <KeyValue label="Сума" strong>
                {formatMoney(o.amount)}
              </KeyValue>
            </div>
          </Card>
          <Card title="Призначення">
            <p className="m-0 p-4 text-sm break-words">{o.purpose}</p>
          </Card>
          {posted && (
            <Card title="Рознесення">
              <div className="flex flex-col gap-2.5 p-4 text-sm">
                <KeyValue label="Провів">{byText(posted)}</KeyValue>
                <KeyValue label="Коли">{formatDateTime(posted.at)}</KeyValue>
              </div>
            </Card>
          )}
          {o.refunds.length > 0 && (
            <Card title="Повернення" count={o.refunds.length}>
              {o.refunds.map((r) => (
                <div key={r.posting.at} className="flex flex-col gap-1.5 border-b p-4 text-[13px] last:border-b-0">
                  <KeyValue label={r.reason} strong>
                    {formatMoney(-r.amount)}
                  </KeyValue>
                  <KeyValue label={byText(r.posting)}>{formatDateTime(r.posting.at)}</KeyValue>
                </div>
              ))}
            </Card>
          )}
        </div>
      </div>
      <BankDialog action={action} op={o} onChange={setAction} />
    </>
  )
}

/** what the payout is for: the payments of the day with the fee of each (Bank-Payout) */
function PayoutPayments({ p }: { p: Payout }) {
  return (
    <Card title="Оплати" count={p.count} className="flex min-h-0 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="tbl num w-full table-fixed border-collapse text-sm">
          <thead>
            <tr className={HEAD}>
              <th className="w-28 text-left">Оплата</th>
              <th className="w-28 text-left">Замовлення</th>
              <th className="text-left">Клієнт</th>
              <th className="w-28 text-left">Спосіб</th>
              <th className="w-32 text-right">Сума</th>
              <th className="w-28 text-right">Комісія</th>
            </tr>
          </thead>
          <tbody>
            {p.payments.map((x) => (
              <tr key={x.id} className={ROW}>
                <td className="mono">{x.number}</td>
                <td>
                  <Link className="mono text-foreground no-underline hover:text-primary hover:underline" to={`/orders/${x.orderNumber}`}>
                    {x.orderNumber}
                  </Link>
                </td>
                <td className="truncate">{x.client}</td>
                <td>{WAY_LABEL[x.method]}</td>
                <td className="text-right">{formatMoney(x.amount)}</td>
                <td className="text-right">{formatMoney(x.fee)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className="num flex h-12 flex-none items-center justify-between border-t px-4 text-sm">
        <span className="text-muted-foreground">Разом</span>
        <span className="text-base font-semibold">{formatMoney(p.gross)}</span>
      </footer>
    </Card>
  )
}

function Targets({ o }: { o: OperationView }) {
  return (
    <Card title="Рознесено" count={o.targets.length} className="flex min-h-0 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="tbl num w-full table-fixed border-collapse text-sm">
          <thead>
            <tr className={HEAD}>
              <th className="w-36 text-left">Документ</th>
              <th className="text-left">Контакт</th>
              <th className="w-36 text-left">Стан</th>
              <th className="w-32 text-right">Сума</th>
              <th className="w-32 text-right">З цієї оплати</th>
            </tr>
          </thead>
          <tbody>
            {o.targets.map((t) => (
              <tr key={t.allocation.id} className={ROW}>
                <td>
                  <Link className="mono text-foreground no-underline hover:text-primary hover:underline" to={`${t.allocation.target === 'merged' ? '/super-orders' : '/orders'}/${t.allocation.number}`}>
                    {t.allocation.number}
                  </Link>
                </td>
                <td className="truncate">{t.contact}</td>
                <td>{t.status ? <StatusBadge status={t.status as OrderStatus} /> : '—'}</td>
                <td className="text-right">{formatMoney(t.total)}</td>
                <td className="text-right">{formatMoney(t.allocation.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {o.kind === 'income' && (
        <footer className="num flex h-12 flex-none items-center justify-between border-t px-4 text-sm">
          <span className="text-muted-foreground">Нерознесено</span>
          <span className="text-base font-semibold">{formatMoney(o.left)}</span>
        </footer>
      )}
    </Card>
  )
}

import { ArrowRight } from 'lucide-react'
import { useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { formatDate, formatInt, formatMoney } from '@/lib/format'

import { Two } from './CheckCard'
import type { BafOrderView } from './types'

export const clientOf = (o: Pick<BafOrderView, 'contactName' | 'companyName'>) => [o.contactName, o.companyName].filter(Boolean).join(' · ') || '—'

/** «Незавершені замовлення»: each is turned into ours by a person */
export function OpenOrders({ orders }: { orders: BafOrderView[] }) {
  const navigate = useNavigate()
  return (
    <section aria-label="Незавершені замовлення" className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card">
      <div className="card-head">
        <h2 className="m-0 text-sm font-semibold">
          Незавершені замовлення <span className="num font-medium text-muted-foreground">{formatInt(orders.length)}</span>
        </h2>
      </div>
      <div className="min-h-0 overflow-auto">
        <table className="tbl num w-full table-fixed border-collapse text-sm">
          <colgroup>
            <col style={{ width: 170 }} />
            <col />
            <col style={{ width: 140 }} />
            <col style={{ width: 140 }} />
            <col style={{ width: 170 }} />
          </colgroup>
          <thead>
            <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-[1] [&>th]:h-10 [&>th]:border-b [&>th]:bg-card [&>th]:px-3 [&>th]:text-left [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground">
              <th>У BAF</th>
              <th>Клієнт</th>
              <th className="!text-right">Сума</th>
              <th className="!text-right">Оплачено</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} onDoubleClick={() => navigate(`/orders/baf/${o.id}`)} className="h-[52px] hover:[&>td]:bg-accent/60 [&>td]:border-b [&>td]:px-3">
                <td>
                  <Two title={o.number} sub={formatDate(o.date)} />
                </td>
                <td className="truncate">{clientOf(o)}</td>
                <td className="text-right">{formatMoney(o.total)}</td>
                <td className="text-right">{formatMoney(o.paid)}</td>
                <td className="text-right">
                  <Button variant="outline" size="sm" onClick={() => navigate(`/orders/new?baf=${o.id}`)}>
                    <ArrowRight />
                    Перетворити
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

import { Building2, ChevronRight, Copy, CreditCard, FileText, Folder, Hash, Landmark, Link2, Mail, MessageSquare, Printer, ReceiptText, Send, UserRound, Wallet } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { formatDateTime, formatMoney } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import type { Order } from '@/types'

import { useOrganizations } from './api'
import { MegaTop } from './MegaMenu'
import { IcoTile, Line, SecHead, Stages } from './parts'

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7) >>> 0
const at = (o: Order, min: number) => formatDateTime(new Date(new Date(o.created_at).getTime() + min * 60_000).toISOString())

function Act({ icon: Icon, label }: { icon: typeof Printer; label: string }) {
  return (
    <Button variant="outline" size="icon-sm" aria-label={label} title={label} onClick={() => notImplemented(label)}>
      <Icon />
    </Button>
  )
}

/**
 * «Оплата» of a paid order (Order-Detail-Paid — card / gateway, Order-Detail-Paid-Bank — bank transfer):
 * paid amount with stages, payment details, the fiscal check or the documents with actions.
 */
export function PaymentPaid({ order }: { order: Order }) {
  const orgs = useOrganizations()
  const org = orgs.data?.find((x) => x.id === order.company_id) ?? orgs.data?.[0]
  const bank = order.payment_method === 'bank'
  const h = hash(order.number)
  const total = Number(order.total_price)
  return (
    <>
      <MegaTop
        left={
          <>
            <IcoTile tone="primary">
              <Wallet />
            </IcoTile>
            <span className="text-base leading-6 font-semibold">Оплата</span>
            <span className="inline-flex h-6 items-center gap-1 rounded-sm bg-success-soft px-2 text-xs font-medium text-success">✓ Оплачено · {bank ? 'Проведено' : 'фіскалізовано'}</span>
          </>
        }
      />
      <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-0 [&>*]:min-w-0 [&>*]:border-l [&>*]:px-5 [&>*:first-child]:border-l-0 [&>*:first-child]:pl-0">
        <div className="flex flex-col gap-1">
          <span className="text-xs leading-4 text-muted-foreground">Оплачено</span>
          <span className="flex items-baseline gap-2">
            <span className="num text-[26px] leading-8 font-semibold">{formatMoney(total)}</span>
            <span className="num text-xs text-muted-foreground">{bank ? `зараховано ${at(order, 1440).slice(0, 10)}` : at(order, 95)}</span>
          </span>
          <Stages
            done={3}
            steps={
              bank
                ? [
                    { label: 'Рахунок', time: at(order, 30) },
                    { label: 'Оплачено', time: at(order, 1440) },
                    { label: 'Документи', time: at(order, 1500) },
                  ]
                : [
                    { label: 'Оплачено', time: at(order, 95) },
                    { label: 'Фіскалізовано', time: at(order, 96) },
                    { label: 'Чек надіслано' },
                  ]
            }
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <SecHead icon={<Landmark />}>Оплата</SecHead>
          {bank ? (
            <>
              <span className="text-[13px] font-medium">Безготівка · платіжне доручення</span>
              <Line icon={<Hash />}>
                <span className="num">П/д № {1100 + (h % 900)} від {at(order, 1440).slice(0, 10)}</span>
              </Line>
              <Line icon={<Landmark />} copy={`UA21305299000002600${h % 10000000}`}>
                <span className="num">ПриватБанк · UA21 3052 9900 …{String(h % 10000).padStart(4, '0')}</span>
              </Line>
              <Line icon={<Building2 />}>на {org?.name ?? 'ТОВ «Принт Студія»'}</Line>
              <Line icon={<UserRound />}>платник {order.customer_name}</Line>
            </>
          ) : (
            <>
              <Line icon={<CreditCard />}>
                <span className="num">LiqPay · картка •• {String(1000 + (h % 9000))}</span>
              </Line>
              <Line icon={<Link2 />}>оплата за посиланням</Line>
              <Line icon={<Hash />} copy={String(2810000000 + (h % 9999999))}>
                <span className="num">ID транзакції {2810000000 + (h % 9999999)}</span>
              </Line>
              <Line icon={<Building2 />}>на {org?.name ?? 'ТОВ «Принт Студія»'}</Line>
            </>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          {bank ? (
            <>
              <SecHead icon={<Folder />}>Документи</SecHead>
              {[
                ['Рахунок-фактура', `СФ-${order.order_number_id}`, at(order, 30)],
                ['Видаткова накладна', `РН-${order.order_number_id}`, `${at(order, 1500)} · Вчасно: підписано сторонами`],
              ].map(([t, n, sub]) => (
                <button key={n} type="button" onClick={() => notImplemented(`${t} № ${n}`)} className="flex cursor-pointer items-center gap-2 rounded-md border-none bg-transparent p-1 text-left hover:bg-accent">
                  <FileText className="size-4 flex-none text-muted-foreground" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[13px]">
                      {t} № {n}
                    </span>
                    <span className="num truncate text-xs text-muted-foreground">{sub}</span>
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </button>
              ))}
              <div className="mt-1 flex gap-1.5">
                <Act icon={Printer} label="Друк рахунку" />
                <Act icon={ReceiptText} label="Друк накладної" />
                <Act icon={Mail} label="Надіслати e-mail" />
                <Act icon={Send} label="Надіслати у Вчасно.ЕДО" />
              </div>
            </>
          ) : (
            <>
              <SecHead icon={<ReceiptText />}>Чек</SecHead>
              <span className="num text-[13px] font-medium">Фіскальний чек № {3000000000 + (h % 999999)}</span>
              <Line icon={<ReceiptText />}>ПРРО «Вчасно.Каса» · {at(order, 96)}</Line>
              <div className="mt-1 flex gap-1.5">
                <Act icon={Printer} label="Друк чека" />
                <Act icon={Copy} label="Копіювати посилання на чек" />
                <Act icon={Mail} label="Надіслати e-mail" />
                <Act icon={MessageSquare} label="Надіслати SMS" />
                <Act icon={Send} label="Надіслати в месенджер" />
              </div>
            </>
          )}
        </div>
      </div>
    </>
  )
}

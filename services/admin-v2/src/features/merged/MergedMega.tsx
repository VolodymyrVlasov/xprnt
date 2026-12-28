import { ArrowRight, Layers, X } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { MegaTop } from '@/components/order/requisites/MegaMenu'
import { IcoTile } from '@/components/order/requisites/parts'
import { Button } from '@/components/ui/button'
import { formatDate, formatInt, formatMoney } from '@/lib/format'

import { useMergedWrites } from './api'
import { periodText, ruleText } from './model'
import { Collected, KeyValue, MergedBadge } from './parts'
import { showError } from './showError'
import type { OrderMergedInfo } from './types'

/** «Оплата» of an order in a super-order (Order-Detail-Merged): one invoice there, no method to pick here */
export function MergedMega({ info, order, editable }: { info: OrderMergedInfo; order: { id: string; number: string; sum: number }; editable: boolean }) {
  const navigate = useNavigate()
  const writes = useMergedWrites()
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    setBusy(true)
    await writes.removeOrder(info.number, order.id).then(() => toast.success(`${order.number} прибрано з ${info.number}`), showError('Замовлення не прибрано'))
    setBusy(false)
  }
  return (
    <>
      <MegaTop
        left={
          <>
            <IcoTile tone="primary">
              <Layers />
            </IcoTile>
            <span className="text-base leading-6 font-semibold">Оплата через зведене</span>
            <MergedBadge state={info.state} />
          </>
        }
        right={
          <>
            <Button variant="outline" size="sm" onClick={() => navigate(`/super-orders/${encodeURIComponent(info.number)}`)}>
              <ArrowRight />
              Відкрити {info.number}
            </Button>
            {editable && info.state === 'open' && (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void remove()}>
                <X />
                Прибрати зі зведеного
              </Button>
            )}
          </>
        }
      />
      <div className="grid grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] phone:grid-cols-1 gap-6 text-sm">
        <div className="flex flex-col gap-2.5">
          <span className="anno">Зведене {info.number}</span>
          <KeyValue label="Платник">{info.payerName}</KeyValue>
          <KeyValue label="Період">{periodText(info.from, info.to)}</KeyValue>
          <KeyValue label="Замовлень">{formatInt(info.ordersCount)}</KeyValue>
          <KeyValue label="Умова рахунку">{ruleText(info.rule)}</KeyValue>
        </div>
        <div className="flex flex-col gap-2.5">
          <span className="anno">{info.invoice ? 'Рахунок' : 'До рахунку'}</span>
          {info.invoice ? (
            <>
              <KeyValue label="Номер">
                <span className="mono text-[13px]">{info.invoice.number}</span>
              </KeyValue>
              <KeyValue label="Сплатити до">{formatDate(info.invoice.dueDate)}</KeyValue>
            </>
          ) : (
            <Collected total={info.total} rule={info.rule} ruleEndsAt={info.ruleEndsAt} ready={info.rule.kind === 'sum' && info.total >= info.rule.amount} />
          )}
          <div className="mt-1 grid grid-cols-2 gap-2 rounded-md bg-muted px-3 py-2.5">
            <Stat label="Це замовлення" value={order.sum} />
            <Stat label="Сплачено" value={info.paidAmount} />
          </div>
        </div>
      </div>
    </>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col">
      <span className="text-xs leading-4 text-muted-foreground">{label}</span>
      <span className="num text-[17px] font-semibold">{formatMoney(value)}</span>
    </div>
  )
}

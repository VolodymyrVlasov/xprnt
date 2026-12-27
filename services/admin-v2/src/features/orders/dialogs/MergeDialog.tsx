import { Merge, TriangleAlert } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { autoTitle, joinBlock } from '@/features/merged/model'
import { formatDate, formatMoney, plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Order } from '@/types'

/**
 * «Обʼєднати N замовлень у зведене» (Orders-Merge): one invoice for orders of a payer over a period; the
 * orders, their states and delivery stay as they are. Different clients → warning + chosen payer. Orders that
 * cannot join stay in the list with the reason.
 */
export function MergeDialog({
  orders,
  staff,
  me,
  onClose,
  onConfirm,
}: {
  orders: Order[]
  staff: string[]
  me: string
  onClose: () => void
  onConfirm: (b: { payerId: string; title: string | null; managerName: string; orderIds: string[] }) => void
}) {
  const able = orders.filter((o) => !joinBlock(o))
  const clients = [...new Map(able.map((o) => [o.customer_id, o.customer_name]))]
  const [payer, setPayer] = useState(clients[0]?.[0] ?? '')
  const [title, setTitle] = useState<string | null>(null)
  const [manager, setManager] = useState(me)
  const dates = able.map((o) => o.created_at).sort()
  const auto = autoTitle(clients.find(([id]) => id === payer)?.[1] ?? '', dates[0] ?? null, dates.at(-1) ?? null)
  // orders paid before joining are not billed again
  const toPay = able.filter((o) => o.payment_status !== 'paid').reduce((s, o) => s + Number(o.total_price), 0)
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>
            Обʼєднати {able.length} {plural(able.length, ['замовлення', 'замовлення', 'замовлень'])} у зведене
          </DialogTitle>
          <DialogDescription className="sr-only">Один рахунок на вибрані замовлення</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col">
          <div className="max-h-[260px] overflow-auto">
            {orders.map((o) => {
              const reason = joinBlock(o)
              return (
                <div key={o.id} className={cn('flex items-center justify-between gap-3 border-b py-2 text-[13px]', reason && 'text-muted-foreground')}>
                  <span className="min-w-0 truncate">
                    <span className="mono">{o.number}</span> · {o.customer_name} · <span className="num text-muted-foreground">{formatDate(o.created_at)}</span>
                  </span>
                  <span className="num flex-none">{reason ?? (o.payment_status === 'paid' ? `оплачено · ${formatMoney(o.total_price)}` : formatMoney(o.total_price))}</span>
                </div>
              )
            })}
          </div>
          <div className="flex items-center justify-between py-2 text-[13px] font-semibold">
            <span>Разом до оплати</span>
            <span className="num">{formatMoney(toPay)}</span>
          </div>
        </div>
        {clients.length > 1 && (
          <div className="flex gap-2 rounded-md bg-warning-soft px-3 py-2.5 text-[13px] text-warning">
            <TriangleAlert className="mt-0.5 size-4 flex-none" />
            Замовлення мають різних клієнтів. Рахунок буде виставлено на одного — перевірте, кого вибрано.
          </div>
        )}
        <Field label="Клієнт — платник рахунку">
          <Select value={payer} onValueChange={setPayer}>
            <SelectTrigger className="w-full" aria-label="Клієнт — платник рахунку">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {clients.map(([id, name]) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Назва">
          <Input value={title ?? auto} onChange={(e) => setTitle(e.target.value)} aria-label="Назва зведеного" />
        </Field>
        <Field label="Відповідальний">
          <Select value={manager} onValueChange={setManager}>
            <SelectTrigger className="w-full" aria-label="Відповідальний">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[...new Set([me, ...staff])].map((x) => (
                <SelectItem key={x} value={x}>
                  {x}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Скасувати
          </Button>
          <Button disabled={able.length < 2 || !payer} onClick={() => onConfirm({ payerId: payer, title: title?.trim() && title.trim() !== auto ? title.trim() : null, managerName: manager, orderIds: able.map((o) => o.id) })}>
            <Merge />
            Обʼєднати
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

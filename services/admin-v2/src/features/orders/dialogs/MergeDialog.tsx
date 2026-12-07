import { format } from 'date-fns'
import { Merge, TriangleAlert } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatMoney, plural } from '@/lib/format'
import type { Order } from '@/types'

/**
 * «Обʼєднати N замовлень у зведене» (Orders-Merge): one invoice for orders of a client over a period;
 * the orders, their states and delivery stay as they are. Different clients → warning + chosen payer.
 */
export function MergeDialog({
  open,
  orders,
  staff,
  me,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  orders: Order[]
  staff: string[]
  me: string
  onOpenChange: (v: boolean) => void
  onConfirm: (b: { payer: string; name: string; responsible: string }) => void
}) {
  const clients = [...new Set(orders.map((o) => o.customer_name))]
  const [payer, setPayer] = useState(clients.at(-1) ?? '')
  const dates = orders.map((o) => new Date(o.created_at).getTime())
  const period = dates.length ? `${format(Math.min(...dates), 'dd')}–${format(Math.max(...dates), 'dd.MM.yyyy')}` : ''
  const [name, setName] = useState<string | null>(null)
  const [responsible, setResponsible] = useState(me)
  const total = orders.reduce((s, o) => s + Number(o.total_price), 0)
  const autoName = `${payer} · ${period}`
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>
            Обʼєднати {orders.length} {plural(orders.length, ['замовлення', 'замовлення', 'замовлень'])} у зведене
          </DialogTitle>
          <DialogDescription>Зведене замовлення збирає замовлення одного клієнта за період, щоб виставити один рахунок. Самі замовлення, їх стани й доставка залишаться як є.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col">
          {orders.map((o) => (
            <div key={o.id} className="flex items-center justify-between border-b py-2 text-[13px]">
              <span className="min-w-0 truncate">
                <span className="mono">{o.number}</span> · {o.customer_name} · <span className="num text-muted-foreground">{format(new Date(o.created_at), 'dd.MM.yyyy')}</span>
              </span>
              <span className="num">{formatMoney(Number(o.total_price))}</span>
            </div>
          ))}
          <div className="flex items-center justify-between py-2 text-[13px] font-semibold">
            <span>Разом до оплати</span>
            <span className="num">{formatMoney(total)}</span>
          </div>
        </div>
        {clients.length > 1 && (
          <div className="flex gap-2 rounded-md bg-warning-soft px-3 py-2.5 text-[13px] text-warning">
            <TriangleAlert className="mt-0.5 size-4 flex-none" />
            Замовлення мають різних клієнтів. Рахунок буде виставлено на одного — перевірте, кого вибрано.
          </div>
        )}
        <Field label="Клієнт — платник рахунку" hint="Виберіть одного з клієнтів цих замовлень">
          <Select value={payer} onValueChange={setPayer}>
            <SelectTrigger className="w-full" aria-label="Клієнт — платник рахунку">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {clients.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Назва" hint="Клієнт і період замовлень — формується автоматично, можна змінити">
          <Input value={name ?? autoName} onChange={(e) => setName(e.target.value)} aria-label="Назва зведеного" />
        </Field>
        <Field label="Відповідальний">
          <Select value={responsible} onValueChange={setResponsible}>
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
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Скасувати
          </Button>
          <Button disabled={!payer || !(name ?? autoName).trim()} onClick={() => onConfirm({ payer, name: (name ?? autoName).trim(), responsible })}>
            <Merge />
            Обʼєднати
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

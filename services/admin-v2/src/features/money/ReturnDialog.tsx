import { Undo2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { cents } from '@/features/merged/model'
import { KeyValue } from '@/features/merged/parts'
import { useReasons } from '@/features/settings/api'
import { formatInt, formatMoney } from '@/lib/format'

import { useMoneyWrites, useReturnable } from './api'
import { attempt, receiptDone, useFormKey } from './form'
import { needsReceipt, returnParts, returnSum, WAY_LABEL } from './model'
import { Note } from './parts'
import type { OrderReturn } from './types'

/** «Чек повернення» on the basis of an order (Cash-Return): chosen items or all of them, the money goes back the way it came */
export function ReturnDialog({ orderRef, onClose }: { orderRef: string; onClose: () => void }) {
  const writes = useMoneyWrites()
  const key = useFormKey()
  const q = useReturnable(orderRef)
  const r = q.data
  // the whole order until something is changed
  const [touched, setTouched] = useState<Record<string, number | null> | null>(null)
  const reasons = useReasons('refundReasons')
  const [own, setReason] = useState<string | null>(null)
  const reason = own ?? reasons[0] ?? ''
  const [comment, setComment] = useState('')
  const open = r?.lines.filter((l) => l.left > 0) ?? []
  const picked = touched ?? Object.fromEntries(open.map((l) => [l.id, l.left]))
  const wrong = open.some((l) => l.id in picked && !(picked[l.id]! > 0 && picked[l.id]! <= l.left))
  const items = open.flatMap((l) => (picked[l.id] ? [{ id: l.id, quantity: picked[l.id]! }] : []))
  const all = open.length > 0 && open.every((l) => l.id in picked)
  const amount = r && !wrong && items.length ? returnSum(r, Object.fromEntries(items.map((i) => [i.id, i.quantity]))) : 0

  const fiscal = !r || r.left <= 0 || returnParts(r, amount || r.left).some((s) => s.part > 0 && needsReceipt(s.method))
  const toggle = (id: string, on: boolean, left: number) => {
    const next = { ...picked }
    if (on) next[id] = left
    else delete next[id]
    setTouched(next)
  }
  return (
    <FormDialog
      title={`${fiscal ? 'Чек повернення' : 'Повернення'}${r ? ` · ${r.number}` : ''}`}
      width={640}
      onClose={onClose}
      action={{
        label: fiscal ? 'Повернути й фіскалізувати' : 'Повернути',
        icon: <Undo2 />,
        disabled: !amount || !reason,
        run: () =>
          attempt('Гроші не повернено')(writes.returnOrder(orderRef, { key, items, reason, comment }), (receipts) => {
            if (receipts.length) receipts.forEach((x) => receiptDone(x))
            else toast.success(`Повернено ${formatMoney(amount)}`)
            onClose()
          }),
      }}
    >
      {q.isError ? (
        <Note tone="bad">Замовлення не відкрито</Note>
      ) : !r ? (
        <Skeleton className="h-40" />
      ) : r.left <= 0 ? (
        <Note tone="warn">{r.lines.some((l) => l.value > 0) ? 'Чек уже повернено' : 'Чека продажу немає'}</Note>
      ) : (
        <>
          <div className="max-h-[42vh] overflow-auto rounded-md border">
            <table className="tbl num w-full table-fixed border-collapse text-sm">
              <thead>
                <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-[1] [&>th]:h-9 [&>th]:border-b [&>th]:bg-card [&>th]:px-3 [&>th]:text-xs [&>th]:font-medium [&>th]:whitespace-nowrap [&>th]:text-muted-foreground">
                  <th className="w-11">
                    <Checkbox aria-label="Усі вироби" className="block" checked={all ? true : items.length ? 'indeterminate' : false} onCheckedChange={() => setTouched(all ? {} : null)} />
                  </th>
                  <th className="pl-0! text-left">Усі вироби</th>
                  <th className="w-40 text-right">Кількість</th>
                  <th className="w-28 text-right">Сума</th>
                </tr>
              </thead>
              <tbody>
                {r.lines.map((l) => (
                  <Line key={l.id} l={l} picked={picked} onToggle={toggle} onCount={(n) => setTouched({ ...picked, [l.id]: n })} />
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Причина">
              <Select value={reason} onValueChange={setReason}>
                <SelectTrigger className="w-full" aria-label="Причина">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {reasons.map((x) => (
                    <SelectItem key={x} value={x}>
                      {x}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Коментар">
              <Input aria-label="Коментар" value={comment} onChange={(e) => setComment(e.target.value)} />
            </Field>
          </div>
          <Destinations r={r} amount={amount} />
        </>
      )}
    </FormDialog>
  )
}

function Line({ l, picked, onToggle, onCount }: { l: OrderReturn['lines'][number]; picked: Record<string, number | null>; onToggle: (id: string, on: boolean, left: number) => void; onCount: (n: number | null) => void }) {
  const on = l.id in picked
  const n = picked[l.id] ?? null
  const bad = on && !(n && n <= l.left)
  return (
    <tr className="h-12 [&>td]:border-b [&>td]:px-3 [&:last-child>td]:border-b-0">
      <td>
        <Checkbox aria-label={l.name} className="block" disabled={!l.left} checked={on} onCheckedChange={(v) => onToggle(l.id, v === true, l.left)} />
      </td>
      <td className="pl-0!">
        <span className="block truncate" title={l.name}>
          {l.name}
        </span>
        {l.left < l.quantity && <span className="block text-xs text-muted-foreground">Повернено {formatInt(l.quantity - l.left)}</span>}
      </td>
      <td className="text-right whitespace-nowrap">
        {on ? (
          <span className="inline-flex items-center gap-1.5">
            <Input className="num h-8 w-20 text-right" inputMode="numeric" aria-label={`Кількість: ${l.name}`} aria-invalid={bad || undefined} value={n ?? ''} onChange={(e) => onCount(Number(e.target.value.replace(/\D/g, '')) || null)} />
            <span className={bad ? 'text-destructive' : 'text-muted-foreground'}>з {formatInt(l.left)}</span>
          </span>
        ) : (
          <span className="text-muted-foreground">{formatInt(l.left)}</span>
        )}
      </td>
      <td className="text-right">{on && !bad ? formatMoney(cents((l.value * n!) / l.quantity)) : '—'}</td>
    </tr>
  )
}

/** where the money goes: an order under a contract may have been paid in two ways */
function Destinations({ r, amount }: { r: OrderReturn; amount: number }) {
  const parts = returnParts(r, amount).filter((s) => s.part > 0 || r.sources.length === 1)
  return (
    <div className="flex flex-col gap-2">
      {parts.map((s) => (
        <KeyValue key={s.id} label={`${s.method === 'cash' ? 'Готівкою з каси' : s.method === 'bank' ? 'На рахунок клієнта' : `На картку клієнта, ${WAY_LABEL[s.method]}`}${s.baf ? ' · оплачено в BAF' : ''}`} strong>
          {s.part ? formatMoney(s.part) : '—'}
        </KeyValue>
      ))}
    </div>
  )
}

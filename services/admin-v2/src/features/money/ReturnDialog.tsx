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
import { parseNum } from '@/features/nomenclature/format'
import { useReasons } from '@/features/settings/api'
import { formatInt, formatMoney } from '@/lib/format'

import { useMoneyWrites, useReturnable } from './api'
import { attempt, receiptDone, useFormKey } from './form'
import { materialsMax, needsReceipt, piecesSum, returnParts, returnSum, WAY_LABEL } from './model'
import { Note } from './parts'
import type { MadeState, OrderReturn } from './types'

/**
 * «Чек повернення» on the basis of an order (Cash-Return): chosen items or all of them, the money goes back the way it came.
 * Once the making has started the choice begins with what is not started yet; for a started item the materials not used on it
 * may be returned (decision of Володимир, 28.12.2026). What is made can still be chosen by hand: a defect is returned in full.
 */
export function ReturnDialog({ orderRef, onClose }: { orderRef: string; onClose: () => void }) {
  const writes = useMoneyWrites()
  const key = useFormKey()
  const q = useReturnable(orderRef)
  const r = q.data
  // everything that is not started yet until something is changed
  const [touched, setTouched] = useState<Record<string, number | null> | null>(null)
  const [stuff, setStuff] = useState<Record<string, string>>({})
  const reasons = useReasons('refundReasons')
  const [own, setReason] = useState<string | null>(null)
  const reason = own ?? reasons[0] ?? ''
  const [comment, setComment] = useState('')
  const open = r?.lines.filter((l) => l.left > 0) ?? []
  const picked = touched ?? Object.fromEntries(open.filter((l) => l.made === 'new').map((l) => [l.id, l.left]))
  const materials = Object.fromEntries(open.flatMap((l) => (stuff[l.id] && materialsMax(l, picked[l.id] ?? 0) > 0 ? [[l.id, parseNum(stuff[l.id])]] : [])))
  const wrong = open.some((l) => l.id in picked && !(picked[l.id]! > 0 && picked[l.id]! <= l.left)) || open.some((l) => l.id in materials && !(materials[l.id] > 0 && materials[l.id] <= materialsMax(l, picked[l.id] ?? 0)))
  const items = open.flatMap((l) => (picked[l.id] || l.id in materials ? [{ id: l.id, quantity: picked[l.id] ?? 0, ...(l.id in materials && { materials: materials[l.id] }) }] : []))
  const all = open.length > 0 && open.every((l) => l.id in picked)
  const amount = r && !wrong && items.length ? returnSum(r, Object.fromEntries(items.map((i) => [i.id, i.quantity])), materials) : 0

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
                    <Checkbox aria-label="Усі вироби" className="block" checked={all ? true : items.length ? 'indeterminate' : false} onCheckedChange={() => setTouched(all ? {} : Object.fromEntries(open.map((l) => [l.id, l.left])))} />
                  </th>
                  <th className="pl-0! text-left">Усі вироби</th>
                  <th className="w-40 text-right">Кількість</th>
                  <th className="w-28 text-right">Сума</th>
                </tr>
              </thead>
              <tbody>
                {r.lines.map((l) => (
                  <Line key={l.id} l={l} picked={picked} onToggle={toggle} onCount={(n) => setTouched({ ...picked, [l.id]: n })} materials={stuff[l.id] ?? ''} onMaterials={(v) => setStuff({ ...stuff, [l.id]: v })} />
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

const MADE: Record<MadeState, string | null> = { new: null, started: 'Виготовлення почато', made: 'Виготовлено' }

function Line({ l, picked, onToggle, onCount, materials, onMaterials }: { l: OrderReturn['lines'][number]; picked: Record<string, number | null>; onToggle: (id: string, on: boolean, left: number) => void; onCount: (n: number | null) => void; materials: string; onMaterials: (v: string) => void }) {
  const on = l.id in picked
  const n = picked[l.id] ?? null
  const bad = on && !(n && n <= l.left)
  const max = bad ? 0 : materialsMax(l, n ?? 0)
  const sum = parseNum(materials)
  const sub = [MADE[l.made], l.left < l.quantity && `Повернено ${formatInt(l.quantity - l.left)}`].filter(Boolean).join(' · ')
  return (
    <>
      <tr className="h-12 [&>td]:border-b [&>td]:px-3 [&:last-child>td]:border-b-0">
        <td>
          <Checkbox aria-label={l.name} className="block" disabled={!l.left} checked={on} onCheckedChange={(v) => onToggle(l.id, v === true, l.left)} />
        </td>
        <td className="pl-0!">
          <span className="block truncate" title={l.name}>
            {l.name}
          </span>
          {sub && <span className="block text-xs text-muted-foreground">{sub}</span>}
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
        <td className="text-right">{on && !bad ? formatMoney(cents(piecesSum(l, n!))) : '—'}</td>
      </tr>
      {max > 0 && (
        <tr className="h-12 [&>td]:border-b [&>td]:px-3">
          <td />
          <td colSpan={2} className="pl-0! text-muted-foreground">
            Невикористані матеріали, до {formatMoney(max)}
          </td>
          <td className="text-right">
            <Input className="num h-8 w-full text-right" inputMode="decimal" aria-label={`Невикористані матеріали: ${l.name}`} aria-invalid={(materials !== '' && !(sum > 0 && sum <= max)) || undefined} value={materials} onChange={(e) => onMaterials(e.target.value.replace(/[^\d.,]/g, ''))} />
          </td>
        </tr>
      )}
    </>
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

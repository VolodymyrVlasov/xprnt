import { LoaderCircle, Send } from 'lucide-react'
import { useState } from 'react'

import { FormDialog } from '@/components/shared/FormDialog'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { parseNum } from '@/features/nomenclature/format'
import { useOrderMaterials } from '@/features/stock/api'
import { qtyText, UNIT, validQty } from '@/features/stock/model'
import { useReasons } from '@/features/settings/api'
import { EVENTS, MESSAGE_CHANNEL } from '@/features/settings/model'
import type { MessageChannel, MessageEvent, OrderMessage } from '@/features/settings/types'
import { REAL_ORDERS } from '@/lib/env'
import { formatInt, formatMoney } from '@/lib/format'
import type { OrderStatus } from '@/types'
import type { DocItem, OrderDoc } from '@/types/orderDoc'

const textarea =
  'min-h-[88px] w-full resize-y rounded-md border border-input-soft bg-background px-3.5 py-2.5 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50'

/** «Повернути на «{стан}»» (Order-State-Back): reason + comment (≥ 5) + who to notify. */
export function StateBackDialog({
  target,
  people,
  onClose,
  onConfirm,
}: {
  target: OrderStatus | null
  people: Array<{ id: string; name: string; role: string }>
  onClose: () => void
  onConfirm: (b: { reason: string; comment: string; notify: string[] }) => Promise<unknown>
}) {
  const reasons = useReasons('backReasons')
  const [reason, setReason] = useState<string>('')
  const [comment, setComment] = useState('')
  const [notify, setNotify] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const picked = notify ?? people.map((p) => p.id)
  const ok = reason && comment.trim().length >= 5
  const reset = () => {
    setReason('')
    setComment('')
    setNotify(null)
  }
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(v) => {
        if (!v) {
          reset()
          onClose()
        }
      }}
    >
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            Повернути на {target && <StatusBadge status={target} />}
          </DialogTitle>
          <DialogDescription>Причина потрапить у коментарі замовлення й хронологію.</DialogDescription>
        </DialogHeader>
        <Field label="Причина">
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger className="w-full" aria-label="Причина">
              <SelectValue placeholder="Виберіть причину" />
            </SelectTrigger>
            <SelectContent>
              {reasons.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Коментар" error={comment.length > 0 && comment.trim().length < 5 ? 'Щонайменше 5 символів' : undefined}>
          <textarea className={textarea} value={comment} onChange={(e) => setComment(e.target.value)} aria-label="Коментар" />
        </Field>
        {people.length > 0 && (
          <Field label="Кого сповістити" plain>
            <div className="flex flex-col gap-1.5">
              {people.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-2 text-[13px]">
                  <Checkbox checked={picked.includes(p.id)} onCheckedChange={(v) => setNotify(v ? [...picked, p.id] : picked.filter((x) => x !== p.id))} />
                  {p.name}
                  <span className="text-xs text-muted-foreground">· {p.role}</span>
                </label>
              ))}
            </div>
          </Field>
        )}
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => {
              reset()
              onClose()
            }}
          >
            Скасувати
          </Button>
          <Button
            disabled={!ok || busy}
            aria-busy={busy || undefined}
            onClick={async () => {
              setBusy(true)
              try {
                await onConfirm({ reason, comment: comment.trim(), notify: picked })
                reset()
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy && <LoaderCircle className="animate-spin" />}
            Повернути
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** «Скасувати замовлення…» — reason required. */
export type WriteOff = Array<{ balanceId: string; qty: number }>
/** from «Друк» on it also asks how much of the material is gone (specs/44-stock.md) */
export function CancelDialog({ order, open, onClose, onConfirm }: { order: string; open: boolean; onClose: () => void; onConfirm: (b: { reason: string; comment: string; writeOff: WriteOff }) => Promise<unknown> }) {
  const materials = useOrderMaterials(order, open)
  const [taken, setTaken] = useState<Record<string, string>>({})
  const rows = (materials.data ?? []).map((m) => {
    const text = taken[m.balanceId] ?? qtyText(m.qty)
    const qty = parseNum(text)
    return { ...m, text, taken: qty, bad: !(qty >= 0 && qty <= m.qty && validQty(qty, m.unit)) }
  })
  const reasons = useReasons('cancelReasons')
  const [reason, setReason] = useState('')
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Скасувати замовлення?</DialogTitle>
          <DialogDescription>Скасоване замовлення не видаляється — лишається в журналі зі станом «Скасовано».</DialogDescription>
        </DialogHeader>
        <Field label="Причина">
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger className="w-full" aria-label="Причина скасування">
              <SelectValue placeholder="Виберіть причину" />
            </SelectTrigger>
            <SelectContent>
              {reasons.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Коментар">
          <textarea className={textarea} value={comment} onChange={(e) => setComment(e.target.value)} aria-label="Коментар" />
        </Field>
        {rows.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Списати зі складу</span>
            {rows.map((m) => (
              <div key={m.balanceId} className="flex items-center gap-3 text-sm">
                <span className="min-w-0 flex-1 truncate">{[m.name, m.size].filter(Boolean).join(' · ')}</span>
                <InputWithUnit wrapClassName="w-36 flex-none" unit={UNIT[m.unit]} aria-label={`Списати: ${m.name}`} aria-invalid={m.bad || undefined} value={m.text} onChange={(e) => setTaken({ ...taken, [m.balanceId]: e.target.value })} />
              </div>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Не скасовувати
          </Button>
          <Button
            variant="destructive"
            disabled={!reason || busy || (!REAL_ORDERS && !materials.data) || rows.some((m) => m.bad)}
            onClick={async () => {
              setBusy(true)
              try {
                await onConfirm({ reason, comment: comment.trim(), writeOff: rows.map((m) => ({ balanceId: m.balanceId, qty: m.taken })) })
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy && <LoaderCircle className="animate-spin" />}
            Скасувати замовлення
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** «Повідомити клієнта?» (Order-Ready-Notify): the text comes from «Налаштування» → «Повідомлення» and can be edited here */
export function NotifyDialog({ number, event, message, name, onClose, onSend }: { number: string; event: MessageEvent; message: OrderMessage; name: string; onClose: () => void; onSend: (channel: MessageChannel, text: string) => Promise<unknown> }) {
  const [channel, setChannel] = useState(message.channel)
  const [text, setText] = useState(message.text)
  const to = message.channels.find((c) => c.channel === channel)?.address
  // {ttn} without a ТТН and the like
  const gap = /\{[^{}]*\}/.exec(text)?.[0]
  return (
    <FormDialog title="Повідомити клієнта?" description={`Замовлення ${number}: ${EVENTS[event].label.toLowerCase()}`} width={500} onClose={onClose} action={{ label: 'Надіслати', icon: <Send />, disabled: !to || !text.trim() || Boolean(gap), run: () => onSend(channel!, text.trim()) }}>
      <div className="grid grid-cols-[150px_1fr] gap-3">
        <Field label="Канал">
          <Select value={channel ?? ''} onValueChange={(v) => setChannel(v as MessageChannel)}>
            <SelectTrigger className="w-full" aria-label="Канал">
              <SelectValue placeholder="Немає куди писати" />
            </SelectTrigger>
            <SelectContent>
              {message.channels.map((c) => (
                <SelectItem key={c.channel} value={c.channel}>
                  {MESSAGE_CHANNEL[c.channel]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Кому">
          <Input disabled className="num" aria-label="Кому" value={[name, to].filter(Boolean).join(' · ')} />
        </Field>
      </div>
      <Field label="Текст" error={gap && `Замініть ${gap}`}>
        <textarea className={`${textarea} min-h-[120px]`} value={text} onChange={(e) => setText(e.target.value)} aria-invalid={Boolean(gap) || undefined} aria-label="Текст повідомлення" />
      </Field>
    </FormDialog>
  )
}

/** «Передрук (брак)…» (Order-Reprint-Dialog): lines with qty, reason, responsible, comment. */
export function ReprintDialog({
  doc,
  open,
  staff,
  onClose,
  onCreate,
}: {
  doc: OrderDoc
  open: boolean
  staff: string[]
  onClose: () => void
  onCreate: (b: { items: Array<{ id: string; qty: number }>; reason: string; responsible: string; comment: string }) => Promise<unknown>
}) {
  const [lines, setLines] = useState<Record<string, number | null>>({})
  const reasons = useReasons('reprintReasons')
  const [reason, setReason] = useState('')
  const [responsible, setResponsible] = useState('')
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const picked = doc.items.filter((i) => lines[i.id])
  const qtyOk = picked.every((i) => (lines[i.id] ?? 0) > 0 && (lines[i.id] ?? 0) <= i.qty)
  const ok = picked.length > 0 && qtyOk && reason && responsible
  const toggle = (i: DocItem, on: boolean) => setLines((l) => ({ ...l, [i.id]: on ? i.qty : null }))
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>Передрук (брак) · {doc.number}</DialogTitle>
          <DialogDescription>Нове замовлення тієї ж серії: актуальні ціни й собівартість, до сплати 0 ₴, стан «Оплачено», ті самі макети.</DialogDescription>
        </DialogHeader>
        <Field label="Позиції для передруку" plain>
          <div className="flex flex-col divide-y rounded-md border">
            {doc.items.map((i) => (
              <div key={i.id} className="flex items-center gap-3 px-3 py-2">
                <Checkbox checked={Boolean(lines[i.id])} onCheckedChange={(v) => toggle(i, v === true)} aria-label={i.name} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13px] font-medium">{i.name}</span>
                  <span className="num text-xs text-muted-foreground">
                    тираж {formatInt(i.qty)} {i.unit} · {formatMoney(i.price)}
                  </span>
                </span>
                <InputWithUnit
                  unit={i.unit}
                  wrapClassName="w-[130px]"
                  inputMode="numeric"
                  disabled={!lines[i.id]}
                  value={lines[i.id] ?? ''}
                  aria-label={`Кількість: ${i.name}`}
                  aria-invalid={(lines[i.id] ?? 0) > i.qty || undefined}
                  onChange={(e) => setLines((l) => ({ ...l, [i.id]: Number(e.target.value.replace(/\D/g, '')) || 0 }))}
                />
              </div>
            ))}
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Причина">
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger className="w-full" aria-label="Причина браку">
                <SelectValue placeholder="Виберіть" />
              </SelectTrigger>
              <SelectContent>
                {reasons.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Відповідальний">
            <Select value={responsible} onValueChange={setResponsible}>
              <SelectTrigger className="w-full" aria-label="Відповідальний">
                <SelectValue placeholder="Виберіть" />
              </SelectTrigger>
              <SelectContent>
                {[...staff, 'Постачальник'].map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <Field label="Коментар">
          <textarea className={textarea} value={comment} onChange={(e) => setComment(e.target.value)} aria-label="Коментар" />
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Скасувати
          </Button>
          <Button
            disabled={!ok || busy}
            onClick={async () => {
              setBusy(true)
              try {
                await onCreate({ items: picked.map((i) => ({ id: i.id, qty: lines[i.id]! })), reason, responsible, comment: comment.trim() })
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy && <LoaderCircle className="animate-spin" />}
            Створити передрук
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}


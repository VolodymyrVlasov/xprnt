import { Banknote, Check, CreditCard, Landmark, Mail, MessageCircle, Phone, QrCode, Send, Smartphone, Store, TriangleAlert } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { CHANNEL_REQ_LABEL, PAYMENT_LABEL, type ReqChannel } from '@/components/order/requisites/types'
import { plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { PaymentMethod } from '@/types'

const CH: Array<[ReqChannel, typeof Mail]> = [
  ['viber', MessageCircle],
  ['telegram', Send],
  ['email', Mail],
  ['phone', Phone],
  ['office', Store],
]
const PM: Array<[PaymentMethod, typeof Mail]> = [
  ['cash', Banknote],
  ['card', Smartphone],
  ['liqpay', CreditCard],
  ['monopay', QrCode],
  ['bank', Landmark],
]

function SegFull<T extends string>({ label, options, value, onChange }: { label: string; options: Array<[T, typeof Mail, string]>; value: T | null; onChange: (v: T) => void }) {
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-2 text-[13px] font-medium">{label}</legend>
      <div role="radiogroup" aria-label={label} className="flex w-full gap-0.5 rounded-md bg-muted p-0.5">
        {options.map(([v, Icon, text]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            onClick={() => onChange(v)}
            className={cn(
              'inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-sm px-2 text-[13px] font-medium text-muted-foreground',
              value === v ? 'bg-background text-foreground shadow-xs' : 'hover:text-foreground',
            )}
          >
            <Icon className="size-4" />
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/**
 * Order-New-Missing: short-list requisites (Канал звернення, Оплата) chosen in segmented plates;
 * items without layouts block «Оформити» and offer «Зберегти як розрахунок».
 */
export function MissingDialog({
  open,
  onOpenChange,
  needChannel,
  needPayment,
  badItems,
  onConfirm,
  onSaveQuote,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  needChannel: boolean
  needPayment: boolean
  /** 1-based positions without a layout / with preflight errors */
  badItems: number[]
  onConfirm: (v: { channel?: ReqChannel; payment?: PaymentMethod }) => void
  onSaveQuote: () => void
}) {
  const [channel, setChannel] = useState<ReqChannel | null>(null)
  const [payment, setPayment] = useState<PaymentMethod | null>(null)
  const missing = Number(needChannel) + Number(needPayment)
  const ready = (!needChannel || channel) && (!needPayment || payment) && !badItems.length

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[620px] gap-4 sm:max-w-[620px]" showCloseButton={false}>
        <DialogHeader className="gap-1">
          <DialogTitle className="text-xl leading-7 tracking-[-0.01em]">{missing ? 'Заповніть, щоб оформити' : 'Оформити не можна'}</DialogTitle>
          <DialogDescription>
            {missing ? `Для нового замовлення не вказано ${missing} ${plural(missing, ['поле', 'поля', 'полів'])}.` : 'Не для всіх позицій завантажено макет із пройденим префлайтом.'}
          </DialogDescription>
        </DialogHeader>
        {needChannel && <SegFull label="Канал звернення" value={channel} onChange={setChannel} options={CH.map(([v, I]) => [v, I, CHANNEL_REQ_LABEL[v]])} />}
        {needPayment && <SegFull label="Оплата" value={payment} onChange={setPayment} options={PM.map(([v, I]) => [v, I, PAYMENT_LABEL[v]])} />}
        {badItems.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-lg bg-warning-soft px-4 py-3 text-warning">
            <TriangleAlert className="mt-0.5 size-4 flex-none" />
            <div className="flex flex-1 flex-col gap-2">
              <span>
                {plural(badItems.length, ['Позиція', 'Позиції', 'Позиції'])} {badItems.join(', ')} без макета — оформити не можна. Без макетів можна лише зберегти розрахунок.
              </span>
              <Button size="sm" variant="outline" className="self-start" onClick={onSaveQuote}>
                Зберегти як розрахунок
              </Button>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Скасувати
          </Button>
          <Button disabled={!ready} onClick={() => onConfirm({ channel: channel ?? undefined, payment: payment ?? undefined })}>
            <Check />
            Оформити замовлення
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

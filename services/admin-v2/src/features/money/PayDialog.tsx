import { Check, Link2, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { cents, parseAmount } from '@/features/merged/model'
import { useModuleOn } from '@/features/modules/api'
import { copyLater } from '@/lib/copy'
import { formatDateTime, formatMoney } from '@/lib/format'

import { useMoneyWrites } from './api'
import { moneyText, needsReceipt, WAY_LABEL } from './model'
import { attempt, receiptDone, useFormKey } from './form'
import { Note, WayLabel } from './parts'
import type { PayLink } from './api'
import type { OrderMoney, PayWay } from './types'
import { useWhen } from './useWhen'
import { WhenFields } from './WhenFields'

/**
 * «Провести оплату» of an order by hand (Cash-Pay-Manual, Cash-Fiscal): cash, or money the system has not seen.
 * The whole debt is paid at once; a part only under a contract.
 * LiqPay and monopay are asked first; if they know the payment, it is posted as theirs. Their link is given here too.
 */
export function PayDialog({ money, onClose }: { money: OrderMoney; onClose: () => void }) {
  const writes = useMoneyWrites()
  const key = useFormKey()
  const fiscal = useModuleOn()('kasa')
  const [method, setMethod] = useState<PayWay>(money.method && money.ways.includes(money.method) ? money.method : money.ways[0])
  const [text, setText] = useState(moneyText(money.due))
  const [given, setGiven] = useState('')
  const [externalId, setExternalId] = useState('')
  const [reason, setReason] = useState('')
  const [receipt, setReceipt] = useState(true)
  const [send, setSend] = useState(true)
  const [asked, setAsked] = useState<PayWay | null>(null)
  const [checking, setChecking] = useState(false)
  const [link, setLink] = useState<PayLink | null>(null)
  const when = useWhen()
  const amount = parseAmount(text)
  const got = parseAmount(given)
  const online = method === 'liqpay' || method === 'monopay'
  const tooMuch = amount !== null && amount > money.due
  const short = method === 'cash' && got !== null && amount !== null && got < amount
  const ready = amount && !tooMuch && !short && (method === 'cash' || method === 'card' || (when.iso && !when.future)) && (!online || externalId.trim())

  const check = async () => {
    setChecking(true)
    await attempt('Сервіс не відповів')(writes.check(money.number), (r) => {
      if (!r.payment) return setAsked(method)
      toast.success(`Оплату знайдено: ${formatMoney(r.payment.amount)}`)
      onClose()
    })
    setChecking(false)
  }
  const share = async () => {
    setChecking(true)
    await attempt('Посилання не створено')(
      (async () => {
        const asking = writes.payLink(money.number, method)
        const copied = await copyLater(asking.then((l) => l.url))
        return { made: await asking, copied }
      })(),
      ({ made, copied }) => {
        setLink(made)
        if (copied) toast.success('Посилання скопійовано', { description: `${WAY_LABEL[method]}, ${formatMoney(made.amount)}, діє до ${formatDateTime(made.until)}` })
      },
    )
    setChecking(false)
  }
  const run = () =>
    attempt('Оплату не проведено')(
      writes.pay(money.number, { key, method, amount: amount!, at: method === 'cash' || method === 'card' ? undefined : when.iso!, externalId, reason, receipt: fiscal && receipt && needsReceipt(method), send }),
      (r) => {
        if (r.found) toast.success(`${WAY_LABEL[method]} підтвердив оплату, вручну її не проведено`)
        else toast.success(`Оплату ${formatMoney(amount!)} проведено`)
        if (r.receipt) receiptDone(r.receipt, method === 'cash' && got !== null ? cents(got - amount!) : 0)
        onClose()
      },
    )

  return (
    <FormDialog title="Провести оплату" width={560} onClose={onClose} action={{ label: 'Провести оплату', icon: <Check />, disabled: !ready || checking, run }}>
      <Segmented ariaLabel="Спосіб оплати" value={method} onChange={setMethod} className="w-full [&>button]:flex-1 [&>button]:justify-center [&>button]:px-1.5" options={money.ways.map((m) => ({ value: m, label: <WayLabel m={m} /> }))} />
      {online && (
        <div className="flex items-center justify-between gap-3">
          {asked === method ? <Note tone="warn">{WAY_LABEL[method]} оплати не бачить</Note> : <span className="text-[13px] text-muted-foreground">До сплати {formatMoney(money.due)}</span>}
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" size="sm" disabled={checking} onClick={() => void share()}>
              <Link2 />
              Посилання
            </Button>
            <Button variant="outline" size="sm" disabled={checking} aria-busy={checking || undefined} onClick={() => void check()}>
              <RefreshCw />
              Перевірити в {WAY_LABEL[method]}
            </Button>
          </div>
        </div>
      )}
      {link?.method === method && (
        <Field label="Посилання на оплату">
          <Input readOnly aria-label="Посилання на оплату" value={link.url} onFocus={(e) => e.target.select()} />
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Сума" error={tooMuch && `До сплати ${formatMoney(money.due)}`}>
          <InputWithUnit unit="₴" aria-label="Сума" disabled={!money.onContract} aria-invalid={!amount || tooMuch || undefined} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {method === 'cash' && (
          <Field label="Отримано" error={short && 'Менше за суму'}>
            <InputWithUnit unit="₴" aria-label="Отримано" aria-invalid={short || undefined} value={given} placeholder={text} onChange={(e) => setGiven(e.target.value)} />
          </Field>
        )}
        {(online || method === 'bank') && <WhenFields w={when} />}
      </div>
      {method === 'cash' && got !== null && amount !== null && !short && (
        <div className="flex items-center justify-between text-base font-semibold">
          <span>Решта</span>
          <span className="num">{formatMoney(cents(got - amount))}</span>
        </div>
      )}
      {method === 'card' && <span className="text-[13px]">Застосунок monobank: {money.companyName}</span>}
      {(online || method === 'bank') && (
        <>
          <Field label={online ? 'Номер транзакції' : '№ документа'}>
            <Input className="num" aria-label={online ? 'Номер транзакції' : '№ документа'} value={externalId} onChange={(e) => setExternalId(e.target.value)} />
          </Field>
          <Field label="Причина">
            <Input aria-label="Причина" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </>
      )}
      {fiscal && needsReceipt(method) && (
        <>
          <Toggle label="Фіскалізувати" on={receipt} onChange={setReceipt} />
          {receipt && <Toggle label="Надіслати чек клієнту" on={send} onChange={setSend} />}
        </>
      )}
    </FormDialog>
  )
}

export function Toggle({ label, on, onChange, disabled }: { label: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
      {label}
      <Switch checked={on} disabled={disabled} onCheckedChange={onChange} />
    </label>
  )
}

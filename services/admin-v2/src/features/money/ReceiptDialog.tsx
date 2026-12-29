import { Check, ExternalLink, ReceiptText } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { parseAmount } from '@/features/merged/model'
import { useModuleOn } from '@/features/modules/api'
import { ApiError } from '@/lib/api'
import { formatDateTime, formatMoney } from '@/lib/format'

import { useLookup, useMoneyWrites, useReceiptOrders } from './api'
import { attempt, receiptDone, useFormKey } from './form'
import { byText, moneyText, needsReceipt, WAY_LABEL, WAYS } from './model'
import { Note, PickDocument } from './parts'
import { Toggle } from './PayDialog'
import type { OrderMoney, PayWay } from './types'
import { useWhen } from './useWhen'
import { WhenFields } from './WhenFields'

type Mode = 'issue' | 'outside'
const REASONS: Record<Mode, string[]> = {
  issue: ['Чек не фіскалізовано автоматично', 'Оплату проведено вручну', 'Інше'],
  outside: ['Фіскалізовано в кабінеті Вчасно.Каси', 'Фіскалізовано на іншій касі', 'Інше'],
}
const wayOf = (m: OrderMoney | null): PayWay => m?.receipts.find((r) => r.state === 'error')?.method ?? m?.payments.findLast((p) => !p.canceled && needsReceipt(p.method))?.method ?? 'cash'

/**
 * «Фіскалізувати чек» by hand (Cash-Manual, -Done, -Exists): issue it, or enter the one issued in the cabinet of the
 * register. The sum without a receipt is the limit, so money that has a receipt never gets another one.
 */
export function ReceiptDialog({ order, mode: wanted = 'issue', onClose }: { order?: OrderMoney; mode?: Mode; onClose: () => void }) {
  // without the cash register only a receipt from its cabinet is entered
  const fiscal = useModuleOn()('kasa')
  const start: Mode = fiscal ? wanted : 'outside'
  const navigate = useNavigate()
  const writes = useMoneyWrites()
  const key = useFormKey()
  const [q, setQ] = useState('')
  const list = useReceiptOrders(q, !order)
  const [picked, setPicked] = useState<OrderMoney | null>(order ?? null)
  const [mode, setMode] = useState<Mode>(start)
  const [method, setMethod] = useState<PayWay>(wayOf(picked))
  const [text, setText] = useState(picked ? moneyText(picked.missing) : '')
  const [reason, setReason] = useState(REASONS[start][0])
  const [send, setSend] = useState(true)
  const [number, setNumber] = useState('')
  const when = useWhen()
  const free = picked !== null && picked.missing > 0
  const known = useLookup(free && mode === 'outside' ? picked.orderId : undefined, number)
  const amount = parseAmount(text)
  const tooMuch = picked !== null && amount !== null && amount > picked.missing
  const last = picked?.receipts.findLast((r) => r.kind === 'sale' && r.state === 'done')

  const pick = (m: OrderMoney) => {
    setPicked(m)
    setMethod(wayOf(m))
    setText(moneyText(m.missing))
  }
  const change = (m: Mode) => {
    setMode(m)
    setReason(REASONS[m][0])
  }
  const run = () =>
    mode === 'issue'
      ? attempt('Чек не фіскалізовано')(writes.issue({ key, orderId: picked!.orderId, method, amount: amount!, reason, send }), (r) => {
          receiptDone(r)
          onClose()
        })
      : attempt('Чек не внесено')(writes.recordOutside({ key, orderId: picked!.orderId, number, at: when.iso!, reason }), (r) => {
          toast.success(`Чек ФН ${r.number} внесено`)
          onClose()
        })

  return (
    <FormDialog
      title={fiscal ? 'Фіскалізувати чек' : 'Внести чек'}
      width={560}
      onClose={onClose}
      action={{
        label: mode === 'issue' ? 'Фіскалізувати' : 'Внести',
        icon: mode === 'issue' ? <ReceiptText /> : <Check />,
        disabled: !free || (mode === 'issue' ? !amount || tooMuch : !known.data || !when.iso || when.future),
        run,
      }}
    >
      <Field label="Замовлення">
        <PickDocument
          label="Замовлення"
          disabled={Boolean(order)}
          text={picked ? `${picked.number} · ${picked.client} · ${picked.missing > 0 ? `без чека ${formatMoney(picked.missing)}` : 'чек є'}` : ''}
          items={(list.data ?? []).map((m) => ({ ...m, id: m.orderId }))}
          loading={list.isFetching}
          q={q}
          onQuery={setQ}
          onPick={pick}
          render={(m) => (
            <>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="mono">{m.number}</span>
                <span className="truncate text-xs text-muted-foreground">{m.client}</span>
              </span>
              <span className="num text-xs text-muted-foreground">{m.missing > 0 ? formatMoney(m.missing) : 'чек є'}</span>
            </>
          )}
        />
      </Field>
      {fiscal && <Segmented ariaLabel="Дія" value={mode} onChange={change} className="w-full [&>button]:flex-1 [&>button]:justify-center" options={[{ value: 'issue', label: 'Фіскалізувати' }, { value: 'outside', label: 'Уже фіскалізовано' }]} />}
      {picked && !free ? (
        <Note tone="warn">
          {last ? (
            <>
              <span>
                На всю оплату вже є чек <b>ФН {last.number}</b>, {formatMoney(last.amount)}. {byText(last.posting)}, {formatDateTime(last.at)}
              </span>
              <Button variant="outline" size="sm" onClick={() => navigate(`/cash/${last.id}`)}>
                <ExternalLink />
                Відкрити чек
              </Button>
            </>
          ) : (
            'Переказ на рахунок чека не потребує'
          )}
        </Note>
      ) : mode === 'issue' ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Спосіб оплати">
            <Select value={method} onValueChange={(v) => setMethod(v as PayWay)}>
              <SelectTrigger className="w-full" aria-label="Спосіб оплати">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {WAYS.filter(needsReceipt).map((m) => (
                  <SelectItem key={m} value={m}>
                    {WAY_LABEL[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Сума чека" error={tooMuch && `Без чека ${formatMoney(picked!.missing)}`}>
            <InputWithUnit unit="₴" aria-label="Сума чека" disabled={picked ? !picked.onContract : false} aria-invalid={tooMuch || undefined} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Фіскальний номер">
              <Input className="num" inputMode="numeric" maxLength={10} aria-label="Фіскальний номер" value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))} />
            </Field>
            <WhenFields w={when} />
          </div>
          {known.data && (
            <Note tone="ok">
              Чек знайдено: {formatMoney(known.data.amount)}, {known.data.register}
            </Note>
          )}
          {known.isError && <Note tone="bad">{known.error instanceof ApiError ? known.error.detail : 'Каса не відповіла'}</Note>}
        </>
      )}
      {(free || !picked) && (
        <Field label="Причина">
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger className="w-full" aria-label="Причина">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {REASONS[mode].map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
      {mode === 'issue' && (free || !picked) && <Toggle label="Надіслати чек клієнту" on={send} onChange={setSend} />}
    </FormDialog>
  )
}

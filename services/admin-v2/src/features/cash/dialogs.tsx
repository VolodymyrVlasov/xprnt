import { ArrowDownToLine, ArrowUpFromLine, Lock, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Segmented } from '@/components/shared/Segmented'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cents, parseAmount } from '@/features/merged/model'
import { KeyValue } from '@/features/merged/parts'
import { useMoneyWrites } from '@/features/money/api'
import { moneyText, WAY_LABEL } from '@/features/money/model'
import { attempt, useFormKey } from '@/features/money/form'
import { Note } from '@/features/money/parts'
import type { CompanyShift, ReceiptView, ShiftView } from '@/features/money/types'
import { formatInt, formatMoney, plural } from '@/lib/format'

const REASONS = ['Брак', 'Клієнт відмовився', 'Помилка в замовленні', 'Інше']

/** «Чек повернення» (Cash-Return): the money goes back the way it came */
export function ReturnDialog({ receipt: r, onClose }: { receipt: ReceiptView; onClose: () => void }) {
  const writes = useMoneyWrites()
  const key = useFormKey()
  const [part, setPart] = useState<'all' | 'part'>('all')
  const [text, setText] = useState('')
  const [reason, setReason] = useState(REASONS[0])
  const [comment, setComment] = useState('')
  const amount = part === 'all' ? r.returnable : parseAmount(text)
  const tooMuch = amount !== null && amount > r.returnable
  return (
    <FormDialog
      title="Чек повернення"
      width={520}
      onClose={onClose}
      action={{
        label: 'Повернути гроші й пробити чек',
        icon: <Undo2 />,
        disabled: !amount || tooMuch,
        run: () =>
          attempt('Гроші не повернено')(writes.returnSale(r.id, { key, amount: amount!, reason, comment }), (x) => {
            if (x.state === 'done') toast.success(`Повернено ${formatMoney(x.amount)}`, { description: `Чек ФН ${x.number}` })
            else toast.error('Гроші повернено, чек не пробито', { description: x.error?.text })
            onClose()
          }),
      }}
    >
      <Segmented ariaLabel="Скільки повернути" value={part} onChange={setPart} className="w-full [&>button]:flex-1 [&>button]:justify-center" options={[{ value: 'all', label: 'Повністю' }, { value: 'part', label: 'Частина' }]} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Сума" error={tooMuch && `Не більше ${formatMoney(r.returnable)}`}>
          <InputWithUnit unit="₴" aria-label="Сума повернення" disabled={part === 'all'} aria-invalid={tooMuch || undefined} value={part === 'all' ? moneyText(r.returnable) : text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Field label="Причина">
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger className="w-full" aria-label="Причина">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {REASONS.map((x) => (
                <SelectItem key={x} value={x}>
                  {x}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Field label="Коментар">
        <Input aria-label="Коментар" value={comment} onChange={(e) => setComment(e.target.value)} />
      </Field>
      <KeyValue label={r.method === 'cash' ? 'Готівкою з каси' : `На картку клієнта через ${WAY_LABEL[r.method]}`} strong>
        {amount ? formatMoney(amount) : '—'}
      </KeyValue>
    </FormDialog>
  )
}

/** «Внесення готівки» / «Видача готівки» (Cash-Withdraw) */
export function CashDialog({ shift, kind, onClose }: { shift: Pick<CompanyShift, 'companyId' | 'companyName' | 'drawer'>; kind: 'cashIn' | 'cashOut'; onClose: () => void }) {
  const writes = useMoneyWrites()
  const key = useFormKey()
  const [text, setText] = useState('')
  const [comment, setComment] = useState(kind === 'cashOut' ? 'Інкасація' : 'Розмінна готівка')
  const amount = parseAmount(text)
  const out = kind === 'cashOut'
  const tooMuch = out && amount !== null && amount > shift.drawer
  return (
    <FormDialog
      title={out ? 'Видача готівки' : 'Внесення готівки'}
      width={440}
      onClose={onClose}
      action={{
        label: out ? 'Видати' : 'Внести',
        icon: out ? <ArrowUpFromLine /> : <ArrowDownToLine />,
        disabled: !amount || tooMuch,
        run: () =>
          attempt('Готівку не проведено')(writes.moveCash(shift.companyId, { key, kind, amount: amount!, comment }), () => {
            toast.success(`${out ? 'Видано' : 'Внесено'} ${formatMoney(amount!)}`)
            onClose()
          }),
      }}
    >
      <KeyValue label="Компанія">{shift.companyName}</KeyValue>
      <KeyValue label="Готівка в касі">{formatMoney(shift.drawer)}</KeyValue>
      <Field label="Сума" error={tooMuch && 'Стільки в касі немає'}>
        <InputWithUnit autoFocus unit="₴" aria-label="Сума" aria-invalid={tooMuch || undefined} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <Field label="Коментар">
        <Input aria-label="Коментар" value={comment} onChange={(e) => setComment(e.target.value)} />
      </Field>
      <KeyValue label="Залишиться" strong>
        {formatMoney(cents(shift.drawer + (out ? -1 : 1) * (amount ?? 0)))}
      </KeyValue>
    </FormDialog>
  )
}

/** «Закрити зміну» (Cash-Close) */
export function CloseShiftDialog({ shift: s, onClose }: { shift: ShiftView; onClose: () => void }) {
  const writes = useMoneyWrites()
  return (
    <FormDialog
      title="Закрити зміну"
      width={480}
      onClose={onClose}
      action={{
        label: 'Закрити зміну',
        icon: <Lock />,
        run: () =>
          attempt('Зміну не закрито')(writes.closeShift(s.companyId), (x) => {
            toast.success(`Зміну №${x.number} закрито`)
            onClose()
          }),
      }}
    >
      {s.failed > 0 && (
        <Note tone="warn">
          Не пробито {formatInt(s.failed)} {plural(s.failed, ['чек', 'чеки', 'чеків'])} на {formatMoney(s.failedSum)}
        </Note>
      )}
      <KeyValue label="Компанія">{s.companyName}</KeyValue>
      <KeyValue label="Чеків">{formatInt(s.count)}</KeyValue>
      <KeyValue label="Продажі готівкою">{formatMoney(s.cash)}</KeyValue>
      <KeyValue label="Продажі карткою">{formatMoney(s.card)}</KeyValue>
      <KeyValue label="Повернення">{formatMoney(0 - s.returned)}</KeyValue>
      <KeyValue label="Готівка в касі" strong>
        {formatMoney(s.drawer)}
      </KeyValue>
    </FormDialog>
  )
}

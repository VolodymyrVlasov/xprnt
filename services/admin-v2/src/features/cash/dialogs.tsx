import { ArrowDownToLine, ArrowUpFromLine, Lock } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cents, parseAmount } from '@/features/merged/model'
import { KeyValue } from '@/features/merged/parts'
import { useMoneyWrites } from '@/features/money/api'
import { attempt, useFormKey } from '@/features/money/form'
import { Note } from '@/features/money/parts'
import type { CompanyShift, ShiftView } from '@/features/money/types'
import { formatInt, formatMoney, plural } from '@/lib/format'

type Drawer = Pick<CompanyShift, 'companyId' | 'branchId' | 'companyName' | 'drawer'>
/** «Внесення готівки» / «Видача готівки» (Cash-Withdraw, Pos-In, Pos-Out) */
export function CashDialog({ shift: start, drawers = [], kind, onClose }: { shift: Drawer; /** the company may be changed to one of these */ drawers?: Drawer[]; kind: 'cashIn' | 'cashOut'; onClose: () => void }) {
  const writes = useMoneyWrites()
  const key = useFormKey()
  const [companyId, setCompanyId] = useState(start.companyId)
  const shift = drawers.find((d) => d.companyId === companyId) ?? start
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
          attempt('Готівку не проведено')(writes.moveCash(shift, { key, kind, amount: amount!, comment }), (r) => {
            // the register took the request and did not answer: the system repeats it by itself
            if (r.state === 'error') toast.warning('Каса ще не відповіла', { description: r.error?.text })
            else toast.success(`${out ? 'Видано' : 'Внесено'} ${formatMoney(amount!)}`)
            onClose()
          }),
      }}
    >
      {drawers.length > 1 ? (
        <Field label="Компанія">
          <Select value={companyId} onValueChange={setCompanyId}>
            <SelectTrigger className="w-full" aria-label="Компанія">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {drawers.map((d) => (
                <SelectItem key={d.companyId} value={d.companyId}>
                  {d.companyName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      ) : (
        <KeyValue label="Компанія">{shift.companyName}</KeyValue>
      )}
      <KeyValue label="Готівка в касі">{formatMoney(shift.drawer)}</KeyValue>
      <Field label="Сума" error={tooMuch && 'Стільки в касі немає'}>
        <InputWithUnit autoFocus unit="₴" aria-label="Сума" aria-invalid={tooMuch || undefined} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <Field label="Коментар">
        <Input aria-label="Коментар" value={comment} onChange={(e) => setComment(e.target.value)} />
      </Field>
      <KeyValue label={out ? 'Залишиться' : 'Стане в касі'} strong>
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
          attempt('Зміну не закрито')(writes.closeShift(s), (x) => {
            toast.success(`Зміну №${x.number} закрито`)
            onClose()
          }),
      }}
    >
      {s.failed > 0 && (
        <Note tone="warn">
          Не фіскалізовано {formatInt(s.failed)} {plural(s.failed, ['чек', 'чеки', 'чеків'])} на {formatMoney(s.failedSum)}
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

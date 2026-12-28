import { Check, Landmark, Search, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cleanIban, ibanValid } from '@/features/companies/model'
import { cents, parseAmount } from '@/features/merged/model'
import { KeyValue } from '@/features/merged/parts'
import { useAccounts, useMoneyWrites, useTargets } from '@/features/money/api'
import { BANK_LABEL, moneyText } from '@/features/money/model'
import { attempt, useFormKey } from '@/features/money/form'
import { PickDocument } from '@/features/money/parts'
import type { OperationRow, Target } from '@/features/money/types'
import { useWhen } from '@/features/money/useWhen'
import { WhenFields } from '@/features/money/WhenFields'
import { formatDate, formatMoney, plural } from '@/lib/format'

export type BankAction = 'allocate' | 'over' | 'refund' | 'unallocate'

/** the operation a dialog works with */
function Operation({ op }: { op: OperationRow }) {
  return (
    <div className="num flex items-start justify-between gap-3 rounded-lg bg-muted px-3.5 py-2.5 text-[13px] leading-[18px]">
      <span className="flex min-w-0 flex-col">
        <b className="truncate font-semibold">{op.party}</b>
        <span className="truncate text-xs text-muted-foreground" title={op.purpose}>{op.purpose}</span>
      </span>
      <span className="flex flex-none flex-col text-right">
        <b className="font-semibold">{formatMoney(op.amount)}</b>
        <span className="text-xs text-muted-foreground">{op.companyName}</span>
      </span>
    </div>
  )
}

/** «Рознести оплату» (Bank-Match, Bank-Split): one transfer closes one or several documents */
export function AllocateDialog({ op, onClose }: { op: OperationRow; onClose: () => void }) {
  const writes = useMoneyWrites()
  const [q, setQ] = useState('')
  const list = useTargets(op.id, q)
  const [touched, setTouched] = useState<Array<{ t: Target; text: string }> | null>(null)
  // the suggested document is ticked at once
  const hinted = op.hint && list.data?.find((t) => t.id === op.hint!.id)
  const picked = touched ?? (hinted ? [{ t: hinted, text: moneyText(Math.min(op.left, hinted.due)) }] : [])
  const used = cents(picked.reduce((n, p) => n + (parseAmount(p.text) ?? 0), 0))
  const rest = cents(op.left - used)
  const bad = (p: { t: Target; text: string }) => {
    const a = parseAmount(p.text)
    return !a || a > p.t.due
  }
  const toggle = (t: Target) => setTouched(picked.some((p) => p.t.id === t.id) ? picked.filter((p) => p.t.id !== t.id) : [...picked, { t, text: moneyText(Math.max(0, Math.min(rest, t.due))) }])
  // ticked documents stay in the list whatever is searched for
  const rows = [...picked.map((p) => p.t).filter((t) => !list.data?.some((x) => x.id === t.id)), ...(list.data ?? [])]
  return (
    <FormDialog
      title="Рознести оплату"
      width={600}
      onClose={onClose}
      action={{
        label: picked.length > 1 ? `Рознести на ${picked.length}` : 'Рознести',
        icon: <Check />,
        disabled: !picked.length || rest < 0 || picked.some(bad),
        run: () =>
          attempt('Оплату не рознесено')(writes.allocate(op.id, picked.map((p) => ({ id: p.t.id, amount: parseAmount(p.text)! }))), () => {
            toast.success(`Рознесено ${formatMoney(used)}`, { description: picked.map((p) => p.t.number).join(', ') })
            onClose()
          }),
      }}
    >
      <Operation op={op} />
      <div className="relative">
        <Search className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
        <Input className="h-10 pl-9" placeholder="Номер, клієнт або сума" aria-label="Номер, клієнт або сума" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div role="group" aria-label="Документи" className="num h-[284px] overflow-auto rounded-lg border">
        {rows.map((t) => {
          const p = picked.find((x) => x.t.id === t.id)
          return (
            <div key={t.id} className="flex min-h-14 items-center gap-3 border-b px-3 last:border-b-0">
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-2">
                <Checkbox checked={Boolean(p)} onCheckedChange={() => toggle(t)} aria-label={t.number} />
                <span className="flex min-w-0 flex-col">
                  <span className="mono text-[13px]">{t.number}</span>
                  <span className="truncate text-xs leading-4 text-muted-foreground">
                    {t.client} · {formatDate(t.createdAt)}
                  </span>
                </span>
              </label>
              <span className="text-[13px] whitespace-nowrap text-muted-foreground">{formatMoney(t.due)}</span>
              <span className="w-[150px]">
                {p && <InputWithUnit unit="₴" aria-label={`Сума ${t.number}`} aria-invalid={bad(p) || undefined} value={p.text} onChange={(e) => setTouched(picked.map((x) => (x === p ? { ...x, text: e.target.value } : x)))} />}
              </span>
            </div>
          )
        })}
        {list.data && !rows.length && <p className="m-0 p-4 text-[13px] text-muted-foreground">Нічого не знайдено</p>}
      </div>
      <KeyValue label="Нерознесено" strong>
        <span className={rest < 0 ? 'text-destructive' : undefined}>{formatMoney(rest)}</span>
      </KeyValue>
    </FormDialog>
  )
}

/** «Переплата» (Bank-Over): to another document or back to the client */
export function OverDialog({ op, onRefund, onClose }: { op: OperationRow; onRefund: () => void; onClose: () => void }) {
  const writes = useMoneyWrites()
  const [way, setWay] = useState<'other' | 'refund'>('other')
  const [q, setQ] = useState('')
  const list = useTargets(op.id, q)
  const [t, setT] = useState<Target | null>(null)
  const amount = t ? Math.min(op.left, t.due) : 0
  return (
    <FormDialog
      title={`Переплата ${formatMoney(op.left)}`}
      width={520}
      onClose={onClose}
      action={
        way === 'refund'
          ? { label: 'Далі', icon: <Undo2 />, run: async () => onRefund() }
          : {
              label: 'Зарахувати',
              icon: <Check />,
              disabled: !t,
              run: () =>
                attempt('Переплату не зараховано')(writes.allocate(op.id, [{ id: t!.id, amount }]), () => {
                  toast.success(`Зараховано ${formatMoney(amount)}`, { description: t!.number })
                  onClose()
                }),
            }
      }
    >
      <Operation op={op} />
      <RadioGroup className="gap-0 rounded-lg border" value={way} onValueChange={(v) => setWay(v as typeof way)}>
        {([['other', 'Зарахувати на інше замовлення'], ['refund', 'Повернути клієнту']] as const).map(([v, label]) => (
          <label key={v} className="flex h-11 cursor-pointer items-center gap-3 border-b px-3.5 text-sm last:border-b-0">
            <RadioGroupItem value={v} />
            {label}
          </label>
        ))}
      </RadioGroup>
      {way === 'other' && (
        <>
          <Field label="Замовлення">
            <PickDocument label="Замовлення" text={t ? `${t.number} · до сплати ${formatMoney(t.due)}` : ''} items={list.data ?? []} loading={list.isFetching} q={q} onQuery={setQ} onPick={setT} render={(x) => <TargetRow t={x} />} />
          </Field>
          {t && <KeyValue label={`Лишиться сплатити за ${t.number}`} strong>{formatMoney(cents(t.due - amount))}</KeyValue>}
        </>
      )}
    </FormDialog>
  )
}

const TargetRow = ({ t }: { t: Target }) => (
  <>
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="mono">{t.number}</span>
      <span className="truncate text-xs text-muted-foreground">{t.client}</span>
    </span>
    <span className="num text-xs text-muted-foreground">{formatMoney(t.due)}</span>
  </>
)

const REASONS = ['Переплата', 'Помилковий платіж', 'Клієнт відмовився', 'Інше']

/** «Повернення платежу» (Bank-Refund): a draft in the bank, a person signs it there */
export function RefundDialog({ op, onClose }: { op: OperationRow; onClose: () => void }) {
  const writes = useMoneyWrites()
  const [text, setText] = useState(moneyText(op.left))
  const [reason, setReason] = useState(op.allocations.length ? REASONS[0] : REASONS[1])
  const [iban, setIban] = useState('')
  const [left, setLeft] = useState(false)
  const [purpose, setPurpose] = useState(`Повернення ${op.allocations.length ? 'зайво' : 'помилково'} сплачених коштів, док. № ${op.documentNo}`)
  const amount = parseAmount(text)
  const tooMuch = amount !== null && amount > op.left
  const valid = ibanValid(cleanIban(iban))
  return (
    <FormDialog
      title="Повернення платежу"
      width={520}
      onClose={onClose}
      action={{
        label: 'Створити платіж у банку',
        icon: <Landmark />,
        disabled: !amount || tooMuch || !valid || !purpose.trim(),
        run: () =>
          attempt('Платіж не створено')(writes.refund(op.id, { amount: amount!, iban: cleanIban(iban), purpose, reason }), () => {
            toast.success('Платіж створено', { description: `Підпишіть його в ${op.bank === 'privat' ? 'Приват24' : 'monobank'}` })
            onClose()
          }),
      }}
    >
      <Operation op={op} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Сума" error={tooMuch && `Не більше ${formatMoney(op.left)}`}>
          <InputWithUnit unit="₴" aria-label="Сума" aria-invalid={tooMuch || undefined} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Field label="Причина">
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger className="w-full" aria-label="Причина">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Field label="IBAN отримувача" error={left && !valid && 'Перевірте IBAN'}>
        <Input className="num" aria-label="IBAN отримувача" aria-invalid={(left && !valid) || undefined} value={iban} onChange={(e) => setIban(e.target.value)} onBlur={() => setLeft(Boolean(iban))} />
      </Field>
      <Field label="Призначення">
        <Input aria-label="Призначення" value={purpose} onChange={(e) => setPurpose(e.target.value)} />
      </Field>
    </FormDialog>
  )
}

/** «Скасувати рознесення»: the documents wait for the money again */
export function UnallocateDialog({ op, onClose }: { op: OperationRow; onClose: () => void }) {
  const writes = useMoneyWrites()
  const [reason, setReason] = useState('')
  const n = op.allocations.length
  return (
    <FormDialog
      title="Скасувати рознесення"
      width={480}
      onClose={onClose}
      action={{
        label: 'Скасувати рознесення',
        icon: <Undo2 />,
        destructive: true,
        disabled: !reason.trim(),
        run: () =>
          attempt('Рознесення не скасовано')(writes.unallocate(op.id, reason), () => {
            toast.success(`Рознесення скасовано: ${n} ${plural(n, ['документ', 'документи', 'документів'])}`)
            onClose()
          }),
      }}
    >
      <Operation op={op} />
      <Field label="Причина">
        <Input autoFocus aria-label="Причина" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </FormDialog>
  )
}

/** «Внести надходження» (Bank-Income): a transfer the statement does not have */
export function IncomeDialog({ onClose }: { onClose: () => void }) {
  const writes = useMoneyWrites()
  const key = useFormKey()
  const accounts = useAccounts().data ?? []
  const [account, setAccount] = useState('')
  const [q, setQ] = useState('')
  const list = useTargets(null, q)
  const [t, setT] = useState<Target | null>(null)
  const [text, setText] = useState('')
  const [documentNo, setDocumentNo] = useState('')
  const [party, setParty] = useState('')
  const when = useWhen()
  const a = accounts.find((x) => x.id === account) ?? accounts[0]
  const amount = parseAmount(text)
  const tooMuch = t !== null && amount !== null && amount > t.due
  return (
    <FormDialog
      title="Внести надходження"
      width={560}
      onClose={onClose}
      action={{
        label: 'Внести',
        icon: <Check />,
        disabled: !a || !t || !amount || tooMuch || !documentNo.trim() || !when.iso || when.future,
        run: () =>
          attempt('Надходження не внесено')(writes.addIncome({ key, companyId: a!.companyId, service: a!.bank, targetId: t!.id, amount: amount!, at: when.iso!, documentNo, party }), () => {
            toast.success(`Надходження ${formatMoney(amount!)} внесено`, { description: t!.number })
            onClose()
          }),
      }}
    >
      <Field label="Рахунок">
        <Select value={a?.id ?? ''} onValueChange={setAccount}>
          <SelectTrigger className="w-full" aria-label="Рахунок">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {accounts.map((x) => (
              <SelectItem key={x.id} value={x.id}>
                {x.company} · {BANK_LABEL[x.bank]} {x.account}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Замовлення">
        <PickDocument
          label="Замовлення"
          text={t ? `${t.number} · до сплати ${formatMoney(t.due)}` : ''}
          items={list.data ?? []}
          loading={list.isFetching}
          q={q}
          onQuery={setQ}
          onPick={(x) => {
            setT(x)
            setText(moneyText(x.due))
            setParty(x.client)
          }}
          render={(x) => <TargetRow t={x} />}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Сума" error={tooMuch && `До сплати ${formatMoney(t!.due)}`}>
          <InputWithUnit unit="₴" aria-label="Сума" aria-invalid={tooMuch || undefined} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <WhenFields w={when} label="Дата зарахування" />
        <Field label="№ документа">
          <Input className="num" aria-label="№ документа" value={documentNo} onChange={(e) => setDocumentNo(e.target.value)} />
        </Field>
        <Field label="Платник">
          <Input aria-label="Платник" value={party} onChange={(e) => setParty(e.target.value)} />
        </Field>
      </div>
    </FormDialog>
  )
}

export function BankDialog({ action, op, onChange }: { action: BankAction | null; op: OperationRow | null; onChange: (a: BankAction | null) => void }) {
  if (!action || !op) return null
  const p = { op, onClose: () => onChange(null) }
  if (action === 'allocate') return <AllocateDialog {...p} />
  if (action === 'over') return <OverDialog {...p} onRefund={() => onChange('refund')} />
  return action === 'refund' ? <RefundDialog {...p} /> : <UnallocateDialog {...p} />
}

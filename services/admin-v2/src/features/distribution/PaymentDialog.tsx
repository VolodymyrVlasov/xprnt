import { Check, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { FormDialog } from '@/components/shared/FormDialog'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { SwitchRow } from '@/features/contracts/parts'

import { CountInput, PayFields, SumInput } from './parts'
import type { FinanceSetup, Loan, Partner, Payment } from './types'

const LOAN: Loan = { n: 1, total: null, principal: null, remaining: null }

/** one payment of a distribution */
export function PaymentDialog({ payment, isNew, setup, partners, onDone, onRemove, onClose }: { payment: Payment; isNew: boolean; setup: FinanceSetup; partners: Partner[]; onDone: (p: Payment) => void; onRemove: () => void; onClose: () => void }) {
  const [p, setP] = useState(payment)
  const up = (x: Partial<Payment>) => setP((v) => ({ ...v, ...x }))
  const loan = (x: Partial<Loan>) => setP((v) => ({ ...v, loan: { ...(v.loan ?? LOAN), ...x } }))
  return (
    <FormDialog title={isNew ? 'Новий платіж' : 'Платіж'} onClose={onClose} action={{ label: isNew ? 'Додати' : 'Застосувати', icon: <Check />, disabled: !p.title.trim(), run: async () => onDone({ ...p, title: p.title.trim() }) }}>
      <div className="flex flex-col gap-3">
        <PayFields value={p} setup={setup} partners={partners} onChange={up} />
        <SwitchRow label="Уже оплачено" checked={p.paid} onChange={(paid) => up({ paid })} />
        <SwitchRow label="Рахувати платежі й борг" checked={p.loan !== null} onChange={(on) => up({ loan: on ? (payment.loan ?? LOAN) : null })} />
        {p.loan && (
          <div className="grid grid-cols-2 gap-3">
            <CountInput label="Платіж №" value={p.loan.n} onChange={(n) => loan({ n: n ?? 0 })} />
            <CountInput label="Усього платежів" value={p.loan.total} onChange={(total) => loan({ total })} />
            <Field label="Уся сума">
              <SumInput label="Уся сума" value={p.loan.principal} onChange={(principal) => loan({ principal, remaining: principal === null ? null : (p.loan!.remaining ?? principal) })} />
            </Field>
            <Field label="Залишок до платежу">
              <SumInput label="Залишок до платежу" value={p.loan.remaining} onChange={(remaining) => loan({ remaining })} />
            </Field>
          </div>
        )}
        <Field label="Примітка">
          <Input aria-label="Примітка" maxLength={1000} value={p.note} onChange={(e) => up({ note: e.target.value })} />
        </Field>
        {!isNew && (
          <Button variant="ghost" className="self-start text-destructive hover:text-destructive" onClick={onRemove}>
            <Trash2 />
            Прибрати з розрахунку
          </Button>
        )}
      </div>
    </FormDialog>
  )
}

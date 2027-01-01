import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router'

import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useRole } from '@/features/auth/authStore'
import { Tabs } from '@/features/money/parts'
import { Pick } from '@/features/settings/Pick'
import { cn } from '@/lib/utils'

import { CATEGORY_LABEL, kindOf, options, parseSum, sumInput } from './model'
import type { Category, FinanceSetup, Partner } from './types'

const ROOT = '/analytics/finance'
export const PATH = { report: ROOT, distribution: `${ROOT}/distribution`, obligations: `${ROOT}/obligations`, partners: `${ROOT}/partners` }
type Tab = keyof typeof PATH
const LABEL: Record<Tab, string> = { report: 'Звіт', distribution: 'Розподіл коштів', obligations: 'Зобовʼязання', partners: 'Партнери й рахунки' }

/** pages of «Фінанси»; all but the report are the money of the owners, for the admin only */
export function FinanceTabs({ value }: { value: Tab }) {
  const navigate = useNavigate()
  if (useRole() !== 'admin') return null
  return (
    <div className="max-w-full overflow-x-auto">
      <Tabs label="Фінанси" value={value} onChange={(v) => void navigate(PATH[v])} items={(Object.keys(PATH) as Tab[]).map((id) => ({ id, label: LABEL[id] }))} />
    </div>
  )
}
export const AdminOnly = ({ children }: { children: React.ReactNode }) => (useRole() === 'admin' ? children : <Navigate to="/forbidden" replace />)

/** a sum; while it is typed the field keeps the text as it is */
export function SumInput({ label, value, onChange, invalid, className, unit = '₴' }: { label: string; value: number | null; onChange: (v: number | null) => void; invalid?: boolean; className?: string; unit?: string }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <InputWithUnit
      unit={unit}
      aria-label={label}
      aria-invalid={invalid || undefined}
      className={cn('pr-8', className)}
      value={text ?? sumInput(value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => setText(null)}
      onChange={(e) => {
        const n = parseSum(e.target.value)
        if (n === undefined) return
        setText(e.target.value)
        onChange(n)
      }}
    />
  )
}
/** a whole number or nothing */
export function CountInput({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <Field label={label}>
      <Input className="num" inputMode="numeric" aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value.replace(/\D/g, '').slice(0, 4)) : null)} />
    </Field>
  )
}

const NONE = 'none'
/** a select that may be empty */
export const PickOrNone = ({ label, value, none = 'Не вказано', options, bare, disabled, onPick }: { label: string; value: string | null; none?: string; options: Array<{ value: string; label: string }>; bare?: boolean; disabled?: boolean; onPick: (v: string | null) => void }) => (
  <Pick label={label} bare={bare} disabled={disabled} value={value ?? NONE} options={[{ value: NONE, label: none }, ...options]} onPick={(v) => onPick(v === NONE ? null : v)} />
)

/** what a payment and an obligation have in common */
export interface PayLike {
  title: string
  amount: number
  category: Category
  payeeId: string | null
  payerId: string | null
  accountId: string | null
  targetAccountId: string | null
}
/** accounts a partner pays from */
export const payingAccounts = (partners: Partner[], payerId: string | null) => (partners.find((p) => p.id === payerId)?.accounts ?? []).filter((a) => a.inTotal).map((a) => ({ value: a.id, label: a.name }))

export function PayFields<T extends PayLike>({ value, setup, partners, amountLabel = 'Сума', onChange }: { value: T; setup: { payees: FinanceSetup["payees"] }; /** with the accounts of that day */ partners: Partner[]; amountLabel?: string; onChange: (p: Partial<PayLike>) => void }) {
  const payer = (payerId: string | null) => ({ payerId, accountId: payerId === value.payerId ? value.accountId : null })
  return (
    <>
      <Field label="Назва">
        <Input aria-label="Назва" maxLength={120} autoFocus={!value.title} value={value.title} onChange={(e) => onChange({ title: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-3 phone:grid-cols-1">
        <Field label={amountLabel}>
          <SumInput label={amountLabel} value={value.amount} onChange={(n) => onChange({ amount: n ?? 0 })} />
        </Field>
        <Pick label="Категорія" value={value.category} options={options(CATEGORY_LABEL)} onPick={(category) => onChange({ category, targetAccountId: category === 'reserve_topup' ? value.targetAccountId : null })} />
        <PickOrNone
          label="Отримувач"
          value={value.payeeId}
          options={setup.payees.map((p) => ({ value: p.id, label: p.name }))}
          onPick={(payeeId) => {
            const p = setup.payees.find((x) => x.id === payeeId)
            onChange({ payeeId, ...(p?.payerId && payer(p.payerId)), ...(!value.title && p && { title: p.name }), ...(p?.type === 'employee' && { category: 'salary' as const, targetAccountId: null }) })
          }}
        />
        <PickOrNone label="Хто платить" value={value.payerId} options={partners.map((p) => ({ value: p.id, label: p.name }))} onPick={(id) => onChange(payer(id))} />
        <PickOrNone label="З якого рахунку" none="Будь-який" disabled={!value.payerId} value={value.accountId} options={payingAccounts(partners, value.payerId)} onPick={(accountId) => onChange({ accountId })} />
        {value.category === 'reserve_topup' && (
          <PickOrNone label="На який резерв" value={value.targetAccountId} options={partners.flatMap((p) => p.accounts.filter((a) => kindOf(a) !== 'usual').map((a) => ({ value: a.id, label: `${p.name}: ${a.name}` })))} onPick={(targetAccountId) => onChange({ targetAccountId })} />
        )}
      </div>
    </>
  )
}

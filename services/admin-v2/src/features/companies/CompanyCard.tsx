import { CircleAlert, Plus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { Segmented } from '@/components/shared/Segmented'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useBranchScope } from '@/features/branches/scope'
import { modulePath } from '@/features/modules/contract'
import { useMoneySettings } from '@/features/money/api'
import { registerKey, SERVICE_LABEL, servicesOf } from '@/features/money/model'
import { ConnectionBadge } from '@/features/money/parts'
import { KV, NomCard } from '@/features/nomenclature/parts'
import { ApiError } from '@/lib/api'
import { bankOf } from '@/lib/bank'
import { now } from '@/lib/clock'
import { formatInt } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'

import { useCompanies, useSaveCompany } from './api'
import { IncomeBar } from './IncomeBar'
import { canPayVat, cleanIban, codeLabel, companyErrors, FORM_LABEL, formatIban, incomeLimit, normalize, otherIncome, shortName, TAX_LABEL, taxOptions, CURRENCIES, CURRENCY_SIGN, currencyOf, withMains } from './model'
import type { CompanyAccount, CompanyForm, OwnCompany, TaxSystem, Currency } from './types'

const BLANK: OwnCompany = { id: '', form: 'fop', name: '', code: '', vatCode: '', address: '', director: '', tax: 'single2', vat: false, retail: false, otherIncome: { year: 0, amount: 0 }, isDefault: false, accounts: [] }

/** /system/companies/:id — Comp-Card, Comp-Card-Vat, Comp-New. */
export function CompanyCard() {
  const { id = '' } = useParams()
  const q = useCompanies()
  const found = q.data?.companies.find((c) => c.id === id)
  if (!q.data && !q.isError) return <Skeleton className="h-[480px] rounded-lg" />
  if (!q.data || (id !== 'new' && !found))
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Компанію не знайдено" />
      </section>
    )
  return <Form key={`${id}:${JSON.stringify(found)}`} company={found ?? null} first={!q.data.companies.length} income={q.data.income[id] ?? 0} />
}

function Form({ company, first, income }: { company: OwnCompany | null; first: boolean; income: number }) {
  const navigate = useNavigate()
  const save = useSaveCompany()
  const money = useMoneySettings().data
  const { branches } = useBranchScope()
  const [initial] = useState<OwnCompany>(company ?? { ...BLANK, isDefault: first })
  const [c, setC] = useState(initial)
  // an error is shown when the field is left, not while it is typed
  const [left, setLeft] = useState<Set<string>>(new Set())
  const passing = useRef(false)
  const up = (p: Partial<OwnCompany>) => setC((x) => normalize({ ...x, ...p }))
  const leave = (key: string) => () => setLeft((s) => new Set(s).add(key))
  usePageTitle(company ? shortName(c) : null)

  const errors = companyErrors(c)
  const dirty = JSON.stringify(c) !== JSON.stringify(initial)
  const ready = !errors.name && !errors.code && !errors.vatCode && !Object.keys(errors.accounts).length
  const submit = () =>
    save.mutate(
      { id: company?.id ?? 'new', body: c },
      {
        onSuccess: (saved) => {
          toast.success(`${shortName(saved)}: збережено`)
          if (company) return
          passing.current = true
          navigate(`/system/companies/${saved.id}`, { replace: true })
        },
        onError: (x) => toast.error('Не вдалося зберегти', { description: x instanceof ApiError ? x.detail : undefined }),
      },
    )
  const text = (key: 'name' | 'address' | 'director', label: string, more?: React.ComponentProps<'input'>) => (
    <Field label={label}>
      <Input value={c[key]} aria-label={label} onChange={(x) => up({ [key]: x.target.value })} {...more} />
    </Field>
  )
  const digits = (key: 'code' | 'vatCode', label: string, max: number) => {
    const error = left.has(key) ? errors[key] : undefined
    return (
      <Field label={label} error={error}>
        <Input className="num" inputMode="numeric" maxLength={max} value={c[key]} aria-label={label} aria-invalid={error ? true : undefined} onBlur={leave(key)} onChange={(x) => up({ [key]: x.target.value.replace(/\D/g, '') })} />
      </Field>
    )
  }
  const year = now().getFullYear()
  const other = otherIncome(c, year)
  const savedOther = otherIncome(initial, year)
  return (
    <>
      <div className="flex min-h-9 items-center gap-2">
        <Button disabled={!dirty || !ready || save.isPending} onClick={submit}>
          {company ? 'Зберегти' : 'Додати'}
        </Button>
        <Button variant="outline" disabled={!dirty && Boolean(company)} onClick={() => (company ? (setC(initial), setLeft(new Set())) : navigate('/system/companies'))}>
          Скасувати
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] phone:grid-cols-1 items-start gap-[14px]">
          <div className="flex min-w-0 flex-col gap-[14px]">
            <NomCard title="Компанія">
              <Segmented<CompanyForm> ariaLabel="Форма" className="self-start" value={c.form} onChange={(form) => up({ form })} options={(['fop', 'tov'] as const).map((f) => ({ value: f, label: FORM_LABEL[f] }))} />
              {text('name', c.form === 'fop' ? 'Прізвище, імʼя, по батькові' : 'Назва', { autoFocus: !company })}
              {digits('code', codeLabel(c.form), c.form === 'fop' ? 10 : 8)}
              {text('address', c.form === 'fop' ? 'Адреса реєстрації' : 'Юридична адреса')}
              {c.form === 'tov' && text('director', 'Директор')}
              <label className="flex cursor-pointer items-center justify-between gap-3 pt-1 text-sm">
                Приймає готівку й картки
                <Switch checked={c.retail} onCheckedChange={(retail) => up({ retail })} />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
                За замовчуванням у замовленнях
                <Switch checked={c.isDefault} disabled={initial.isDefault} onCheckedChange={(isDefault) => up({ isDefault })} />
              </label>
            </NomCard>
            <NomCard title="Оподаткування">
              <Field label="Система оподаткування">
                <Select value={c.tax} onValueChange={(v) => up({ tax: v as TaxSystem })}>
                  <SelectTrigger className="w-full" aria-label="Система оподаткування">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {taxOptions(c.form).map((t) => (
                      <SelectItem key={t} value={t}>
                        {TAX_LABEL[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <label className="flex items-center justify-between gap-3 pt-1 text-sm">
                Платник ПДВ
                <Switch checked={c.vat} disabled={!canPayVat(c.tax)} onCheckedChange={(vat) => up({ vat })} />
              </label>
              {c.vat && digits('vatCode', 'ІПН платника ПДВ', 12)}
              <Field label={`Дохід поза системою за ${year}`}>
                <InputWithUnit unit="₴" inputMode="numeric" aria-label={`Дохід поза системою за ${year}`} value={other ? formatInt(other) : ''} onChange={(x) => up({ otherIncome: { year, amount: Number(x.target.value.replace(/\D/g, '').slice(0, 9)) } })} />
              </Field>
              {company && (
                <KV label={`Отримано за ${year}`} block>
                  <IncomeBar income={income - savedOther + other} limit={incomeLimit(c.tax, year)} />
                </KV>
              )}
            </NomCard>
          </div>
          <div className="flex min-w-0 flex-col gap-[14px]">
            <Accounts value={c.accounts} errors={errors.accounts} left={left} onLeave={leave} onChange={(accounts) => up({ accounts })} />
            <NomCard title="Каса й платіжні сервіси" bodyClassName="gap-0 p-0">
              {servicesOf(c).map((s) => (
                <Link key={s} to={modulePath(s === 'prro' ? 'kasa' : s)} className="flex h-11 items-center justify-between border-b px-4 text-sm text-foreground no-underline last:border-b-0 hover:bg-accent">
                  {SERVICE_LABEL[s]}
                  {money && s !== 'prro' && <ConnectionBadge c={money.connections[c.id]?.[s]} />}
                  {money && s === 'prro' && (
                    <span className="flex gap-1.5">
                      {branches.map((b) => (
                        <span key={b.id} title={b.name}>
                          <ConnectionBadge c={money.registers[registerKey({ companyId: c.id, branchId: b.id })]} />
                        </span>
                      ))}
                    </span>
                  )}
                </Link>
              ))}
            </NomCard>
          </div>
        </div>
      </div>
      <LeaveGuard dirty={dirty} passing={passing} name={c.name.trim() ? shortName(c) : 'Нова компанія'} />
    </>
  )
}

function Accounts({ value, errors, left, onLeave, onChange }: { value: CompanyAccount[]; errors: Record<string, string>; left: Set<string>; onLeave: (key: string) => () => void; onChange: (a: CompanyAccount[]) => void }) {
  const remove = (id: string) => {
    onChange(withMains(value.filter((a) => a.id !== id)))
  }
  const change = (id: string, p: Partial<CompanyAccount>) => onChange(withMains(value.map((a) => (a.id === id ? { ...a, ...p } : a))))
  return (
    <NomCard
      title="Рахунки"
      actions={
        <Button variant="ghost" size="sm" onClick={() => onChange(withMains([...value, { id: crypto.randomUUID(), iban: '', currency: 'UAH', isMain: false }]))}>
          <Plus />
          Додати
        </Button>
      }
    >
      {!value.length && <span className="text-[13px] text-muted-foreground">Немає</span>}
      <div className="flex flex-col gap-2.5 phone:gap-4">
        {value.map((a) => {
          const error = left.has(a.id) ? errors[a.id] : undefined
          const bank = bankOf(cleanIban(a.iban))
          return (
            <div key={a.id} className="flex items-start gap-2 phone:flex-wrap">
              <Field label={bank ? `IBAN · ${bank}` : 'IBAN'} error={error} className="min-w-0 flex-1 phone:basis-full">
                <Input className="mono" value={formatIban(a.iban)} placeholder="UA…" aria-label="IBAN" aria-invalid={error ? true : undefined} onBlur={onLeave(a.id)} onChange={(x) => change(a.id, { iban: cleanIban(x.target.value).slice(0, 29) })} />
              </Field>
              <Field label="Валюта" className="w-20 flex-none">
                <Select value={currencyOf(a)} onValueChange={(v) => change(a.id, { currency: v as Currency, isMain: false })}>
                  <SelectTrigger className="w-full" aria-label="Валюта">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {CURRENCY_SIGN[c]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {/* a group of its own: every currency has a main account */}
              <RadioGroup className="flex-none" value={a.isMain ? a.id : ''} onValueChange={() => onChange(value.map((x) => (currencyOf(x) === currencyOf(a) ? { ...x, isMain: x.id === a.id } : x)))}>
                <label className="mt-2 flex h-10 cursor-pointer items-center gap-2 px-2 text-[13px]">
                  <RadioGroupItem value={a.id} />
                  Основний
                </label>
              </RadioGroup>
              <Button variant="ghost" size="icon-lg" className="mt-2 phone:ml-auto" aria-label="Видалити рахунок" onClick={() => remove(a.id)}>
                <Trash2 />
              </Button>
            </div>
          )
        })}
      </div>
    </NomCard>
  )
}

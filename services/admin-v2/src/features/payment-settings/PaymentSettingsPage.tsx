import { Check, RefreshCw, Save, Undo2, Unplug } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { useOrganizations } from '@/components/order/requisites/api'
import { DateInput } from '@/components/shared/DateInput'
import { TimeInput } from '@/components/shared/TimeInput'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useBranchScope } from '@/features/branches/scope'
import { useMoneySettings, useMoneyWrites } from '@/features/money/api'
import { BANK_LABEL, CONNECTION_LABEL, isAcquiring, registerKey, SERVICE_LABEL, SERVICES, servicesOf } from '@/features/money/model'
import { attempt } from '@/features/money/form'
import { Card, ConnectionBadge, Note } from '@/features/money/parts'
import { Toggle } from '@/features/money/PayDialog'
import type { BankId, CompanyService, Connection, MoneyRules, ServiceId, Till } from '@/features/money/types'
import { SettingsTabs } from '@/features/system/SettingsTabs'

const OFF: Connection = { state: 'off', keyEnd: '', name: '', test: false, account: null, from: null, error: null }
const NAME_LABEL: Record<ServiceId, string> = { prro: 'Назва каси', liqpay: 'Публічний ключ', monopay: 'Назва', privat: 'Рахунок', mono: 'Рахунок' }
const KEY_LABEL: Record<ServiceId, string> = { prro: 'Токен каси', liqpay: 'Приватний ключ', monopay: 'Токен', privat: 'Токен', mono: 'Токен' }

type Connections = Partial<Record<CompanyService, Connection>>
const BANKS: BankId[] = ['privat', 'mono']
const accountName = (all: Connections | undefined, bank: BankId | null) => (bank ? `${BANK_LABEL[bank]} ${all?.[bank]?.name ?? ''}`.trim() : 'Рахунок не вибрано')

/** «Налаштування» → «Каса і банк» (/system/settings/payments, Cash-Set, Cash-Set-Prro, Cash-Set-Bank) */
export function PaymentSettingsPage() {
  const orgs = useOrganizations().data
  const settings = useMoneySettings().data
  const { branches, multi } = useBranchScope()
  const writes = useMoneyWrites()
  const [draft, setDraft] = useState<Partial<MoneyRules>>({})
  const [edit, setEdit] = useState<{ till: Till; title: string; service: ServiceId; saved: Connection } | null>(null)
  const [busy, setBusy] = useState(false)
  const rules = settings && { ...settings.rules, ...draft }
  const dirty = Boolean(settings && Object.entries(draft).some(([k, v]) => settings.rules[k as keyof MoneyRules] !== v))
  const up = (p: Partial<MoneyRules>) => setDraft((d) => ({ ...d, ...p }))
  const save = async () => {
    setBusy(true)
    await attempt('Не збережено')(writes.saveRules(rules!), () => {
      setDraft({})
      toast.success('Збережено')
    })
    setBusy(false)
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <SettingsTabs value="payments" />
      <div className="flex flex-none items-center gap-2">
        <Button disabled={!dirty || busy} onClick={() => void save()}>
          <Save />
          Зберегти
        </Button>
        <Button variant="outline" disabled={!dirty || busy} onClick={() => setDraft({})}>
          <Undo2 />
          Скасувати
        </Button>
      </div>
      {!settings || !orgs || !rules ? (
        <Skeleton className="h-64 rounded-lg" />
      ) : (
        <>
          <Card title="Підключення" className="overflow-hidden">
            <table className="tbl num w-full table-fixed border-collapse text-sm">
              <thead>
                <tr className="[&>th]:h-9 [&>th]:border-b [&>th]:px-3 [&>th]:text-left [&>th]:text-xs [&>th]:font-medium [&>th]:whitespace-nowrap [&>th]:text-muted-foreground [&>th:first-child]:pl-4">
                  <th>Компанія</th>
                  {SERVICES.map((s) => (
                    <th key={s}>{SERVICE_LABEL[s]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {orgs.map((o) => (
                  <tr key={o.id} className="[&:last-child>td]:border-b-0 [&>td]:border-b [&>td]:p-1">
                    <td className="truncate font-medium pl-4!">{o.name}</td>
                    {SERVICES.map((s) => {
                      if (!servicesOf(o).includes(s)) return <td key={s} className="px-3! text-muted-foreground">—</td>
                      // every branch has a cash register of its own
                      const cells = s === 'prro' ? branches.map((b) => ({ branchId: b.id, branch: multi ? b.name : '', c: settings.registers[registerKey({ companyId: o.id, branchId: b.id })] })) : [{ branchId: '', branch: '', c: settings.connections[o.id]?.[s] }]
                      return (
                        <td key={s}>
                          {cells.map(({ branchId, branch, c }) => (
                          <button
                            key={branchId}
                            type="button"
                            aria-label={`${[SERVICE_LABEL[s], o.name, branch].filter(Boolean).join(', ')}: ${CONNECTION_LABEL[c?.state ?? 'off']}`}
                            onClick={() => setEdit({ till: { companyId: o.id, branchId }, title: [SERVICE_LABEL[s], o.name, branch].filter(Boolean).join(' · '), service: s, saved: c ?? OFF })}
                            className="flex min-h-12 w-full cursor-pointer flex-col items-start justify-center gap-0.5 rounded-md border-none bg-transparent px-2 text-left outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
                          >
                            <ConnectionBadge c={c} />
                            {(branch || (c && c.state !== 'off')) && <span className="max-w-full truncate text-xs leading-4 text-muted-foreground">{[branch, c && c.state !== 'off' && (isAcquiring(s) ? accountName(settings.connections[o.id], c.account) : c.name)].filter(Boolean).join(' · ')}</span>}
                          </button>
                          ))}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <div className="grid flex-none grid-cols-2 phone:grid-cols-1 items-start gap-4">
            <Card title="Чеки">
              <div className="flex flex-col gap-4 p-4">
                <Toggle label="Фіскалізувати після оплати LiqPay" on={rules.receiptAfterLiqpay} onChange={(v) => up({ receiptAfterLiqpay: v })} />
                <Toggle label="Фіскалізувати після оплати Monopay" on={rules.receiptAfterMonopay} onChange={(v) => up({ receiptAfterMonopay: v })} />
                <Toggle label="Надсилати чек клієнту" on={rules.sendReceipt} onChange={(v) => up({ sendReceipt: v })} />
                <Toggle label="Закривати зміну щодня" on={rules.closeShift} onChange={(v) => up({ closeShift: v })} />
                <Field label="Час закриття зміни">
                  <TimeInput aria-label="Час закриття зміни" disabled={!rules.closeShift} value={rules.closeAt} onChange={(v) => up({ closeAt: v })} />
                </Field>
              </div>
            </Card>
            <Card title="Банк">
              <div className="flex flex-col gap-4 p-4">
                <Toggle label="Розносити за номером замовлення" on={rules.allocateByNumber} onChange={(v) => up({ allocateByNumber: v })} />
                <Toggle label="Сповіщати про нерозпізнані оплати" on={rules.notifyUnknown} onChange={(v) => up({ notifyUnknown: v })} />
                <Field label="Оновлювати виписку ПриватБанку кожні">
                  <InputWithUnit unit="хв" inputMode="numeric" aria-label="Оновлювати виписку ПриватБанку кожні" value={rules.pollMinutes || ''} onChange={(e) => up({ pollMinutes: Number(e.target.value.replace(/\D/g, '').slice(0, 2)) })} />
                </Field>
              </div>
            </Card>
          </div>
        </>
      )}
      {edit && settings && <ConnectionDialog {...edit} all={settings.connections[edit.till.companyId]} onClose={() => setEdit(null)} />}
    </div>
  )
}

function ConnectionDialog({ till, title, service, saved, all, onClose }: { till: Till; title: string; service: ServiceId; saved: Connection; all: Connections | undefined; onClose: () => void }) {
  const writes = useMoneyWrites()
  const acquiring = isAcquiring(service)
  const accounts = BANKS.filter((b) => all?.[b] && all[b].state !== 'off')
  const bank = service === 'privat' || service === 'mono'
  const on = saved.state !== 'off'
  const [key, setKey] = useState('')
  const [name, setName] = useState(saved.name)
  const [test, setTest] = useState(saved.test)
  const [from, setFrom] = useState(saved.from)
  const [account, setAccount] = useState(saved.account)
  const [busy, setBusy] = useState(false)
  const [checked, setChecked] = useState<{ ok: boolean; text: string } | null>(saved.error ? { ok: false, text: `${saved.error.text}${saved.error.code ? `. Код ${saved.error.code}` : ''}` } : null)
  const body = { key: key.trim(), name, test, from: bank ? from : null, account: acquiring ? account : null }
  const ready = (on || body.key) && (acquiring ? account : name.trim()) && (!bank || from)
  const act = async <T,>(title: string, p: Promise<T>, done: (r: T) => void) => {
    setBusy(true)
    await attempt(title)(p, done)
    setBusy(false)
  }
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent style={{ maxWidth: 520 }} aria-describedby="">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {/* the saved key never comes back: only its end is shown */}
        <Field label={KEY_LABEL[service]}>
          <Input type="password" autoComplete="off" aria-label={KEY_LABEL[service]} placeholder={saved.keyEnd ? `••••••••••••${saved.keyEnd}` : undefined} value={key} onChange={(e) => (setKey(e.target.value), setChecked(null))} />
        </Field>
        {service !== 'monopay' && (
          <Field label={NAME_LABEL[service]}>
            <Input aria-label={NAME_LABEL[service]} value={name} onChange={(e) => (setName(e.target.value), setChecked(null))} />
          </Field>
        )}
        {acquiring &&
          (accounts.length ? (
            <Field label="Рахунок для виплат">
              <Select value={account ?? ''} onValueChange={(v) => setAccount(v as BankId)}>
                <SelectTrigger className="w-full" aria-label="Рахунок для виплат">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((b) => (
                    <SelectItem key={b} value={b}>
                      {accountName(all, b)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : (
            <Note tone="warn">Спершу підключіть виписку банку</Note>
          ))}
        {bank ? (
          <Field label="Завантажувати операції з">
            <DateInput ariaLabel="Завантажувати операції з" value={from} onChange={setFrom} />
          </Field>
        ) : (
          <Toggle label={service === 'prro' ? 'Тестова каса' : 'Тестовий режим'} on={test} onChange={setTest} />
        )}
        {checked && <Note tone={checked.ok ? 'ok' : 'bad'}>{checked.text}</Note>}
        <DialogFooter>
          {on ? (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void act('Не відключено', writes.disconnect(till, service), () => {
                  toast.success(`${SERVICE_LABEL[service]} відключено`)
                  onClose()
                })
              }
            >
              <Unplug />
              Відключити
            </Button>
          ) : (
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              Скасувати
            </Button>
          )}
          <Button variant="outline" disabled={busy || !ready} onClick={() => void act('Не перевірено', writes.checkConnection(till, service, body), setChecked)}>
            <RefreshCw />
            Перевірити
          </Button>
          <Button
            disabled={busy || !ready}
            onClick={() =>
              void act('Не підключено', writes.connect(till, service, body), () => {
                toast.success(`${SERVICE_LABEL[service]} підключено`)
                onClose()
              })
            }
          >
            <Check />
            {on ? 'Зберегти' : 'Підключити'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

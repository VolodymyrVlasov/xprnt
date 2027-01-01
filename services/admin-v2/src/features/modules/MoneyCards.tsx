import { Check, RefreshCw, Unplug } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { useOrganizations } from '@/components/order/requisites/api'
import { DateInput } from '@/components/shared/DateInput'
import { TimeInput } from '@/components/shared/TimeInput'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { CURRENCY_SIGN, formatIban } from '@/features/companies/model'
import type { Organization } from '@/features/companies/types'
import { useBranchScope } from '@/features/branches/scope'
import { attempt } from '@/features/money/form'
import { useMoneySettings, useMoneyWrites } from '@/features/money/api'
import { BANK_LABEL, CONNECTION_LABEL, isAcquiring, registerKey, SERVICE_LABEL, servicesOf } from '@/features/money/model'
import { Card, ConnectionBadge, Note } from '@/features/money/parts'
import { Toggle } from '@/features/money/PayDialog'
import type { BankId, BankLink, CompanyService, Connection, MoneyRules, ServiceId, Till } from '@/features/money/types'
import { useDraft } from '@/features/settings/useDraft'

import { ModuleBar } from './ModuleBar'
import { cellButton, headRow } from './table'

const OFF: Connection = { state: 'off', keyEnd: '', name: '', test: false, account: null, from: null, error: null }
const NAME_LABEL: Record<ServiceId, string> = { prro: 'Назва каси', liqpay: 'Публічний ключ', monopay: 'Назва', privat: 'Рахунок', mono: 'Рахунок' }
const KEY_LABEL: Record<ServiceId, string> = { prro: 'Токен каси', liqpay: 'Приватний ключ', monopay: 'Токен', privat: 'Токен', mono: 'Токен' }

type Connections = Partial<Record<CompanyService, Connection>>
const BANKS: BankId[] = ['privat', 'mono']
const accountName = (all: Connections | undefined, bank: BankId | null) => (bank ? `${BANK_LABEL[bank]} ${all?.[bank]?.name ?? ''}`.trim() : 'Рахунок не вибрано')

/** «Підключення» of a money service (Mod-List, Mod-Off): a key per company, for the cash register — per branch too */
export function MoneyConnections({ service }: { service: ServiceId }) {
  const orgs = useOrganizations().data
  const settings = useMoneySettings().data
  const { branches, multi } = useBranchScope()
  const [edit, setEdit] = useState<{ till: Till; title: string; saved: Connection } | null>(null)
  if (!settings || !orgs) return <Skeleton className="h-52 rounded-lg" />
  const acquiring = isAcquiring(service)
  const rows = orgs.flatMap((o): { o: Organization; branchId: string; branch: string; c: Connection | null }[] => {
    if (!servicesOf(o).includes(service)) return [{ o, branchId: '', branch: '', c: null }]
    // every branch has a cash register of its own
    if (service === 'prro') return branches.map((b) => ({ o, branchId: b.id, branch: multi ? b.name : '', c: settings.registers[registerKey({ companyId: o.id, branchId: b.id })] ?? OFF }))
    return [{ o, branchId: '', branch: '', c: settings.connections[o.id]?.[service] ?? OFF }]
  })
  return (
    <Card title="Підключення" className="overflow-hidden">
      <table className="tbl num w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className={headRow}>
            <th>Компанія</th>
            <th>Стан</th>
            <th>{acquiring ? 'Рахунок для виплат' : service === 'prro' ? 'Каса' : 'Рахунок'}</th>
            <th className="w-[110px] phone:hidden">{acquiring ? 'Ключ' : 'Токен'}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ o, branchId, branch, c }) => {
            const live = c && c.state !== 'off'
            const title = [SERVICE_LABEL[service], o.name, branch].filter(Boolean).join(' · ')
            return (
              <tr key={o.id + branchId} className="[&:last-child>td]:border-b-0 [&>td]:h-13 [&>td]:border-b [&>td]:px-3">
                <td className="pl-4!">
                  <span className="block truncate font-medium">{o.name}</span>
                  {branch && <span className="block truncate text-xs leading-4 text-muted-foreground">{branch}</span>}
                </td>
                <td className="p-1!">
                  {c ? (
                    <button type="button" aria-label={`${title}: ${CONNECTION_LABEL[c.state]}`} onClick={() => setEdit({ till: { companyId: o.id, branchId }, title, saved: c })} className={cellButton}>
                      <ConnectionBadge c={c} />
                    </button>
                  ) : (
                    <span className="px-2 text-muted-foreground">—</span>
                  )}
                </td>
                <td className="truncate">{live ? (acquiring ? accountName(settings.connections[o.id], c.account) : c.name) : '—'}</td>
                <td className="text-muted-foreground phone:hidden">{live ? `…${c.keyEnd}` : '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {edit && <ConnectionDialog {...edit} service={service} all={settings.connections[edit.till.companyId]} onClose={() => setEdit(null)} />}
    </Card>
  )
}

function useRules() {
  const d = useDraft<MoneyRules>(useMoneySettings().data?.rules)
  const { saveRules } = useMoneyWrites()
  return { rules: d.value, up: (p: Partial<MoneyRules>) => d.up((r) => ({ ...r, ...p })), bar: { dirty: d.dirty, save: () => saveRules(d.value!), reset: d.reset } }
}

/** Вчасно.Каса → «Чеки» */
export function ReceiptRules() {
  const { rules, up, bar } = useRules()
  return (
    <>
      <ModuleBar name="Вчасно.Каса" {...bar} />
      {rules && (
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
      )}
    </>
  )
}

/** a bank statement → «Банк»; the rules are common for both banks */
export function StatementRules({ bank }: { bank: BankId }) {
  const { rules, up, bar } = useRules()
  return (
    <>
      <ModuleBar name={SERVICE_LABEL[bank]} {...bar} />
      {rules && (
        <Card title="Банк">
          <div className="flex flex-col gap-4 p-4">
            <Toggle label="Розносити за номером замовлення" on={rules.allocateByNumber} onChange={(v) => up({ allocateByNumber: v })} />
            <Toggle label="Сповіщати про нерозпізнані оплати" on={rules.notifyUnknown} onChange={(v) => up({ notifyUnknown: v })} />
            {bank === 'privat' && (
              <Field label="Оновлювати виписку кожні">
                <InputWithUnit unit="хв" inputMode="numeric" aria-label="Оновлювати виписку кожні" value={rules.pollMinutes || ''} onChange={(e) => up({ pollMinutes: Number(e.target.value.replace(/\D/g, '').slice(0, 2)) })} />
              </Field>
            )}
          </div>
        </Card>
      )}
    </>
  )
}

/** the accounts of the bank: each on its own or all of them */
function AccountsChoice({ list, value, onChange }: { list: BankLink[]; value: string[]; onChange: (v: string[]) => void }) {
  const all = list.every((a) => value.includes(a.id))
  const row = 'flex min-h-10 cursor-pointer items-center gap-3 border-t px-3 py-1.5 text-sm first:border-t-0'
  return (
    <div role="group" aria-label="Рахунки" className="max-h-60 overflow-auto rounded-lg border">
      <label className={row}>
        <Checkbox checked={all ? true : value.length ? 'indeterminate' : false} onCheckedChange={() => onChange(all ? [] : list.map((a) => a.id))} />
        Усі рахунки
      </label>
      {list.map((a) => (
        <label key={a.id} className={row}>
          <Checkbox checked={value.includes(a.id)} onCheckedChange={(v) => onChange(v === true ? [...value, a.id] : value.filter((x) => x !== a.id))} />
          <span className="mono min-w-0 flex-1 break-all">{formatIban(a.iban)}</span>
          <span className="flex-none text-muted-foreground">{CURRENCY_SIGN[a.currency]}</span>
        </label>
      ))}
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
  /** a bank: what the token opens and what is chosen of it */
  const [listed, setListed] = useState<BankLink[]>(saved.accounts ?? [])
  const [chosen, setChosen] = useState<string[]>(() => (saved.accounts ?? []).map((a) => a.id))
  const [test, setTest] = useState(saved.test)
  const [from, setFrom] = useState(saved.from)
  const [account, setAccount] = useState(saved.account)
  const [busy, setBusy] = useState(false)
  const [checked, setChecked] = useState<{ ok: boolean; text: string } | null>(saved.error ? { ok: false, text: `${saved.error.text}${saved.error.code ? `. Код ${saved.error.code}` : ''}` } : null)
  const body = { key: key.trim(), name, test, from: bank ? from : null, account: acquiring ? account : null, ...(bank && { accounts: chosen }) }
  const ready = (on || body.key) && (acquiring ? account : bank ? chosen.length : name.trim()) && (!bank || from)
  const act = async <T,>(title: string, p: Promise<T>, done: (r: T) => void) => {
    setBusy(true)
    await attempt(title)(p, done)
    setBusy(false)
  }
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent style={{ maxWidth: 520 }} className="max-h-[calc(100dvh-2rem)] overflow-auto" aria-describedby="">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {/* the saved key never comes back: only its end is shown */}
        <Field label={KEY_LABEL[service]}>
          <Input type="password" autoComplete="off" aria-label={KEY_LABEL[service]} placeholder={saved.keyEnd ? `••••••••••••${saved.keyEnd}` : undefined} value={key} onChange={(e) => (setKey(e.target.value), setChecked(null))} />
        </Field>
        {bank ? (
          <>
            <Button
              variant="outline"
              disabled={busy || !(on || body.key)}
              onClick={() =>
                void act('Рахунки не отримано', writes.listAccounts(till, service, body), (r) => {
                  setListed(r.accounts)
                  // the first time everything is chosen
                  setChosen((c) => (c.length ? c.filter((id) => r.accounts.some((a) => a.id === id)) : r.accounts.map((a) => a.id)))
                  setChecked(null)
                })
              }
            >
              <RefreshCw />
              {listed.length ? 'Оновити список рахунків' : 'Отримати рахунки з банку'}
            </Button>
            {listed.length > 0 && <AccountsChoice list={listed} value={chosen} onChange={(v) => (setChosen(v), setChecked(null))} />}
          </>
        ) : (
          service !== 'monopay' && (
            <Field label={NAME_LABEL[service]}>
              <Input aria-label={NAME_LABEL[service]} value={name} onChange={(e) => (setName(e.target.value), setChecked(null))} />
            </Field>
          )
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

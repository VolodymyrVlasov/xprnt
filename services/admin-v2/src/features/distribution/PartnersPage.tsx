import { CircleAlert, Plus, Save, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { attempt } from '@/features/money/form'
import { Note } from '@/features/money/parts'
import { NomCard } from '@/features/nomenclature/parts'
import { Pick } from '@/features/settings/Pick'
import { useDraft } from '@/features/settings/useDraft'

import { useFinanceChats, useFinanceWrites, useSetup } from './api'
import { ACCOUNT_LABEL, kindOf, ofKind, options, PAYEE_LABEL } from './model'
import { AdminOnly, FinanceTabs, PickOrNone, SumInput } from './parts'
import type { FinanceSetup, Partner } from './types'

export const PartnersPage = () => (
  <AdminOnly>
    <Setup />
  </AdminOnly>
)

const shares = (s: FinanceSetup) => s.partners.reduce((n, p) => n + Math.round(p.share * 100), 0) / 100
function wrong(s: FinanceSetup): string | null {
  if (s.partners.some((p) => !p.name.trim() || p.accounts.some((a) => !a.name.trim()))) return 'Вкажіть назви партнерів і рахунків'
  if (s.partners.length && shares(s) !== 100) return `Частки партнерів мають давати 100 %, зараз ${shares(s).toLocaleString('uk-UA')} %`
  if (s.payees.some((p) => !p.name.trim())) return 'Вкажіть назви отримувачів'
  return s.step >= 1 ? null : 'Крок заокруглення має бути не менше 1 ₴'
}

/** «Фінанси» → «Партнери й рахунки»: everything a new distribution starts from */
function Setup() {
  const q = useSetup()
  const chats = useFinanceChats().data
  const writes = useFinanceWrites()
  const form = useDraft<FinanceSetup>(q.data)
  const [busy, setBusy] = useState(false)
  const passing = useRef(false)
  const s = form.value
  if (q.isError)
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Не вдалося завантажити партнерів" />
      </section>
    )
  if (!s) return <Skeleton className="h-[480px] rounded-lg" />
  const up = (p: Partial<FinanceSetup>) => form.up((v) => ({ ...v, ...p }))
  const partner = (id: string, p: Partial<Partner>) => form.up((v) => ({ ...v, partners: v.partners.map((x) => (x.id === id ? { ...x, ...p } : x)) }))
  const error = wrong(s)
  const save = async () => {
    setBusy(true)
    await attempt('Не збережено')(writes.setup(s), () => (form.reset(), toast.success('Збережено')))
    setBusy(false)
  }
  const names = s.partners.map((p) => ({ value: p.id, label: p.name || '—' }))
  return (
    <>
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        <Button disabled={!form.dirty || Boolean(error) || busy} onClick={() => void save()}>
          <Save />
          Зберегти
        </Button>
        <Button variant="outline" disabled={!form.dirty} onClick={form.reset}>
          Скасувати
        </Button>
        <FinanceTabs value="partners" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start gap-[14px] phone:grid-cols-1">
          <div className="flex min-w-0 flex-col gap-[14px]">
            {form.dirty && error && <Note tone="bad">{error}</Note>}
            {s.partners.map((p) => (
              <NomCard
                key={p.id}
                title={p.name || 'Новий партнер'}
                actions={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="-mr-2"
                    aria-label={`Видалити партнера ${p.name}`}
                    title="Видалити партнера"
                    onClick={() => up({ partners: s.partners.filter((x) => x.id !== p.id), payees: s.payees.map((x) => (x.payerId === p.id ? { ...x, payerId: null } : x)), defaultPayerId: s.defaultPayerId === p.id ? null : s.defaultPayerId })}
                  >
                    <Trash2 />
                  </Button>
                }
              >
                <div className="grid grid-cols-[minmax(0,1fr)_140px] gap-3">
                  <Field label="Назва">
                    <Input aria-label="Назва партнера" maxLength={120} autoFocus={!p.name} value={p.name} onChange={(e) => partner(p.id, { name: e.target.value })} />
                  </Field>
                  <Field label="Частка">
                    <SumInput label="Частка" unit="%" value={p.share} onChange={(n) => partner(p.id, { share: Math.min(n ?? 0, 100) })} />
                  </Field>
                </div>
                {p.accounts.map((a) => (
                  <div key={a.id} className="grid grid-cols-[minmax(0,1fr)_160px_40px] items-end gap-3 phone:grid-cols-[minmax(0,1fr)_132px_40px] phone:gap-2">
                    <Field label="Рахунок">
                      <Input aria-label="Назва рахунку" maxLength={120} value={a.name} onChange={(e) => partner(p.id, { accounts: p.accounts.map((x) => (x.id === a.id ? { ...x, name: e.target.value } : x)) })} />
                    </Field>
                    <Pick label="Вид" value={kindOf(a)} options={options(ACCOUNT_LABEL)} onPick={(k) => partner(p.id, { accounts: p.accounts.map((x) => (x.id === a.id ? { ...x, ...ofKind(k) } : x)) })} />
                    <Button variant="ghost" size="icon-lg" aria-label={`Видалити рахунок ${a.name}`} title="Видалити рахунок" onClick={() => partner(p.id, { accounts: p.accounts.filter((x) => x.id !== a.id) })}>
                      <Trash2 />
                    </Button>
                  </div>
                ))}
                <Button variant="ghost" size="sm" className="self-start" onClick={() => partner(p.id, { accounts: [...p.accounts, { id: crypto.randomUUID(), name: '', ...ofKind('usual') }] })}>
                  <Plus />
                  Додати рахунок
                </Button>
              </NomCard>
            ))}
            <Button variant="outline" className="self-start" disabled={s.partners.length >= 10} onClick={() => up({ partners: [...s.partners, { id: crypto.randomUUID(), name: '', share: Math.max(0, 100 - shares(s)), accounts: [] }] })}>
              <Plus />
              Додати партнера
            </Button>
          </div>
          <div className="flex min-w-0 flex-col gap-[14px]">
            <NomCard title="Розрахунок">
              <Field label="Крок заокруглення виплат">
                <SumInput label="Крок заокруглення виплат" value={s.step || null} onChange={(n) => up({ step: n ?? 0 })} />
              </Field>
              <PickOrNone label="Хто платить, якщо не вказано" value={s.defaultPayerId} options={names} onPick={(defaultPayerId) => up({ defaultPayerId })} />
              <PickOrNone label="Чат Telegram" none={chats?.groups.length ? 'Не вибрано' : 'Бота ще немає в жодній групі'} value={s.chatId || null} options={[...(chats?.groups ?? []).map((g) => ({ value: g.id, label: g.name || g.id })), ...(s.chatId && chats && !chats.groups.some((g) => g.id === s.chatId) ? [{ value: s.chatId, label: `Чат ${s.chatId}` }] : [])]} onPick={(id) => up({ chatId: id ?? '' })} />
            </NomCard>
            <NomCard
              title="Отримувачі"
              actions={
                <Button variant="ghost" size="sm" className="-mr-2" onClick={() => up({ payees: [...s.payees, { id: crypto.randomUUID(), name: '', type: 'employee', payerId: null }] })}>
                  <Plus />
                  Додати
                </Button>
              }
            >
              {!s.payees.length && <span className="text-[13px] text-muted-foreground">Немає</span>}
              {s.payees.map((p) => {
                const set = (x: Partial<typeof p>) => up({ payees: s.payees.map((y) => (y.id === p.id ? { ...y, ...x } : y)) })
                return (
                  <div key={p.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_40px] items-end gap-x-3 gap-y-1 border-b pb-3 last:border-b-0 last:pb-0">
                    <Field label="Назва" className="col-span-2">
                      <Input aria-label="Назва отримувача" maxLength={120} value={p.name} onChange={(e) => set({ name: e.target.value })} />
                    </Field>
                    <Button variant="ghost" size="icon-lg" aria-label={`Видалити отримувача ${p.name}`} title="Видалити отримувача" onClick={() => up({ payees: s.payees.filter((x) => x.id !== p.id) })}>
                      <Trash2 />
                    </Button>
                    <Pick label="Вид" value={p.type} options={options(PAYEE_LABEL)} onPick={(type) => set({ type })} />
                    <PickOrNone label="Хто платить" value={p.payerId} options={names} onPick={(payerId) => set({ payerId })} />
                  </div>
                )
              })}
            </NomCard>
          </div>
        </div>
      </div>
      <LeaveGuard dirty={form.dirty} passing={passing} name="Партнери й рахунки" />
    </>
  )
}

import { Check, CircleAlert, HandCoins, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { FormDialog } from '@/components/shared/FormDialog'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { SwitchRow } from '@/features/contracts/parts'
import { attempt, useOne } from '@/features/money/form'
import { type Column, JournalTable, Two } from '@/features/money/parts'
import { Pick } from '@/features/settings/Pick'
import { now } from '@/lib/clock'
import { formatDate, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useFinanceWrites, useObligations, useSetup } from './api'
import { CATEGORY_LABEL, dueAfter, options, PERIOD_LABEL, standing, sumText, ymd } from './model'
import { AdminOnly, CountInput, FinanceTabs, PayFields, SumInput } from './parts'
import type { FinanceSetup, Obligation, ObligationInput } from './types'

type Col = 'title' | 'amount' | 'period' | 'next' | 'left' | 'payer' | 'rules'
const date = (s: string) => formatDate(`${s}T00:00:00`)

/** «лишилось 46 000 ₴ з 50 000 ₴», «сплачено 5 з 24» */
function progress(o: Obligation): string {
  const at = standing(o)
  if (!at) return 'Виконано'
  const l = at.loan
  if (!l) return '—'
  const parts = [l.remaining !== null && l.principal !== null && `${o.goal.kind === 'save' ? 'ще' : 'лишилось'} ${sumText(l.remaining)} з ${sumText(l.principal)}`, l.total !== null && `${o.goal.kind === 'save' ? 'внесено' : 'сплачено'} ${l.n - 1} з ${l.total}`]
  return parts.filter(Boolean).join(' · ') || '—'
}
function next(o: Obligation): string {
  if (!o.active) return 'призупинено'
  const due = standing(o) ? (o.period === 'once' ? o.start : dueAfter(o, o.last?.due ?? null)) : null
  return due ? date(due) : '—'
}

const columns = (setup: FinanceSetup | undefined): Column<Obligation, Col>[] => [
  { id: 'title', label: 'Назва', m: 'm-l1', cell: (o) => <Two a={o.title} b={[CATEGORY_LABEL[o.category], setup?.payees.find((p) => p.id === o.payeeId)?.name].filter(Boolean).join(' · ')} /> },
  { id: 'amount', label: 'Платіж', m: 'm-r1', width: 120, right: true, cell: (o) => sumText(o.amount) },
  { id: 'period', label: 'Періодичність', m: 'm-l2', width: 140, cell: (o) => PERIOD_LABEL[o.period] },
  { id: 'next', label: 'Наступний', m: 'm-r2', width: 120, cell: next },
  { id: 'left', label: 'Борг або ціль', m: 'm-w3', width: 260, cell: (o) => <span className={cn('block truncate', progress(o) === '—' && 'phone:hidden')} title={progress(o)}>{progress(o)}</span> },
  { id: 'payer', label: 'Хто платить', width: 140, cell: (o) => <span className="block truncate">{setup?.partners.find((p) => p.id === o.payerId)?.name ?? '—'}</span> },
  { id: 'rules', label: 'Коли бракує коштів', width: 160, cell: (o) => (o.canSkip ? 'можна пропустити' : o.canReduce ? 'можна зменшити' : '—') },
]

export const ObligationsPage = () => (
  <AdminOnly>
    <List />
  </AdminOnly>
)

/** «Фінанси» → «Зобовʼязання»: what is paid regularly; new distributions take it on its day */
function List() {
  const q = useObligations()
  const setup = useSetup().data
  const rows = q.data ?? []
  const { row, select } = useOne(rows, 'fund-obligations')
  const [form, setForm] = useState<Obligation | 'new' | null>(null)
  const [removing, setRemoving] = useState<Obligation | null>(null)
  const writes = useFinanceWrites()
  return (
    <>
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        <Button size="main" disabled={!setup} onClick={() => setForm('new')}>
          <Plus />
          Нове зобовʼязання
        </Button>
        <FinanceTabs value="obligations" />
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Дії із зобовʼязанням">
          <Button variant="ghost" size="icon" aria-label="Змінити" title="Змінити" disabled={!row || !setup} onClick={() => setForm(row)}>
            <Pencil />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Видалити" title="Видалити" disabled={!row} onClick={() => setRemoving(row)}>
            <Trash2 />
          </Button>
        </div>
      </div>
      <JournalTable
        cols={columns(setup)}
        rows={rows}
        selected={row?.id ?? null}
        onSelect={select}
        onOpen={(o) => setup && setForm(o)}
        loading={q.isPending}
        more={{ can: false, run: () => undefined }}
        empty={{ icon: q.isError ? <CircleAlert /> : <HandCoins />, title: q.isError ? 'Не вдалося завантажити зобовʼязання' : 'Зобовʼязань ще немає' }}
      >
        <footer className="num flex h-12 flex-none items-center border-t px-4 text-[13px] text-muted-foreground">
          {rows.length} {plural(rows.length, ['зобовʼязання', 'зобовʼязання', 'зобовʼязань'])}
        </footer>
      </JournalTable>
      {form && setup && <ObligationDialog o={form === 'new' ? null : form} setup={setup} onClose={() => setForm(null)} />}
      {removing && (
        <FormDialog
          title={`Видалити «${removing.title}»?`}
          description="Збережені розрахунки не зміняться."
          width={440}
          onClose={() => setRemoving(null)}
          action={{ label: 'Видалити', icon: <Trash2 />, destructive: true, run: () => attempt('Не видалено')(writes.removeObligation(removing.id), () => (setRemoving(null), toast.success('Зобовʼязання видалено'))) }}
        />
      )}
    </>
  )
}

const blank = (): ObligationInput => ({
  title: '', category: 'other', payeeId: null, payerId: null, accountId: null, targetAccountId: null, amount: 0, period: 'week', start: ymd(now()),
  goal: { kind: 'none', sum: null, done: 0, count: null, made: 0 }, canSkip: false, canReduce: false, active: true, note: '',
})
const GOAL_LABEL = { none: 'Без обліку', debt: 'Борг', save: 'Ціль' }

function ObligationDialog({ o, setup, onClose }: { o: Obligation | null; setup: FinanceSetup; onClose: () => void }) {
  const writes = useFinanceWrites()
  const [id] = useState(() => o?.id ?? crypto.randomUUID())
  const [v, setV] = useState<ObligationInput>(() => {
    if (!o) return blank()
    const { id: _, last: __, ...input } = o
    return input
  })
  const up = (p: Partial<ObligationInput>) => setV((x) => ({ ...x, ...p }))
  const goal = (p: Partial<ObligationInput['goal']>) => setV((x) => ({ ...x, goal: { ...x.goal, ...p } }))
  const save = v.goal.kind === 'save'
  // what is paid is counted from the distributions, so the start can be changed only before the first one
  const counted = Boolean(o?.last?.loan)
  return (
    <FormDialog
      title={o ? 'Зобовʼязання' : 'Нове зобовʼязання'}
      onClose={onClose}
      action={{ label: o ? 'Зберегти' : 'Додати', icon: <Check />, disabled: !v.title.trim() || !v.amount, run: () => attempt('Не збережено')(writes.obligation(id, v), () => (onClose(), toast.success('Зобовʼязання збережено'))) }}
    >
      <div className="flex flex-col gap-3">
        <PayFields value={v} setup={setup} partners={setup.partners} amountLabel="Розмір платежу" onChange={up} />
        <div className="grid grid-cols-2 gap-3 phone:grid-cols-1">
          <Pick label="Періодичність" value={v.period} options={options(PERIOD_LABEL)} onPick={(period) => up({ period })} />
          <Field label="Перший платіж">
            <DateInput className="h-10" ariaLabel="Перший платіж" value={v.start} onChange={(start) => start && up({ start })} />
          </Field>
        </div>
        <Segmented ariaLabel="Борг або ціль" className="self-start" value={v.goal.kind} onChange={(kind) => goal(kind === 'none' ? { kind, sum: null, done: 0, count: null, made: 0 } : { kind })} options={options(GOAL_LABEL)} />
        {v.goal.kind !== 'none' && !counted && (
          <div className="grid grid-cols-2 gap-3">
            <Field label={save ? 'Цільова сума' : 'Сума боргу'}>
              <SumInput label={save ? 'Цільова сума' : 'Сума боргу'} value={v.goal.sum} onChange={(sum) => goal({ sum, ...(sum === null && { done: 0 }) })} />
            </Field>
            <Field label={save ? 'Уже відкладено' : 'Уже сплачено'}>
              <SumInput label={save ? 'Уже відкладено' : 'Уже сплачено'} invalid={v.goal.sum !== null && v.goal.done > v.goal.sum} value={v.goal.done || null} onChange={(done) => goal({ done: done ?? 0 })} />
            </Field>
            <CountInput label="Усього платежів" value={v.goal.count} onChange={(count) => goal({ count })} />
            <CountInput label="Зроблено платежів" value={v.goal.made || null} onChange={(made) => goal({ made: made ?? 0 })} />
          </div>
        )}
        {o && counted && <p className="num m-0 text-[13px]">{progress(o)}</p>}
        <SwitchRow label="Можна пропустити" checked={v.canSkip} onChange={(canSkip) => up({ canSkip })} />
        <SwitchRow label="Можна зменшити платіж" checked={v.canReduce} onChange={(canReduce) => up({ canReduce })} />
        <SwitchRow label="Додавати в нові розрахунки" checked={v.active} onChange={(active) => up({ active })} />
        <Field label="Примітка">
          <Input aria-label="Примітка" maxLength={1000} value={v.note} onChange={(e) => up({ note: e.target.value })} />
        </Field>
      </div>
    </FormDialog>
  )
}

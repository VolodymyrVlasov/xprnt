import { Check, ExternalLink, Plus, RefreshCw, SearchX, Split, Undo2, Landmark } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FilterPanel, FilterSection } from '@/components/shared/FilterPanel'
import { JournalFooter } from '@/components/shared/JournalFooter'
import { RailStack } from '@/components/shared/RightRail'
import { Button } from '@/components/ui/button'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useRole } from '@/features/auth/authStore'
import { Columns, Period } from '@/features/cash/CashPage'
import { parseAmount } from '@/features/merged/model'
import { type BankCol, type BankTab, useAccounts, useBankStore, useMoneyWrites, useNewCount, useOperations } from '@/features/money/api'
import { formatCurrency } from '@/features/companies/model'
import { BANK_LABEL, OPERATION_LABEL } from '@/features/money/model'
import { attempt, useOne } from '@/features/money/form'
import { By, CheckList, type Column, JournalTable, OperationBadge, Tabs, Two } from '@/features/money/parts'
import type { OperationRow, OperationState } from '@/features/money/types'
import { formatDate, formatInt, formatMoney } from '@/lib/format'

import { type BankAction, BankDialog, IncomeDialog } from './dialogs'

const time = (iso: string) => new Date(iso).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })
const TABS: Array<{ id: BankTab | 'accounts'; label: string }> = [
  { id: 'new', label: 'Нерозпізнані' },
  { id: 'in', label: 'Надходження' },
  { id: 'out', label: 'Списання' },
  { id: 'all', label: 'Усі' },
  { id: 'accounts', label: 'Рахунки' },
]
const EMPTY: Record<BankTab, string> = { new: 'Усі оплати рознесено', in: 'Надходжень ще немає', out: 'Списань ще немає', all: 'Операцій ще немає' }
const STATES: OperationState[] = ['new', 'done', 'over', 'payout', 'expense', 'refund']

/** the document of an operation, or what it is probably for with ✓ «that is right» */
function Order({ o, onConfirm }: { o: OperationRow; onConfirm: (o: OperationRow) => void }) {
  if (o.allocations.length) return <Two mono a={o.allocations.map((a) => a.number).join(', ')} b={o.left > 0 ? `зайві ${formatMoney(o.left)}` : undefined} />
  if (o.payout) return <Two a={`Оплат: ${o.payout.count}`} b={`комісія ${formatMoney(o.payout.fee)}`} />
  if (!o.hint) return '—'
  return (
    <span className="flex items-center gap-2">
      <span className="min-w-0 flex-1 text-muted-foreground">
        <Two mono a={o.hint.number} b={o.hint.why} />
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Рознести на ${o.hint.number}`}
        title={`Рознести на ${o.hint.number}`}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          onConfirm(o)
        }}
      >
        <Check />
      </Button>
    </span>
  )
}

/** money in a currency: what has come, under it the hryvnia equivalent */
const Sum = ({ o }: { o: OperationRow }) =>
  o.currency && o.currency !== 'UAH' && o.foreignAmount != null ? <Two a={formatCurrency(o.foreignAmount, o.currency)} b={formatMoney(o.amount)} /> : formatMoney(o.amount)

const columns = (onConfirm: (o: OperationRow) => void): Column<OperationRow, BankCol>[] => [
  { id: 'at', label: 'Дата', m: 'm-l2 m-one', width: 112, cell: (o) => <Two a={formatDate(o.at)} b={time(o.at)} /> },
  { id: 'company', label: 'Компанія · рахунок', width: 196, cell: (o) => <Two a={o.companyName} b={`${BANK_LABEL[o.bank]} ${o.account}`} /> },
  { id: 'party', label: 'Контрагент · призначення', m: 'm-l1', cell: (o) => <Two a={<span title={o.party}>{o.party}</span>} b={<span title={o.purpose}>{o.purpose}</span>} /> },
  { id: 'document', label: '№ документа', width: 120, cell: (o) => o.documentNo },
  { id: 'code', label: 'Код платника', width: 120, cell: (o) => o.partyCode ?? '—' },
  { id: 'amount', label: 'Сума', m: 'm-r1', width: 128, right: true, cell: (o) => <Sum o={o} /> },
  { id: 'order', label: 'Замовлення', m: 'm-r2', width: 204, cell: (o) => <Order o={o} onConfirm={onConfirm} /> },
  {
    id: 'state',
    label: 'Стан · провів',
    width: 144,
    cell: (o) => {
      const p = o.allocations[0]?.posting ?? o.manual
      return (
        <>
          <OperationBadge state={o.state} />
          {p && <By p={p} />}
        </>
      )
    },
  },
]

/** tabs of the section; «Рахунки» is a page of its own, for the admin only */
export function BankTabs({ value }: { value: BankTab | 'accounts' }) {
  const navigate = useNavigate()
  const setTab = useBankStore((s) => s.setTab)
  const fresh = useNewCount()
  const isAdmin = useRole() === 'admin'
  return (
    <Tabs
      label="Банк"
      value={value}
      onChange={(v) => {
        if (v === 'accounts') return void navigate('/bank/accounts')
        setTab(v)
        if (value === 'accounts') void navigate('/bank')
      }}
      items={TABS.filter((t) => isAdmin || t.id !== 'accounts').map((t) => (t.id === 'new' ? { ...t, count: fresh } : t))}
    />
  )
}

/** «Банк» (/bank, Bank-List, Bank-List-All, Bank-List-Filters) */
export function BankPage() {
  const navigate = useNavigate()
  const store = useBankStore()
  const { tab, filters: f, hidden } = store
  const writes = useMoneyWrites()
  const accounts = useAccounts().data ?? []
  const q = useOperations(tab, f, parseAmount(f.min), parseAmount(f.max))
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data])
  const total = q.data?.pages[0].total ?? 0
  const { row, select } = useOne(rows, tab)
  const [panel, setPanel] = useState(false)
  const [entering, setEntering] = useState(false)
  const [action, setAction] = useState<BankAction | null>(null)
  const [syncing, setSyncing] = useState(false)
  // ✓ posts at once when the sums are the same; otherwise the person sees the sums first
  const confirm = (o: OperationRow) => {
    select(o.id)
    if (o.hint!.due !== o.left) return setAction('allocate')
    void attempt('Оплату не рознесено')(writes.allocate(o.id, [{ id: o.hint!.id, amount: o.left }]), () => toast.success(`Рознесено ${formatMoney(o.left)}`, { description: o.hint!.number }))
  }
  const all = columns(confirm)
  const active = [f.q, f.from || f.to, f.accounts, f.states, f.min || f.max, f.by].filter(Boolean).length
  const sync = async () => {
    setSyncing(true)
    await attempt('Виписку не оновлено')(writes.sync(), (r) =>
      toast.success(r.added || r.confirmed ? `Нових операцій: ${r.added}` : 'Нових операцій немає', { description: [r.allocated && `рознесено ${r.allocated}`, r.confirmed && `підтверджено внесених вручну ${r.confirmed}`].filter(Boolean).join(', ') || undefined }),
    )
    setSyncing(false)
  }
  const open = Boolean(row && row.kind === 'income' && row.left > 0)
  return (
    <>
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        <Button size="main" onClick={() => setEntering(true)}>
          <Plus />
          Внести надходження
        </Button>
        <BankTabs value={tab} />
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Дії з операцією">
          <Button variant="ghost" size="icon" aria-label="Відкрити" title="Відкрити" disabled={!row} onClick={() => navigate(`/bank/${row!.id}`)}>
            <ExternalLink />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Рознести" title="Рознести" disabled={!open} onClick={() => setAction(row!.state === 'over' ? 'over' : 'allocate')}>
            <Split />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Повернення платежу" title="Повернення платежу" disabled={!open} onClick={() => setAction('refund')}>
            <Undo2 />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Оновити виписку" title="Оновити виписку" disabled={syncing} onClick={() => void sync()}>
            <RefreshCw className={syncing ? 'animate-spin' : undefined} />
          </Button>
        </div>
      </div>

      <JournalTable
        cols={all.filter((c) => !hidden.includes(c.id))}
        rows={rows}
        selected={row?.id ?? null}
        onSelect={select}
        onOpen={(o) => navigate(`/bank/${o.id}`)}
        loading={!q.data}
        more={{ can: q.hasNextPage && !q.isFetchingNextPage, run: q.fetchNextPage }}
        empty={{
          icon: active ? <SearchX /> : <Landmark />,
          title: q.isError ? 'Не вдалося завантажити операції' : active ? 'Нічого не знайдено' : EMPTY[tab],
          action: active > 0 && (
            <Button variant="outline" onClick={store.reset}>
              <RefreshCw />
              Скинути фільтри
            </Button>
          ),
        }}
      >
        <JournalFooter total={total} forms={['операція', 'операції', 'операцій']} loading={!q.data} hasMore={Boolean(q.hasNextPage)} fetchingMore={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
      </JournalTable>

      <RailStack tabs={[{ label: 'Фільтри й налаштування', badge: active || undefined, onClick: () => setPanel(true) }]} />
      <FilterPanel context="Банк" open={panel} onOpenChange={setPanel} defaultSection="account" onReset={store.reset} showLabel={`Показати ${formatInt(total)}`}>
        <Period from={f.from} to={f.to} onChange={store.setFilters} />
        <FilterSection value="search" title="Пошук" summary={f.q || 'Платник, призначення, сума'} changed={Boolean(f.q)}>
          <Field label="Платник, призначення, сума">
            <Input value={f.q} aria-label="Платник, призначення, сума" onChange={(e) => store.setFilters({ q: e.target.value })} />
          </Field>
        </FilterSection>
        <FilterSection value="account" title="Компанія й рахунок" summary={f.accounts ? `${f.accounts.length} з ${accounts.length}` : 'Усі'} changed={f.accounts !== null}>
          <CheckList value={f.accounts} onChange={(v) => store.setFilters({ accounts: v })} options={accounts.map((a) => ({ id: a.id, label: `${a.company} · ${a.account}` }))} />
        </FilterSection>
        <FilterSection value="state" title="Стан" summary={f.states ? f.states.map((s) => OPERATION_LABEL[s]).join(', ') || 'Нічого' : 'Будь-який'} changed={f.states !== null}>
          <CheckList value={f.states} onChange={(states) => store.setFilters({ states })} options={STATES.map((id) => ({ id, label: OPERATION_LABEL[id] }))} />
        </FilterSection>
        <FilterSection value="sum" title="Сума" summary={f.min || f.max ? `${f.min || '0'}–${f.max || '…'} ₴` : 'Будь-яка'} changed={Boolean(f.min || f.max)}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Від">
              <InputWithUnit unit="₴" aria-label="Сума від" value={f.min} onChange={(e) => store.setFilters({ min: e.target.value })} />
            </Field>
            <Field label="До">
              <InputWithUnit unit="₴" aria-label="Сума до" value={f.max} onChange={(e) => store.setFilters({ max: e.target.value })} />
            </Field>
          </div>
        </FilterSection>
        <FilterSection value="by" title="Хто провів" summary={f.by ? f.by.map((b) => (b === 'system' ? 'Система' : 'Вручну')).join(', ') || 'Нічого' : 'Система й люди'} changed={f.by !== null}>
          <CheckList value={f.by} onChange={(by) => store.setFilters({ by })} options={[{ id: 'system', label: 'Система' }, { id: 'manual', label: 'Вручну' }]} />
        </FilterSection>
        <Columns cols={all} hidden={hidden} onToggle={store.toggleCol} />
      </FilterPanel>

      {entering && <IncomeDialog onClose={() => setEntering(false)} />}
      <BankDialog action={action} op={row} onChange={setAction} />
    </>
  )
}

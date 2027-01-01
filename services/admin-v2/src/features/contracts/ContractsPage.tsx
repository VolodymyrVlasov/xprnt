import { FilePlus2, Plus, RefreshCw, RotateCcw, SearchX } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { useOrganizations } from '@/components/order/requisites/api'
import { DateInput } from '@/components/shared/DateInput'
import { FilterPanel, FilterSection } from '@/components/shared/FilterPanel'
import { HistorySheet } from '@/components/shared/HistorySheet'
import { JournalFooter } from '@/components/shared/JournalFooter'
import { RailStack } from '@/components/shared/RightRail'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ClientTabs, CONTRACTS_TAB } from '@/features/clients/ClientTabs'
import { useOne } from '@/features/money/form'
import { CheckList, type Column, JournalTable, Two } from '@/features/money/parts'
import { Pick } from '@/features/settings/Pick'
import { formatDate, formatInt, formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

import { type ContractCol, useContractHistory, useContractList, useContractManagers, useContractsStore } from './api'
import { NewContractDialog } from './dialogs'
import { PAY_KINDS, PAY_LABEL, paySub, STATE_LABEL, STATES } from './model'
import { ContractBadge, SwitchRow } from './parts'
import type { ContractRow } from './types'

const COLS: Column<ContractRow, ContractCol>[] = [
  {
    id: 'number',
    label: 'Договір',
    width: 128,
    cell: (r) => (
      <Two
        a={
          <Link to={`/clients/contracts/${r.id}`} className="text-foreground no-underline hover:text-primary hover:underline">
            № {r.number}
          </Link>
        }
        b={formatDate(r.date)}
      />
    ),
  },
  { id: 'buyer', label: 'Покупець', m: 'm-l1', cell: (r) => <Two a={<span className="font-medium">{r.buyerName}</span>} b={r.contactName ?? 'особисто'} /> },
  { id: 'seller', label: 'Продавець', width: 206, cell: (r) => <span className="block truncate">{r.sellerName}</span> },
  { id: 'terms', label: 'Умови оплати', m: 'm-l2', width: 212, cell: (r) => <Two a={PAY_LABEL[r.terms.pay.kind]} b={paySub(r.terms.pay)} /> },
  {
    id: 'debt',
    label: 'Борг',
    width: 132,
    right: true,
    cell: (r) => (
      <Two
        a={<span className={cn(r.over ? 'font-semibold text-destructive' : !r.debt && 'text-muted-foreground')}>{formatMoney(r.debt)}</span>}
        b={r.terms.pay.kind !== 'prepay' && `ліміт ${formatMoney(r.terms.limit, 0)}`}
      />
    ),
  },
  { id: 'until', label: 'Діє до', m: 'm-r2 m-lab', width: 108, cell: (r) => formatDate(r.terms.until) },
  { id: 'state', label: 'Стан', m: 'm-r1', width: 132, cell: (r) => <ContractBadge state={r.state} /> },
  { id: 'manager', label: 'Менеджер', width: 160, cell: (r) => <span className="block truncate">{r.managerName}</span> },
]
const ANY = 'any'

/** «Клієнти» → «Договори» (/clients/contracts, Contr-List) */
export function ContractsPage() {
  const go = useNavigate()
  const store = useContractsStore()
  const { filters: f, hidden } = store
  const q = useContractList(f)
  const items = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data])
  const total = q.data?.pages[0]?.total ?? 0
  const { row, select } = useOne(items, 'contracts')
  const [creating, setCreating] = useState(false)
  const [history, setHistory] = useState(false)
  const [panel, setPanel] = useState(false)
  const orgs = useOrganizations().data ?? []
  const managers = useContractManagers(panel).data ?? []
  const events = useContractHistory(history && row ? row.id : null)
  const cols = COLS.filter((c) => !hidden.includes(c.id))
  const active = [f.q, f.states, f.pay, f.sellerId, f.until, f.manager, f.over].filter(Boolean).length
  const more = { can: Boolean(q.hasNextPage) && !q.isFetchingNextPage, run: () => void q.fetchNextPage() }
  const part = (list: string[] | null, all: number, any: string) => (list ? `${list.length} з ${all}` : any)
  return (
    <>
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        <Button size="main" onClick={() => setCreating(true)}>
          <Plus />
          Новий договір
        </Button>
        <ClientTabs value={CONTRACTS_TAB} />
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Дії з договором">
          <Button variant="ghost" size="icon" aria-label="Хронологія змін" title="Хронологія змін" disabled={!row} onClick={() => setHistory(true)}>
            <RotateCcw />
          </Button>
        </div>
      </div>
      <JournalTable
        cols={cols}
        rows={items}
        selected={row?.id ?? null}
        onSelect={select}
        onOpen={(r) => void go(`/clients/contracts/${r.id}`)}
        loading={!q.data}
        more={more}
        empty={{
          icon: active ? <SearchX /> : <FilePlus2 />,
          title: active ? 'Нічого не знайдено' : 'Договорів ще немає',
          action: active ? (
            <Button variant="outline" onClick={store.reset}>
              <RefreshCw />
              Скинути фільтри
            </Button>
          ) : (
            <Button onClick={() => setCreating(true)}>
              <Plus />
              Новий договір
            </Button>
          ),
        }}
      >
        <JournalFooter total={total} forms={['договір', 'договори', 'договорів']} loading={!q.data} hasMore={Boolean(q.hasNextPage)} fetchingMore={q.isFetchingNextPage} onMore={more.run} />
      </JournalTable>

      <RailStack tabs={[{ label: 'Фільтри й налаштування', badge: active || undefined, onClick: () => setPanel(true) }]} />
      <FilterPanel context="Договори" open={panel} onOpenChange={setPanel} defaultSection="search" onReset={store.reset} showLabel={`Показати ${formatInt(total)}`}>
        <FilterSection value="search" title="Пошук" summary={f.q || 'Усі'} changed={Boolean(f.q)}>
          <Field label="Номер, покупець, контакт">
            <Input value={f.q} onChange={(e) => store.setFilters({ q: e.target.value })} aria-label="Пошук договорів" />
          </Field>
        </FilterSection>
        <FilterSection value="state" title="Стан" summary={part(f.states, STATES.length, 'Усі')} changed={f.states !== null}>
          <CheckList options={STATES.map((id) => ({ id, label: STATE_LABEL[id] }))} value={f.states} onChange={(states) => store.setFilters({ states })} />
        </FilterSection>
        <FilterSection value="pay" title="Умови оплати" summary={part(f.pay, PAY_KINDS.length, 'Будь-які')} changed={f.pay !== null}>
          <CheckList options={PAY_KINDS.map((id) => ({ id, label: PAY_LABEL[id] }))} value={f.pay} onChange={(pay) => store.setFilters({ pay })} />
        </FilterSection>
        <FilterSection value="seller" title="Продавець" summary={orgs.find((o) => o.id === f.sellerId)?.name ?? 'Усі'} changed={Boolean(f.sellerId)}>
          <Pick label="Продавець" value={f.sellerId ?? ANY} options={[{ value: ANY, label: 'Усі' }, ...orgs.map((o) => ({ value: o.id, label: o.name }))]} onPick={(v) => store.setFilters({ sellerId: v === ANY ? null : v })} />
        </FilterSection>
        <FilterSection value="debt" title="Борг" summary={f.over ? 'Понад ліміт' : 'Будь-який'} changed={f.over}>
          <SwitchRow label="Лише з боргом понад ліміт" checked={f.over} onChange={(over) => store.setFilters({ over })} />
        </FilterSection>
        <FilterSection value="until" title="Діє до" summary={f.until ? `до ${formatDate(f.until)}` : 'Будь-коли'} changed={Boolean(f.until)}>
          <Field label="Закінчується до">
            <DateInput className="h-10" ariaLabel="Закінчується до" value={f.until} onChange={(until) => store.setFilters({ until })} />
          </Field>
        </FilterSection>
        <FilterSection value="manager" title="Менеджер" summary={f.manager ?? 'Усі'} changed={Boolean(f.manager)}>
          <Pick label="Менеджер" value={f.manager ?? ANY} options={[{ value: ANY, label: 'Усі' }, ...managers.map((m) => ({ value: m, label: m }))]} onPick={(v) => store.setFilters({ manager: v === ANY ? null : v })} />
        </FilterSection>
        <FilterSection value="settings" title="Налаштування таблиці" summary={`Колонки: ${cols.length} з ${COLS.length}`}>
          <span className="anno">Колонки</span>
          {COLS.slice(1).map((c) => (
            <label key={c.id} className="flex min-h-7 cursor-pointer items-center gap-2.5 text-[13px]">
              <Checkbox checked={!hidden.includes(c.id)} onCheckedChange={() => store.toggleCol(c.id)} />
              {c.label}
            </label>
          ))}
        </FilterSection>
      </FilterPanel>
      <HistorySheet open={history && row !== null} context={row && `Договір № ${row.number} · ${row.buyerName}`} events={events.data} failed={events.isError} onClose={() => setHistory(false)} />
      {creating && <NewContractDialog onClose={() => setCreating(false)} />}
    </>
  )
}

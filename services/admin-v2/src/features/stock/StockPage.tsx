import { ArrowLeftRight, Boxes, ClipboardCheck, History, Plus, Printer, RefreshCw, ScanText, SearchX, SquareArrowUpRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'

import { FilterPanel, FilterSection } from '@/components/shared/FilterPanel'
import { JournalFooter } from '@/components/shared/JournalFooter'
import { RailStack } from '@/components/shared/RightRail'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCurrentUser } from '@/features/auth/authStore'
import { useBranchScope } from '@/features/branches/scope'
import { Columns, Period } from '@/features/cash/CashPage'
import { useModuleOn } from '@/features/modules/api'
import { attempt, useOne } from '@/features/money/form'
import { CheckList, type Column, JournalTable, Tabs, Two } from '@/features/money/parts'
import { useSuppliers } from '@/features/nomenclature/api'
import { formatDate, formatDateTime, formatInt, formatMoney, plural } from '@/lib/format'
import { CAPABILITIES, canAccessPath } from '@/lib/permissions'
import { cn } from '@/lib/utils'

import { type BalanceCol, type BalanceSort, type DocCol, loadBalances, type StockTab, useBalances, useBalanceStore, useDocStore, useDocuments, useOpenCounts, useStockGroups } from './api'
import { CountDialog, DocDialog, MovementDialog, WriteoffDialog } from './dialogs'
import { DOC_LABEL, DOC_STATES, DOC_TYPES, qtyUnit, STATE_LABEL, sum, UNIT } from './model'
import { Dash, DocBadge, Zero } from './parts'
import { printTable } from './print'
import { ScanDialog } from './scan'
import type { Balance, DocRow } from './types'

const POSITIONS: [string, string, string] = ['позиція', 'позиції', 'позицій']
const time = (iso: string) => new Date(iso).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })

/** «Склад» (/stock, Stock-List, Stock-Docs, Stock-Branches) */
export function StockPage() {
  const { tab, setTab } = useBalanceStore()
  const { multi } = useBranchScope()
  const open = useOpenCounts()
  const navigate = useNavigate()
  const canScan = useModuleOn()('ai.invoices')
  const [dialog, setDialog] = useState<'scan' | 'writeoff' | 'count' | null>(null)
  const [picked, setPicked] = useState<Balance | null>(null)
  const head = (icons?: React.ReactNode) => (
    <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
      <Button size="main" onClick={() => void navigate('/stock/receipts/new')}>
        <Plus />
        Надходження
      </Button>
      {canScan && (
        <Button variant="outline" onClick={() => setDialog('scan')}>
          <ScanText />
          Розпізнати документ
        </Button>
      )}
      {multi && (
        <Button variant="outline" onClick={() => void navigate('/stock/transfers/new')}>
          <ArrowLeftRight />
          Переміщення
        </Button>
      )}
      <Button variant="outline" onClick={() => setDialog('writeoff')}>
        <SquareArrowUpRight />
        Списання
      </Button>
      <Tabs<StockTab>
        label="Склад"
        value={tab}
        onChange={(t) => (setTab(t), setPicked(null))}
        items={[
          { id: 'balances', label: 'Залишки' },
          { id: 'documents', label: 'Документи' },
          { id: 'counts', label: 'Переоблік', count: open },
        ]}
      />
      <div className="ml-auto flex items-center gap-1" role="group" aria-label="Дії зі складом">
        <Button variant="ghost" size="icon" aria-label="Новий переоблік" title="Новий переоблік" onClick={() => setDialog('count')}>
          <ClipboardCheck />
        </Button>
        {icons}
      </div>
    </div>
  )
  return (
    <>
      {tab === 'balances' ? <Balances head={head} onPick={setPicked} /> : <Documents key={tab} counts={tab === 'counts'} head={head} />}
      {dialog === 'scan' && <ScanDialog onClose={() => setDialog(null)} />}
      {dialog === 'writeoff' && <WriteoffDialog initial={picked} onClose={() => setDialog(null)} />}
      {dialog === 'count' && <CountDialog picked={picked ? [picked] : []} onClose={() => setDialog(null)} />}
    </>
  )
}

const COLS: Record<BalanceCol, Column<Balance, BalanceCol>> = {
  name: { id: 'name', label: 'Позиція', m: 'm-l1', cell: (b) => <Two a={<span title={b.name}>{b.name}</span>} b={b.groupName} /> },
  size: { id: 'size', label: 'Розмір', m: 'm-l2 m-one', width: 100, cell: (b) => b.size || <Dash /> },
  onHand: { id: 'onHand', label: 'На складі', m: 'm-r1', width: 124, right: true, cell: (b) => <Zero n={b.onHand} unit={UNIT[b.unit]} /> },
  reserved: { id: 'reserved', label: 'У резерві', width: 104, right: true, cell: (b) => <Zero n={b.reserved} /> },
  available: { id: 'available', label: 'Доступно', m: 'm-r2 m-lab', width: 104, right: true, cell: (b) => <Zero n={b.available} bold /> },
  value: { id: 'value', label: 'Вартість, ₴', width: 124, right: true, cell: (b) => (b.value ? sum(b.value) : <span className="text-muted-foreground">0</span>) },
  lastAt: { id: 'lastAt', label: 'Останній рух', width: 156, cell: (b) => (b.lastAt ? <span className="text-xs text-muted-foreground">{formatDateTime(b.lastAt)}</span> : <Dash />) },
}
const SORTS: Array<{ id: BalanceSort; label: string }> = [
  { id: '', label: 'Як у номенклатурі' },
  { id: 'onHand', label: 'На складі' },
  { id: 'reserved', label: 'У резерві' },
  { id: 'available', label: 'Доступно' },
  { id: 'value', label: 'Вартість' },
  { id: 'lastAt', label: 'Останній рух' },
]

function Balances({ head, onPick }: { head: (icons: React.ReactNode) => React.ReactNode; onPick: (b: Balance) => void }) {
  const navigate = useNavigate()
  const role = useCurrentUser().role.role
  const money = CAPABILITIES[role].canSeeFinance
  const { showBranch, branches } = useBranchScope()
  const store = useBalanceStore()
  const { filters: f, hidden } = store
  const q = useBalances(f)
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data])
  const first = q.data?.pages[0]
  const total = first?.total ?? 0
  const { row, select } = useOne(rows, 'balances')
  const [panel, setPanel] = useState(false)
  const [moves, setMoves] = useState<Balance | null>(null)
  const groups = useStockGroups(panel).data ?? []
  const suppliers = useSuppliers().data ?? []
  const active = [f.q, f.groups, f.suppliers, f.carriers, f.inStock, f.reserved].filter(Boolean).length

  // «Усі філії»: a column per branch instead of one balance (Stock-Branches)
  const cols: Column<Balance, string>[] = showBranch
    ? [
        COLS.name,
        COLS.size,
        ...branches.map((x): Column<Balance, string> => ({ id: `b:${x.id}`, label: x.name, width: 104, right: true, cell: (b) => <Zero n={b.byBranch?.[x.id] ?? 0} /> })),
        { id: 'transit', label: 'У дорозі', width: 92, right: true, cell: (b) => <Zero n={b.inTransit} /> },
        { id: 'onHand', label: 'Разом', m: 'm-r1', width: 124, right: true, cell: (b) => <Zero n={Math.round((b.onHand + b.inTransit) * 100) / 100} bold unit={UNIT[b.unit]} /> },
        COLS.available,
      ]
    : Object.values(COLS)
  const own = cols.filter((c) => c.id !== 'value' || money)
  const open = (b: Balance) => (canAccessPath(role, '/catalog/nomenclature') ? void navigate(`/catalog/nomenclature/${b.itemId}?tab=stock`) : setMoves(b))
  const print = () =>
    attempt('Не вдалося підготувати друк')(loadBalances(f), (p) =>
      printTable(
        'Залишки на складі',
        `${formatDateTime(new Date())} · ${formatInt(p.total)} ${plural(p.total, POSITIONS)}`,
        [{ label: 'Позиція' }, { label: 'Розмір' }, { label: 'На складі', right: true }, { label: 'У резерві', right: true }, { label: 'Доступно', right: true }],
        p.items.map((b) => [b.name, b.size, qtyUnit(b.onHand, b.unit), qtyUnit(b.reserved, b.unit), qtyUnit(b.available, b.unit)]),
      ),
    )
  return (
    <>
      {head(
        <>
          <Button variant="ghost" size="icon" aria-label="Рух позиції" title="Рух позиції" disabled={!row} onClick={() => open(row!)}>
            <History />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Друкувати" title="Друкувати" disabled={!total} onClick={() => void print()}>
            <Printer />
          </Button>
        </>,
      )}
      <JournalTable
        phoneH={84}
        cols={own.filter((c) => !hidden.includes(c.id as BalanceCol))}
        rows={rows}
        selected={row?.id ?? null}
        onSelect={(id) => {
          select(id)
          onPick(rows.find((r) => r.id === id)!)
        }}
        onOpen={open}
        loading={!q.data && !q.isError}
        more={{ can: q.hasNextPage && !q.isFetchingNextPage, run: q.fetchNextPage }}
        empty={{
          icon: active ? <SearchX /> : <Boxes />,
          title: q.isError ? 'Не вдалося завантажити залишки' : active ? 'Нічого не знайдено' : 'На складі ще немає позицій',
          action: active > 0 && (
            <Button variant="outline" onClick={store.reset}>
              <RefreshCw />
              Скинути фільтри
            </Button>
          ),
        }}
      >
        <JournalFooter
          total={total}
          forms={money && first?.value ? (POSITIONS.map((w) => `${w} · ${formatMoney(first.value!)} за собівартістю`) as [string, string, string]) : POSITIONS}
          loading={!q.data}
          hasMore={Boolean(q.hasNextPage)}
          fetchingMore={q.isFetchingNextPage}
          onMore={() => void q.fetchNextPage()}
        />
      </JournalTable>

      <RailStack tabs={[{ label: 'Фільтри й налаштування', badge: active || undefined, onClick: () => setPanel(true) }]} />
      <FilterPanel context="Склад · Залишки" open={panel} onOpenChange={setPanel} defaultSection="search" onReset={store.reset} showLabel={`Показати ${formatInt(total)}`}>
        <FilterSection value="search" title="Пошук" summary={f.q || 'Назва, артикул'} changed={Boolean(f.q)}>
          <Field label="Назва, артикул">
            <Input value={f.q} aria-label="Назва, артикул" onChange={(e) => store.setFilters({ q: e.target.value })} />
          </Field>
        </FilterSection>
        <FilterSection value="stock" title="Наявність" summary={[f.inStock && 'Лише в наявності', f.reserved && 'Є резерв'].filter(Boolean).join(', ') || 'Усі'} changed={f.inStock || f.reserved}>
          {([['inStock', 'Лише в наявності'], ['reserved', 'Є резерв']] as const).map(([k, label]) => (
            <label key={k} className="flex min-h-7 cursor-pointer items-center gap-2.5 text-[13px]">
              <Checkbox checked={f[k]} onCheckedChange={(v) => store.setFilters({ [k]: v === true })} />
              {label}
            </label>
          ))}
        </FilterSection>
        <FilterSection value="groups" title="Група" summary={f.groups ? `Вибрано ${f.groups.length}` : 'Усі'} changed={f.groups !== null}>
          <CheckList value={f.groups} onChange={(v) => store.setFilters({ groups: v })} options={groups.map((g) => ({ id: g.id, label: g.name, count: g.count }))} />
        </FilterSection>
        <FilterSection value="suppliers" title="Постачальник" summary={f.suppliers ? `Вибрано ${f.suppliers.length}` : 'Усі'} changed={f.suppliers !== null}>
          <CheckList value={f.suppliers} onChange={(v) => store.setFilters({ suppliers: v })} options={[...suppliers.map((x) => ({ id: x.id, label: x.name })), { id: 'none', label: 'Без постачальника' }]} />
        </FilterSection>
        <FilterSection value="carriers" title="Носій" summary={f.carriers ? (f.carriers.map((c) => (c === 'roll' ? 'Рулони' : 'Аркуші й штуки')).join(', ') || 'Нічого') : 'Усі'} changed={f.carriers !== null}>
          <CheckList
            value={f.carriers}
            onChange={(v) => store.setFilters({ carriers: v })}
            options={[
              { id: 'sheet' as const, label: 'Аркуші й штуки' },
              { id: 'roll' as const, label: 'Рулони' },
            ]}
          />
        </FilterSection>
        <FilterSection value="sort" title="Сортування" summary={`${SORTS.find((s) => s.id === f.sort)!.label}${f.sort ? (f.dir === 'asc' ? ', від меншого' : ', від більшого') : ''}`} changed={Boolean(f.sort)}>
          <Field label="За колонкою">
            <Select value={f.sort || 'none'} onValueChange={(v) => store.setFilters({ sort: v === 'none' ? '' : (v as BalanceSort) })}>
              <SelectTrigger className="w-full" aria-label="За колонкою">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORTS.filter((s) => s.id !== 'value' || money).map((s) => (
                  <SelectItem key={s.id || 'none'} value={s.id || 'none'}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {f.sort && (
            <Field label="Порядок">
              <Select value={f.dir} onValueChange={(v) => store.setFilters({ dir: v as 'asc' | 'desc' })}>
                <SelectTrigger className="w-full" aria-label="Порядок">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="desc">Від більшого</SelectItem>
                  <SelectItem value="asc">Від меншого</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          )}
        </FilterSection>
        {!showBranch && <Columns cols={Object.values(COLS).filter((c) => c.id !== 'value' || money)} hidden={hidden} onToggle={store.toggleCol} />}
      </FilterPanel>
      {moves && <MovementDialog item={moves} onClose={() => setMoves(null)} />}
    </>
  )
}

function Documents({ counts, head }: { counts: boolean; head: (icons?: React.ReactNode) => React.ReactNode }) {
  const navigate = useNavigate()
  const role = useCurrentUser().role.role
  const money = CAPABILITIES[role].canSeeFinance
  const { multi, showBranch, nameOf } = useBranchScope()
  const store = useDocStore()
  const { filters: f, hidden } = store
  const query = useMemo(() => (counts ? { q: '', from: null, to: null, states: null, types: ['count' as const] } : f), [counts, f])
  const q = useDocuments(query)
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data])
  const total = q.data?.pages[0].total ?? 0
  const { row, select } = useOne(rows, counts ? 'counts' : 'documents')
  const [panel, setPanel] = useState(false)
  const [doc, setDoc] = useState<string | null>(null)
  const active = counts ? 0 : [f.q, f.from || f.to, f.types, f.states].filter(Boolean).length
  const cols: Column<DocRow, DocCol>[] = [
    { id: 'at', label: 'Дата', m: 'm-l3 m-one', width: 112, cell: (d) => <Two a={formatDate(d.at)} b={time(d.at)} /> },
    { id: 'number', label: 'Документ', m: 'm-l1', width: 168, cell: (d) => <Two a={DOC_LABEL[d.type]} b={<span className="mono text-foreground">{d.number}</span>} /> },
    { id: 'summary', label: 'Зміст', m: 'm-l2', cell: (d) => <span className="block truncate" title={d.summary}>{d.summary}</span> },
    ...(showBranch ? [{ id: 'branch', label: 'Філія', width: 112, cell: (d: DocRow) => <span className="block truncate">{nameOf(d.branchId)}</span> } as const] : []),
    ...(money ? [{ id: 'amount', label: 'Сума, ₴', m: 'm-r1', width: 116, right: true, cell: (d: DocRow) => (d.amount === null ? <Dash /> : <span className={cn(d.state === 'canceled' && 'text-muted-foreground line-through')}>{sum(d.amount)}</span>) } as const] : []),
    { id: 'author', label: 'Хто', width: 156, cell: (d) => <span className="block truncate">{d.author}</span> },
    { id: 'state', label: 'Стан', m: 'm-r2', width: 128, cell: (d) => <DocBadge state={d.state} type={d.type} /> },
  ]
  const open = (d: DocRow) => {
    const id = encodeURIComponent(d.id)
    if (d.type === 'receipt') void navigate(`/stock/receipts/${id}`)
    else if (d.type === 'count') void navigate(`/stock/counts/${id}`)
    else if (d.type === 'transfer') void navigate(`/stock/transfers/${id}`)
    else if (d.type === 'order') void navigate(`/orders/${encodeURIComponent(d.orderNo!)}`)
    else setDoc(d.id)
  }
  return (
    <>
      {head()}
      <JournalTable
        phoneH={108}
        cols={cols.filter((c) => counts || !hidden.includes(c.id))}
        rows={rows}
        selected={row?.id ?? null}
        onSelect={select}
        onOpen={open}
        loading={!q.data && !q.isError}
        more={{ can: q.hasNextPage && !q.isFetchingNextPage, run: q.fetchNextPage }}
        empty={{
          icon: active ? <SearchX /> : <ClipboardCheck />,
          title: q.isError ? 'Не вдалося завантажити документи' : active ? 'Нічого не знайдено' : counts ? 'Переобліків ще не було' : 'Документів ще немає',
          action: active > 0 && (
            <Button variant="outline" onClick={store.reset}>
              <RefreshCw />
              Скинути фільтри
            </Button>
          ),
        }}
      >
        <JournalFooter total={total} forms={counts ? ['переоблік', 'переобліки', 'переобліків'] : ['документ', 'документи', 'документів']} loading={!q.data} hasMore={Boolean(q.hasNextPage)} fetchingMore={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
      </JournalTable>
      {!counts && (
        <>
          <RailStack tabs={[{ label: 'Фільтри й налаштування', badge: active || undefined, onClick: () => setPanel(true) }]} />
          <FilterPanel context="Склад · Документи" open={panel} onOpenChange={setPanel} defaultSection="types" onReset={store.reset} showLabel={`Показати ${formatInt(total)}`}>
            <Period from={f.from} to={f.to} onChange={store.setFilters} />
            <FilterSection value="search" title="Пошук" summary={f.q || 'Номер, зміст, хто'} changed={Boolean(f.q)}>
              <Field label="Номер, зміст, хто">
                <Input value={f.q} aria-label="Номер, зміст, хто" onChange={(e) => store.setFilters({ q: e.target.value })} />
              </Field>
            </FilterSection>
            <FilterSection value="types" title="Документ" summary={f.types ? f.types.map((t) => DOC_LABEL[t]).join(', ') || 'Нічого' : 'Усі'} changed={f.types !== null}>
              <CheckList value={f.types} onChange={(types) => store.setFilters({ types })} options={DOC_TYPES.filter((t) => multi || t !== 'transfer').map((id) => ({ id, label: DOC_LABEL[id] }))} />
            </FilterSection>
            <FilterSection value="states" title="Стан" summary={f.states ? f.states.map((t) => STATE_LABEL[t]).join(', ') || 'Нічого' : 'Будь-який'} changed={f.states !== null}>
              <CheckList value={f.states} onChange={(states) => store.setFilters({ states })} options={DOC_STATES.filter((t) => multi || t !== 'transit').map((id) => ({ id, label: STATE_LABEL[id] }))} />
            </FilterSection>
            <Columns cols={cols} hidden={hidden} onToggle={store.toggleCol} />
          </FilterPanel>
        </>
      )}
      {doc && <DocDialog id={doc} onClose={() => setDoc(null)} />}
    </>
  )
}

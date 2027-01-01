import { ExternalLink, Plus, Printer, ReceiptText, RefreshCw, SearchX, Send, Undo2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { FilterPanel, FilterSection } from '@/components/shared/FilterPanel'
import { JournalFooter } from '@/components/shared/JournalFooter'
import { RailStack } from '@/components/shared/RightRail'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useOrganizations } from '@/components/order/requisites/api'
import { useBranchScope } from '@/features/branches/scope'
import { useModuleOn } from '@/features/modules/api'
import { type ReceiptCol, useCashStore, useFailedCount, useMoneyWrites, useReceipts } from '@/features/money/api'
import { signed, WAY_LABEL } from '@/features/money/model'
import { attempt, useOne } from '@/features/money/form'
import { By, CheckList, type Column, JournalTable, ReceiptBadge, Tabs, Two, Way } from '@/features/money/parts'
import { printReceipt } from '@/features/money/print'
import { ReceiptDialog } from '@/features/money/ReceiptDialog'
import { ReturnDialog } from '@/features/money/ReturnDialog'
import type { PayWay, ReceiptRow } from '@/features/money/types'
import { formatDate, formatDateTime, formatInt, formatMoney } from '@/lib/format'


const COLS: Column<ReceiptRow, ReceiptCol>[] = [
  { id: 'number', label: 'Чек · час', m: 'm-l1', width: 176, cell: (r) => <Two mono={Boolean(r.number)} a={r.number ? `ФН ${r.number}` : <span className="text-muted-foreground">Без номера</span>} b={formatDateTime(r.at)} /> },
  { id: 'company', label: 'Компанія', cell: (r) => <span className="block truncate">{r.companyName}</span> },
  { id: 'branch', label: 'Філія', width: 128, cell: (r) => <span className="block truncate">{r.branchName}</span> },
  { id: 'order', label: 'Замовлення · клієнт', m: 'm-r2', cell: (r) => (r.orderNumber ? <Two mono a={r.orderNumber} b={r.client} /> : '—') },
  { id: 'method', label: 'Спосіб оплати', m: 'm-l2', width: 196, cell: (r) => <Way r={r} /> },
  { id: 'comment', label: 'Причина', width: 200, cell: (r) => <span className="block truncate">{r.posting.reason ?? r.comment ?? '—'}</span> },
  { id: 'amount', label: 'Сума', m: 'm-r1', width: 124, right: true, cell: (r) => formatMoney(signed(r)) },
  { id: 'sent', label: 'Надіслано', width: 144, cell: (r) => (r.sentAt ? formatDateTime(r.sentAt) : '—') },
  {
    id: 'state',
    label: 'Стан · провів',
    width: 144,
    cell: (r) => (
      <>
        <ReceiptBadge r={r} />
        <By p={r.posting} />
      </>
    ),
  },
]
const METHODS: Array<PayWay | 'service'> = ['cash', 'card', 'liqpay', 'monopay', 'service']

/** tabs of the section; «Оплата» and «Зміни» are pages of their own */
export function CashTabs({ value }: { value: 'pay' | 'all' | 'errors' | 'shifts' }) {
  const navigate = useNavigate()
  const setTab = useCashStore((s) => s.setTab)
  const failed = useFailedCount()
  return (
    <Tabs
      label="Каса"
      value={value}
      onChange={(v) => {
        if (v === 'pay') return void navigate('/cash')
        if (v === 'shifts') return void navigate('/cash/shifts')
        setTab(v)
        if (value === 'pay' || value === 'shifts') void navigate('/cash/receipts')
      }}
      items={[
        { id: 'pay', label: 'Оплата' },
        { id: 'all', label: 'Чеки' },
        { id: 'errors', label: 'Помилки', count: failed },
        { id: 'shifts', label: 'Зміни' },
      ]}
    />
  )
}

/** «Каса» → «Чеки» and «Помилки» (/cash/receipts, Cash-List, Cash-Errors, Cash-List-Filters) */
export function CashPage() {
  const navigate = useNavigate()
  const store = useCashStore()
  const { tab, filters: f, hidden } = store
  const writes = useMoneyWrites()
  const orgs = useOrganizations().data ?? []
  const q = useReceipts(tab, f)
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data])
  const first = q.data?.pages[0]
  const total = first?.total ?? 0
  const { row, select } = useOne(rows, tab)
  const [panel, setPanel] = useState(false)
  const fiscal = useModuleOn()('kasa')
  const [issuing, setIssuing] = useState(false)
  const [returning, setReturning] = useState<string | null>(null)
  const { showBranch } = useBranchScope()
  const all = COLS.filter((c) => showBranch || c.id !== 'branch')
  const cols = all.filter((c) => !hidden.includes(c.id))
  const active = [f.q, f.from || f.to, f.companies, f.methods, f.states, f.by].filter(Boolean).length
  const done = row?.state === 'done' && (row.kind === 'sale' || row.kind === 'return')
  const some = <T extends string>(v: T[] | null, name: (x: T) => string) => (v ? v.map(name).join(', ') || 'Нічого' : 'Усі')

  return (
    <>
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        <Button size="main" onClick={() => setIssuing(true)}>
          <Plus />
          {fiscal ? 'Фіскалізувати чек' : 'Внести чек'}
        </Button>
        <CashTabs value={tab} />
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Дії з чеком">
          {row?.state === 'error' && (
            <Button variant="ghost" size="icon" aria-label="Повторити" title="Повторити" onClick={() => navigate(`/cash/${row.id}`)}>
              <RefreshCw />
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label="Відкрити" title="Відкрити" disabled={!row} onClick={() => navigate(`/cash/${row!.id}`)}>
            <ExternalLink />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Друкувати" title="Друкувати" disabled={!done} onClick={() => printReceipt(row!.id)}>
            <Printer />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Надіслати клієнту" title="Надіслати клієнту" disabled={!done} onClick={() => void attempt('Чек не надіслано')(writes.sendReceipt(row!.id), () => toast.success('Чек надіслано'))}>
            <Send />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Чек повернення" title="Чек повернення" disabled={!done || row?.kind !== 'sale' || !row.orderNumber} onClick={() => setReturning(row!.orderNumber)}>
            <Undo2 />
          </Button>
        </div>
      </div>

      <JournalTable
        cols={cols}
        rows={rows}
        selected={row?.id ?? null}
        onSelect={select}
        onOpen={(r) => navigate(`/cash/${r.id}`)}
        danger={(r) => r.state === 'error'}
        loading={!q.data}
        more={{ can: q.hasNextPage && !q.isFetchingNextPage, run: q.fetchNextPage }}
        empty={{
          icon: active ? <SearchX /> : <ReceiptText />,
          title: q.isError ? 'Не вдалося завантажити чеки' : active ? 'Нічого не знайдено' : tab === 'errors' ? 'Помилок немає' : 'Чеків ще немає',
          action: active > 0 && (
            <Button variant="outline" onClick={store.reset}>
              <RefreshCw />
              Скинути фільтри
            </Button>
          ),
        }}
      >
        <JournalFooter total={total} forms={['чек', 'чеки', 'чеків']} loading={!q.data} hasMore={Boolean(q.hasNextPage)} fetchingMore={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
      </JournalTable>

      <RailStack tabs={[{ label: 'Фільтри й налаштування', badge: active || undefined, onClick: () => setPanel(true) }]} />
      <FilterPanel context="Каса" open={panel} onOpenChange={setPanel} defaultSection="company" onReset={store.reset} showLabel={`Показати ${formatInt(total)}`}>
        <Period from={f.from} to={f.to} onChange={store.setFilters} />
        <FilterSection value="search" title="Пошук" summary={f.q || 'Номер, клієнт, сума'} changed={Boolean(f.q)}>
          <Field label="Номер, клієнт, сума">
            <Input value={f.q} aria-label="Номер, клієнт, сума" onChange={(e) => store.setFilters({ q: e.target.value })} />
          </Field>
        </FilterSection>
        <FilterSection value="company" title="Компанія" summary={some(f.companies, (id) => orgs.find((o) => o.id === id)?.name ?? '')} changed={f.companies !== null}>
          <CheckList value={f.companies} onChange={(companies) => store.setFilters({ companies })} options={orgs.filter((o) => o.retail || first?.facets.companies[o.id]).map((o) => ({ id: o.id, label: o.name, count: first?.facets.companies[o.id] ?? 0 }))} />
        </FilterSection>
        <FilterSection value="method" title="Спосіб оплати" summary={some(f.methods, (m) => (m === 'service' ? 'Службові' : WAY_LABEL[m]))} changed={f.methods !== null}>
          <CheckList value={f.methods} onChange={(methods) => store.setFilters({ methods })} options={METHODS.map((m) => ({ id: m, label: m === 'service' ? 'Службові' : WAY_LABEL[m], count: first?.facets.methods[m] ?? 0 }))} />
        </FilterSection>
        <FilterSection value="state" title="Стан" summary={f.states ? some(f.states, (s) => (s === 'done' ? 'Фіскалізовано' : 'Помилка')) : 'Будь-який'} changed={f.states !== null}>
          <CheckList value={f.states} onChange={(states) => store.setFilters({ states })} options={[{ id: 'done', label: 'Фіскалізовано', count: first?.facets.states.done }, { id: 'error', label: 'Помилка', count: first?.facets.states.error }]} />
        </FilterSection>
        <FilterSection value="by" title="Хто провів" summary={f.by ? some(f.by, (b) => (b === 'system' ? 'Система' : 'Вручну')) : 'Система й люди'} changed={f.by !== null}>
          <CheckList value={f.by} onChange={(by) => store.setFilters({ by })} options={[{ id: 'system', label: 'Система', count: first?.facets.by.system }, { id: 'manual', label: 'Вручну', count: first?.facets.by.manual }]} />
        </FilterSection>
        <Columns cols={all} hidden={hidden} onToggle={store.toggleCol} />
      </FilterPanel>

      {issuing && <ReceiptDialog onClose={() => setIssuing(false)} />}
      {returning && <ReturnDialog orderRef={returning} onClose={() => setReturning(null)} />}
    </>
  )
}

export function Period({ from, to, onChange }: { from: string | null; to: string | null; onChange: (p: { from?: string | null; to?: string | null }) => void }) {
  return (
    <FilterSection value="period" title="Період" summary={from || to ? `${from ? `з ${formatDate(from)}` : ''} ${to ? `до ${formatDate(to)}` : ''}`.trim() : 'Увесь час'} changed={Boolean(from || to)}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="З">
          <DateInput ariaLabel="Період з" value={from} onChange={(v) => onChange({ from: v })} />
        </Field>
        <Field label="До">
          <DateInput ariaLabel="Період до" value={to} onChange={(v) => onChange({ to: v })} />
        </Field>
      </div>
    </FilterSection>
  )
}

export function Columns<C extends string>({ cols, hidden, onToggle }: { cols: Array<{ id: C; label: string }>; hidden: C[]; onToggle: (c: C) => void }) {
  return (
    <FilterSection value="settings" title="Налаштування" summary={`Колонки: ${cols.length - hidden.length} з ${cols.length}`}>
      <span className="anno">Колонки</span>
      {cols.slice(1).map((c) => (
        <label key={c.id} className="flex min-h-7 cursor-pointer items-center gap-2.5 text-[13px]">
          <Checkbox checked={!hidden.includes(c.id)} onCheckedChange={() => onToggle(c.id)} />
          {c.label}
        </label>
      ))}
    </FilterSection>
  )
}

import { ArrowDown, ArrowUp, ArrowUpDown, ExternalLink, Layers, Plus, Printer, ReceiptText, RefreshCw, RotateCcw, SearchX } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { FilterPanel, FilterSection } from '@/components/shared/FilterPanel'
import { JournalFooter } from '@/components/shared/JournalFooter'
import { RailStack } from '@/components/shared/RightRail'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useSelection } from '@/features/orders/useSelection'
import { now } from '@/lib/clock'
import { formatDate, formatDateTime, formatInt, formatMoney } from '@/lib/format'
import { useVirtualRows } from '@/lib/useVirtualRows'
import { rowPress } from '@/lib/rowPress'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'

import { type MergedCol, useMerged, useMergedCounts, useMergedFacets, useMergedList, useMergedStore, useMergedWrites } from './api'
import { InvoiceDialog, NewMergedDialog } from './dialogs'
import { MERGED_STATE_LABEL, MERGED_STATES, overdueDays, periodText } from './model'
import { MergedBadge, MergedHistory, PrintForms, SumBar } from './parts'
import { showError } from './showError'
import type { MergedRow, MergedRule, MergedSort, MergedTab } from './types'

const ROW_H = 52
const THEAD = 40
const TABS: Array<{ id: MergedTab; label: string }> = [
  { id: 'open', label: 'Відкриті' },
  { id: 'due', label: 'До оплати' },
  { id: 'all', label: 'Усі' },
]
const COLS: Array<{ id: MergedCol; label: string; width?: number; right?: boolean; /** place in the card on a phone */ m?: string; sort?: 'created' | 'due' }> = [
  { id: 'number', label: 'Зведене · створено', m: 'm-l2', width: 164, sort: 'created' },
  { id: 'payer', label: 'Платник', m: 'm-l1' },
  { id: 'period', label: 'Період', width: 152 },
  { id: 'orders', label: 'Замовлень', width: 96, right: true },
  { id: 'total', label: 'Сума', m: 'm-r1', width: 116, right: true },
  { id: 'received', label: 'Надійшло', width: 116, right: true },
  { id: 'due', label: 'Залишок', width: 116, right: true },
  { id: 'state', label: 'Стан', m: 'm-r2', width: 108 },
  { id: 'invoice', label: 'Рахунок', width: 148, sort: 'due' },
  { id: 'manager', label: 'Відповідальний', width: 160 },
]
const RULES: Array<{ value: MergedRule['kind']; label: string }> = [
  { value: 'sum', label: 'За сумою' },
  { value: 'period', label: 'За період' },
  { value: 'manual', label: 'Вручну' },
]
const ANY = 'any'

/** «Зведені замовлення» (/super-orders, Merged-List / Merged-List-Filters / Merged-Empty) */
export function MergedPage() {
  const navigate = useNavigate()
  const store = useMergedStore()
  const { tab, sort, filters, hidden } = store
  const writes = useMergedWrites()
  const q = useMergedList(tab, sort, filters)
  const counts = useMergedCounts(TABS.map((t) => t.id), filters)
  const items = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data])
  const total = q.data?.pages[0]?.total ?? 0
  const ids = useMemo(() => items.map((x) => x.number), [items])
  const sel = useSelection(ids, tab)
  const selected = items.filter((x) => sel.selected.includes(x.number))
  const one = selected.length === 1 ? selected[0] : null
  const [panel, setPanel] = useState(false)
  const [creating, setCreating] = useState(false)
  const [invoiceFor, setInvoiceFor] = useState<string | null>(null)
  const [historyOf, setHistoryOf] = useState<MergedRow | null>(null)
  const facets = useMergedFacets(tab, filters, panel)
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const phone = usePhone()
  const rowH = phone ? 96 : ROW_H
  const virt = useVirtualRows({ el: scroller, count: items.length, rowH, offset: phone ? 0 : THEAD })
  const canMore = q.hasNextPage && !q.isFetchingNextPage
  useEffect(() => {
    if (virt.nearEnd && canMore) void q.fetchNextPage()
  }, [virt.nearEnd, canMore, q])

  const cols = COLS.filter((c) => !hidden.includes(c.id))
  const open = (number: string) => navigate(`/super-orders/${encodeURIComponent(number)}`)
  const states = filters.states.length !== MERGED_STATES.length
  const active = [filters.q, filters.from || filters.to, states, filters.manager, filters.rule, filters.overdue].filter(Boolean).length
  const canInvoice = one?.state === 'open' && one.due > 0
  const toggleSort = (key: 'created' | 'due') => store.setSort((sort === `${key}_desc` ? `${key}_asc` : `${key}_desc`) as MergedSort)

  return (
    <>
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        <Button size="main" onClick={() => setCreating(true)}>
          <Plus />
          Нове зведене
        </Button>
        <div role="tablist" aria-label="Вкладки журналу" className="inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-[3px]">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => store.setTab(t.id)}
              className={cn('inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-md border-none px-2.5 text-[13px] font-medium whitespace-nowrap text-muted-foreground', tab === t.id ? 'bg-background text-foreground shadow-xs' : 'bg-transparent hover:text-foreground')}
            >
              {t.label}
              <span className="num inline-flex h-[18px] min-w-[22px] items-center justify-center rounded-full bg-foreground/8 px-1.5 text-[11px] text-muted-foreground">{counts[t.id] === undefined ? '…' : formatInt(counts[t.id]!)}</span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Дії зі зведеним">
          <Button variant="ghost" size="icon" aria-label="Виставити рахунок" title="Виставити рахунок" disabled={!canInvoice} onClick={() => setInvoiceFor(one!.number)}>
            <ReceiptText />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Друковані форми" title="Друковані форми" disabled={!one}>
                <Printer />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              {one && <PrintForms kind="dropdown" doc={one} />}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="ghost" size="icon" aria-label="Хронологія змін" title="Хронологія змін" disabled={!one} onClick={() => setHistoryOf(one)}>
            <RotateCcw />
          </Button>
        </div>
      </div>

      <ContextMenu>
        <ContextMenuTrigger asChild>
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card" aria-busy={!q.data || undefined}>
            <div ref={setScroller} className="relative min-h-0 flex-1 overflow-auto">
              <table className="tbl mob-list num w-full table-fixed border-collapse text-sm" aria-multiselectable="true">
                <colgroup>
                  {cols.map((c) => (
                    <col key={c.id} style={c.width ? { width: c.width } : undefined} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    {cols.map((c) => {
                      const dir = c.sort && sort.startsWith(c.sort) ? (sort.endsWith('asc') ? 'ascending' : 'descending') : undefined
                      const Arrow = dir === 'ascending' ? ArrowUp : dir === 'descending' ? ArrowDown : ArrowUpDown
                      return (
                        <th key={c.id} aria-sort={dir} className={cn('sticky top-0 z-[1] h-10 border-b bg-muted px-3 text-[13px] font-medium whitespace-nowrap text-muted-foreground first:pl-4', c.right ? 'text-right' : 'text-left')}>
                          {c.sort ? (
                            <button type="button" onClick={() => toggleSort(c.sort!)} className="inline-flex cursor-pointer items-center gap-1 border-none bg-transparent p-0 font-medium text-inherit hover:text-foreground">
                              {c.label}
                              <Arrow className="size-3.5" />
                            </button>
                          ) : (
                            c.label
                          )}
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {!q.data &&
                    Array.from({ length: 10 }, (_, i) => (
                      <tr key={i} style={{ height: rowH }} className="[&>td]:border-b [&>td]:px-3">
                        {cols.map((c) => (
                          <td key={c.id}>
                            <Skeleton className="h-3 w-3/4" />
                          </td>
                        ))}
                      </tr>
                    ))}
                  {virt.padTop > 0 && <tr aria-hidden style={{ height: virt.padTop }} />}
                  {items.slice(virt.start, virt.end).map((r) => {
                    const isSel = sel.selected.includes(r.number)
                    return (
                      <tr
                        key={r.number}
                        data-id={r.number}
                        aria-selected={isSel}
                        tabIndex={0}
                        style={{ height: rowH }}
                        onClick={(e) => sel.click(r.number, e)}
                        onDoubleClick={() => open(r.number)}
                        onKeyDown={(e) => e.key === 'Enter' && open(r.number)}
                        onContextMenu={() => !isSel && sel.selectOnly(r.number)}
                        {...rowPress(phone, () => sel.selectOnly(r.number), () => open(r.number))}
                        className={cn(
                          'cursor-default outline-none select-none [&>td]:border-b [&>td]:px-3 [&>td:first-child]:pl-4 focus-visible:[&>td]:bg-accent/60',
                          r.overdue && 'row-bad [&>td]:bg-destructive-soft',
                          isSel ? '[&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]' : !r.overdue && 'hover:[&>td]:bg-accent/60',
                          isSel && !r.overdue && '[&>td]:bg-accent',
                        )}
                      >
                        {cols.map((c) => (
                          <td key={c.id} className={cn('min-w-0 overflow-hidden', c.right && 'text-right', c.m)}>
                            <Cell row={r} col={c.id} />
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                  {virt.padBottom > 0 && <tr aria-hidden style={{ height: virt.padBottom }} />}
                </tbody>
              </table>
              {q.data && total === 0 && (
                <div role="status" className="absolute inset-x-0 top-10 bottom-0 grid phone:top-0 place-items-center bg-card">
                  <div className="flex max-w-[420px] flex-col items-center gap-3 text-center">
                    <div className="grid size-16 place-items-center rounded-full bg-muted text-muted-foreground">{active ? <SearchX className="size-7" /> : <Layers className="size-7" />}</div>
                    <h2 className="m-0 text-base font-semibold">{active ? 'Нічого не знайдено' : 'Зведених замовлень ще немає'}</h2>
                    {!active && <p className="m-0 text-muted-foreground">Зберіть замовлення одного платника, щоб виставити один рахунок.</p>}
                    {active ? (
                      <Button variant="outline" onClick={store.reset}>
                        <RefreshCw />
                        Скинути фільтри
                      </Button>
                    ) : (
                      <Button onClick={() => setCreating(true)}>
                        <Plus />
                        Нове зведене
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
            <JournalFooter total={total} forms={['зведене', 'зведені', 'зведених']} loading={!q.data} hasMore={Boolean(q.hasNextPage)} fetchingMore={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
          </section>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-60">
          <ContextMenuItem disabled={!one} onSelect={() => open(one!.number)}>
            <ExternalLink />
            Відкрити
          </ContextMenuItem>
          <ContextMenuItem disabled={!canInvoice} onSelect={() => setInvoiceFor(one!.number)}>
            <ReceiptText />
            Виставити рахунок…
          </ContextMenuItem>
          <ContextMenuSub>
            <ContextMenuSubTrigger disabled={!one}>
              <Printer />
              Друковані форми
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-72">{one && <PrintForms kind="context" doc={one} />}</ContextMenuSubContent>
          </ContextMenuSub>
          <ContextMenuItem disabled={!one} onSelect={() => setHistoryOf(one)}>
            <RotateCcw />
            Хронологія змін
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>

      <RailStack tabs={[{ label: 'Фільтри й налаштування', badge: active || undefined, onClick: () => setPanel(true) }]} />
      <FilterPanel context="Зведені замовлення" open={panel} onOpenChange={setPanel} defaultSection="state" onReset={store.reset} showLabel={`Показати ${formatInt(total)}`}>
        <FilterSection value="period" title="Період" summary={filters.from || filters.to ? `${filters.from ? `з ${formatDate(filters.from)}` : ''} ${filters.to ? `до ${formatDate(filters.to)}` : ''}`.trim() : 'Увесь час'} changed={Boolean(filters.from || filters.to)}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Створено з">
              <DateInput ariaLabel="Створено з" value={filters.from} onChange={(from) => store.setFilters({ from })} />
            </Field>
            <Field label="до">
              <DateInput ariaLabel="Створено до" value={filters.to} onChange={(to) => store.setFilters({ to })} />
            </Field>
          </div>
        </FilterSection>
        <FilterSection value="state" title="Стан" summary={states ? filters.states.map((s) => MERGED_STATE_LABEL[s]).join(', ') || 'Нічого' : 'Усі'} changed={states}>
          {MERGED_STATES.map((s) => (
            <label key={s} className="flex min-h-7 cursor-pointer items-center gap-2.5 text-[13px]">
              <Checkbox checked={filters.states.includes(s)} aria-label={MERGED_STATE_LABEL[s]} onCheckedChange={(v) => store.setFilters({ states: MERGED_STATES.filter((x) => (x === s ? v === true : filters.states.includes(x))) })} />
              <MergedBadge state={s} />
              <span className="num ml-auto text-xs text-muted-foreground">{facets.data?.states[s]}</span>
            </label>
          ))}
        </FilterSection>
        <FilterSection value="people" title="Учасники" summary={[filters.q, filters.manager].filter(Boolean).join(' · ') || 'Усі платники й відповідальні'} changed={Boolean(filters.q || filters.manager)}>
          <Field label="Платник, контакт, номер">
            <Input value={filters.q} onChange={(e) => store.setFilters({ q: e.target.value })} aria-label="Платник, контакт, номер" />
          </Field>
          <Field label="Відповідальний">
            <Select value={filters.manager ?? ANY} onValueChange={(v) => store.setFilters({ manager: v === ANY ? null : v })}>
              <SelectTrigger className="w-full" aria-label="Відповідальний">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>Усі</SelectItem>
                {facets.data?.managers.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </FilterSection>
        <FilterSection value="invoice" title="Рахунок" summary={`${RULES.find((r) => r.value === filters.rule)?.label ?? 'Будь-яка умова'}${filters.overdue ? ' · лише прострочені' : ''}`} changed={Boolean(filters.rule || filters.overdue)}>
          <Field label="Умова рахунку">
            <Select value={filters.rule ?? ANY} onValueChange={(v) => store.setFilters({ rule: v === ANY ? null : (v as MergedRule['kind']) })}>
              <SelectTrigger className="w-full" aria-label="Умова рахунку">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>Будь-яка</SelectItem>
                {RULES.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <label className="flex items-center justify-between text-[13px]">
            Лише прострочені
            <Switch checked={filters.overdue} onCheckedChange={(overdue) => store.setFilters({ overdue })} />
          </label>
        </FilterSection>
        <FilterSection value="settings" title="Налаштування" summary={`Колонки: ${cols.length} з ${COLS.length}`}>
          <span className="anno">Колонки</span>
          {COLS.slice(1).map((c) => (
            <label key={c.id} className="flex min-h-7 cursor-pointer items-center gap-2.5 text-[13px]">
              <Checkbox checked={!hidden.includes(c.id)} onCheckedChange={() => store.toggleCol(c.id)} />
              {c.label}
            </label>
          ))}
        </FilterSection>
      </FilterPanel>

      <MergedHistory doc={historyOf} onClose={() => setHistoryOf(null)} />
      {creating && (
        <NewMergedDialog
          onClose={() => setCreating(false)}
          onCreate={async (b) => {
            try {
              const doc = await writes.create(b)
              toast.success(`Зведене ${doc.number} створено`)
              open(doc.number)
            } catch (e) {
              showError('Зведене не створено')(e)
            }
          }}
        />
      )}
      {invoiceFor && <InvoiceFor number={invoiceFor} onClose={() => setInvoiceFor(null)} />}
    </>
  )
}

/** «Виставити рахунок» from the journal: the dialog needs the whole document */
function InvoiceFor({ number, onClose }: { number: string; onClose: () => void }) {
  const doc = useMerged(number).data
  const writes = useMergedWrites()
  if (!doc) return null
  return (
    <InvoiceDialog
      doc={doc}
      onClose={onClose}
      onIssue={(b) =>
        writes.issueInvoice(number, b).then((r) => {
          toast.success(`Рахунок ${r.invoice!.number} виставлено`)
          onClose()
        }, showError('Рахунок не виставлено'))
      }
    />
  )
}

function Cell({ row: r, col }: { row: MergedRow; col: MergedCol }) {
  switch (col) {
    case 'number':
      return (
        <>
          <span className="mono">{r.number}</span>
          <div className="text-xs leading-4 text-muted-foreground">{formatDateTime(r.createdAt)}</div>
        </>
      )
    case 'payer':
      return (
        <>
          <div className="truncate font-medium">{r.payerName}</div>
          <div className="truncate text-xs leading-4 text-muted-foreground">{r.contactName ?? 'особисто'}</div>
        </>
      )
    case 'period':
      return periodText(r.from, r.to)
    case 'orders':
      return formatInt(r.ordersCount)
    case 'total':
      return formatMoney(r.total)
    case 'received':
      return formatMoney(r.received)
    case 'due':
      return <span className={cn(r.due === 0 && 'text-muted-foreground')}>{formatMoney(r.due)}</span>
    case 'state':
      return <MergedBadge state={r.state} />
    case 'manager':
      return <span className="block truncate">{r.managerName}</span>
    case 'invoice':
      if (r.invoice)
        return (
          <>
            <span className="mono text-[13px]">{r.invoice.number}</span>
            <div className={cn('text-xs leading-4', r.overdue ? 'text-destructive' : 'text-muted-foreground')}>{r.state === 'paid' ? 'оплачено' : r.overdue ? `прострочено ${overdueDays(r.invoice.dueDate, now())} дн.` : `до ${formatDate(r.invoice.dueDate)}`}</div>
          </>
        )
      if (r.rule.kind === 'sum')
        return (
          <>
            <span className={r.ready ? 'text-warning' : 'text-muted-foreground'}>сума {formatMoney(r.rule.amount, 0)}</span>
            <SumBar value={r.due} of={r.rule.amount} ready={r.ready} className="mt-1 w-[120px]" />
          </>
        )
      return <span className={r.ready ? 'text-warning' : 'text-muted-foreground'}>{r.ruleEndsAt ? `період до ${formatDate(r.ruleEndsAt).slice(0, 5)}` : 'вручну'}</span>
  }
}

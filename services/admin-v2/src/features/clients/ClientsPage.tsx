import { useQueryClient } from '@tanstack/react-query'
import { Archive, ArrowRight, Building2, ExternalLink, Merge, Plus, RefreshCw, RotateCcw, SearchX, Trash2, UserRoundPlus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FilterPanel, FilterSection } from '@/components/shared/FilterPanel'
import { JournalFooter } from '@/components/shared/JournalFooter'
import { RailStack } from '@/components/shared/RightRail'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useSelection } from '@/features/orders/useSelection'
import { formatInt, formatMoney } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { useVirtualRows } from '@/lib/useVirtualRows'
import { cn } from '@/lib/utils'
import type { ClientKind, ClientTab, CompanyRow, ContactRow } from '@/types/clients'

import { archiveClient, type CompanyCol, type ContactCol, defaultClientFilters, useClientCounts, useClientList, useClientsStore, useClientTabs, useSaveClientTabs } from './api'
import { MergeContactsDialog } from './MergeContactsDialog'
import { ClientAvatar, Messengers } from './parts'

const ROW_H = 52
const THEAD = 40
const phoneFmt = (p: string | null) => (p ? p.replace(/^\+380(\d{2})(\d{3})(\d{2})(\d{2})$/, '+380 $1 $2 $3 $4') : '—')
const money = (n: number) => <span className={cn('num', n < 0 && 'text-destructive', n > 0 && 'text-success')}>{n > 0 ? '+' : ''}{formatMoney(n)}</span>

const CONTACT_COLS: Array<{ id: ContactCol; label: string; width?: number; align?: 'right' }> = [
  { id: 'contact', label: 'Контакт' },
  { id: 'phone', label: 'Телефон', width: 260 },
  { id: 'companies', label: 'Компанії', width: 280 },
  { id: 'balance', label: 'Баланс', width: 140, align: 'right' },
  { id: 'sum', label: 'Сума замовлень', width: 160, align: 'right' },
  { id: 'orders', label: 'Замовлень', width: 110, align: 'right' },
  { id: 'last', label: 'Останнє', width: 120 },
  { id: 'manager', label: 'Менеджер', width: 160 },
]
const COMPANY_COLS: Array<{ id: CompanyCol; label: string; width?: number; align?: 'right' }> = [
  { id: 'company', label: 'Компанія' },
  { id: 'code', label: 'ЄДРПОУ / ІПН', width: 130 },
  { id: 'contact', label: 'Основний контакт', width: 220 },
  { id: 'edo', label: 'ЕДО', width: 70 },
  { id: 'contract', label: 'Договір', width: 120 },
  { id: 'balance', label: 'Баланс', width: 140, align: 'right' },
  { id: 'sum', label: 'Сума замовлень', width: 160, align: 'right' },
  { id: 'orders', label: 'Замовлень', width: 110, align: 'right' },
  { id: 'manager', label: 'Менеджер', width: 160 },
]

/**
 * «Клієнти» (/clients, Clients-Contacts / Clients-Companies / Clients-Empty): contacts and companies in one
 * journal with tabs, filters only in the right panel, portions with «Завантажити ще».
 */
export function ClientsPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const store = useClientsStore()
  const { tab, filters, hidden } = store
  const tabsQ = useClientTabs()
  const saveTabs = useSaveClientTabs()
  const custom = tabsQ.data ?? []
  const current = custom.find((t) => t.id === tab)
  const kind: ClientKind = tab === 'companies' ? 'companies' : tab === 'contacts' ? 'contacts' : (current?.kind ?? 'contacts')
  const q = useClientList(kind, tab, filters)
  const counts = useClientCounts(['contacts', 'companies', ...custom.map((t) => t.id)], filters)
  const items = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data])
  const total = q.data?.pages[0]?.total ?? 0
  const ids = useMemo(() => items.map((x) => x.id), [items])
  const sel = useSelection(ids, tab)
  const selected = items.filter((x) => sel.selected.includes(x.id))
  const [panel, setPanel] = useState(false)
  const [merge, setMerge] = useState<[string, string] | null>(null)
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const virt = useVirtualRows({ el: scroller, count: items.length, rowH: ROW_H, offset: THEAD })
  const canMore = q.hasNextPage && !q.isFetchingNextPage
  useEffect(() => {
    if (virt.nearEnd && canMore) void q.fetchNextPage()
  }, [virt.nearEnd, canMore, q])
  useEffect(() => {
    if (tabsQ.data && tab !== 'contacts' && tab !== 'companies' && !current) store.setTab('contacts')
  }, [tabsQ.data, tab, current, store])

  const cols = (kind === 'contacts' ? CONTACT_COLS : COMPANY_COLS).filter((c) => !(hidden[kind] as string[]).includes(c.id))
  const open = (id: string) => navigate(`/clients/${kind}/${id}`)
  const active = [filters.q, filters.balance !== 'all', filters.companies !== 'all', filters.archived].filter(Boolean).length
  const canMerge = kind === 'contacts' && selected.length === 2
  const archive = async () => {
    for (const x of selected) await archiveClient(kind, x.id)
    toast.success(selected.length === 1 ? `«${selected[0].name}» перенесено в архів` : `${selected.length} записи перенесено в архів`, { description: 'Історія замовлень лишається' })
    sel.clear()
    await qc.invalidateQueries({ queryKey: ['clients'] })
  }

  return (
    <>
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        <Button onClick={() => navigate(`/clients/new?kind=${kind === 'companies' ? 'company' : 'contact'}`)}>
          <Plus />
          {kind === 'companies' ? 'Нова компанія' : 'Новий контакт'}
        </Button>
        <Button variant="outline" onClick={() => navigate(`/clients/new?kind=${kind === 'companies' ? 'contact' : 'company'}`)}>
          {kind === 'companies' ? <UserRoundPlus /> : <Building2 />}
          {kind === 'companies' ? 'Новий контакт' : 'Нова компанія'}
        </Button>
        <div role="tablist" aria-label="Вкладки клієнтів" className="inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-[3px]">
          {[{ id: 'contacts', name: 'Контакти' }, { id: 'companies', name: 'Компанії' }, ...custom].map((t) => (
            <TabButton
              key={t.id}
              label={t.name}
              count={counts[t.id]}
              on={tab === t.id}
              onClick={() => store.setTab(t.id)}
              onDelete={'kind' in t ? () => saveTabs.mutate(custom.filter((x) => x.id !== t.id)) : undefined}
            />
          ))}
          <NewTabButton onCreate={(t) => (saveTabs.mutate([...custom, t]), store.setTab(t.id))} />
        </div>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Обʼєднати дублікати" title={canMerge ? 'Обʼєднати дублікати' : 'Виберіть 2 контакти'} disabled={!canMerge} onClick={() => setMerge([selected[0].id, selected[1].id])}>
            <Merge />
          </Button>
          <Button variant="ghost" size="icon" aria-label="В архів" title="В архів" disabled={!selected.length} onClick={() => void archive()}>
            <Archive />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Хронологія змін" title="Хронологія змін" disabled={selected.length !== 1} onClick={() => notImplemented('Хронологія змін клієнта')}>
            <RotateCcw />
          </Button>
        </div>
      </div>

      <ContextMenu>
        <ContextMenuTrigger asChild>
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card" aria-busy={!q.data || undefined}>
            <div ref={setScroller} className="relative min-h-0 flex-1 overflow-auto">
              <table className="tbl num w-full table-fixed border-collapse text-sm" aria-multiselectable="true">
                <colgroup>
                  {cols.map((c) => (
                    <col key={c.id} style={c.width ? { width: c.width } : undefined} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    {cols.map((c) => (
                      <th key={c.id} className={cn('sticky top-0 z-[1] h-10 border-b bg-muted px-3 text-[13px] font-medium whitespace-nowrap text-muted-foreground', c.align === 'right' ? 'text-right' : 'text-left')}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {!q.data &&
                    Array.from({ length: 10 }, (_, i) => (
                      <tr key={i} style={{ height: ROW_H }} className="[&>td]:border-b [&>td]:px-3">
                        {cols.map((c) => (
                          <td key={c.id}>
                            <Skeleton className="h-3 w-3/4" />
                          </td>
                        ))}
                      </tr>
                    ))}
                  {virt.padTop > 0 && <tr aria-hidden style={{ height: virt.padTop }} />}
                  {items.slice(virt.start, virt.end).map((x) => {
                    const isSel = sel.selected.includes(x.id)
                    return (
                      <tr
                        key={x.id}
                        data-id={x.id}
                        aria-selected={isSel}
                        tabIndex={-1}
                        style={{ height: ROW_H }}
                        onClick={(e) => sel.click(x.id, e)}
                        onDoubleClick={() => open(x.id)}
                        onKeyDown={(e) => e.key === 'Enter' && open(x.id)}
                        onContextMenu={() => !isSel && sel.selectOnly(x.id)}
                        className={cn('cursor-default select-none [&>td]:border-b [&>td]:px-3', isSel ? '[&>td]:bg-accent [&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]' : 'hover:[&>td]:bg-accent/60')}
                      >
                        {cols.map((c) => (
                          <td key={c.id} className={cn('min-w-0 overflow-hidden', c.align === 'right' && 'text-right')}>
                            {kind === 'contacts' ? <ContactCell row={x as ContactRow} col={c.id as ContactCol} /> : <CompanyCell row={x as CompanyRow} col={c.id as CompanyCol} />}
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                  {virt.padBottom > 0 && <tr aria-hidden style={{ height: virt.padBottom }} />}
                </tbody>
              </table>
              {q.data && total === 0 && (
                <div role="status" className="absolute inset-x-0 top-10 bottom-0 grid place-items-center bg-card/85">
                  <div className="flex max-w-[420px] flex-col items-center gap-3 text-center">
                    <div className="grid size-16 place-items-center rounded-full bg-muted text-muted-foreground">
                      <SearchX className="size-7" />
                    </div>
                    <h2 className="m-0 text-base font-semibold">{active ? 'Нічого не знайдено' : kind === 'contacts' ? 'Ще немає контактів' : 'Ще немає компаній'}</h2>
                    <p className="m-0 text-muted-foreground">{active ? `За запитом${filters.q ? ` «${filters.q}»` : ''} ${kind === 'contacts' ? 'контактів' : 'компаній'} немає.` : 'Створіть першого клієнта.'}</p>
                    <div className="flex gap-2">
                      {active > 0 && (
                        <Button variant="outline" onClick={store.reset}>
                          <RefreshCw />
                          Скинути фільтри
                        </Button>
                      )}
                      <Button onClick={() => navigate(`/clients/new?kind=${kind === 'companies' ? 'company' : 'contact'}${filters.q ? `&name=${encodeURIComponent(filters.q)}` : ''}`)}>
                        <Plus />
                        {kind === 'companies' ? 'Нова компанія' : 'Новий контакт'}
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
            <JournalFooter
              total={total}
              forms={kind === 'contacts' ? ['контакт', 'контакти', 'контактів'] : ['компанія', 'компанії', 'компаній']}
              loading={!q.data}
              hasMore={Boolean(q.hasNextPage)}
              fetchingMore={q.isFetchingNextPage}
              onMore={() => void q.fetchNextPage()}
            />
          </section>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-64">
          {selected.length === 1 && (
            <>
              <ContextMenuItem onSelect={() => open(selected[0].id)}>
                <ExternalLink />
                Відкрити
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => navigate('/orders/new')}>
                <Plus />
                Нове замовлення
              </ContextMenuItem>
            </>
          )}
          {canMerge && (
            <ContextMenuItem onSelect={() => setMerge([selected[0].id, selected[1].id])}>
              <Merge />
              Обʼєднати дублікати…
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
          <ContextMenuItem disabled={!selected.length} onSelect={() => void archive()}>
            <Archive />
            В архів
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>

      <RailStack tabs={[{ label: 'Фільтри й налаштування', badge: active || undefined, onClick: () => setPanel(true) }]} />
      <FilterPanel context="Клієнти" open={panel} onOpenChange={setPanel} defaultSection="search" onReset={store.reset} showLabel={`Показати ${formatInt(total)}`}>
        <FilterSection value="search" title="Пошук" summary={filters.q || 'Усі'} changed={Boolean(filters.q)}>
          <Field label="ПІБ, телефон, назва, ЄДРПОУ, email">
            <Input value={filters.q ?? ''} onChange={(e) => store.setFilters({ q: e.target.value })} aria-label="Пошук клієнтів" />
          </Field>
        </FilterSection>
        <FilterSection value="balance" title="Баланс" summary={filters.balance === 'debt' ? 'З боргом' : filters.balance === 'overpaid' ? 'З переплатою' : 'Усі'} changed={filters.balance !== 'all'}>
          <Segmented
            ariaLabel="Баланс"
            value={filters.balance ?? 'all'}
            onChange={(v) => store.setFilters({ balance: v })}
            className="w-full [&>button]:flex-1 [&>button]:justify-center"
            options={[
              { value: 'all', label: 'Усі' },
              { value: 'debt', label: 'Борг' },
              { value: 'overpaid', label: 'Переплата' },
            ]}
          />
        </FilterSection>
        {kind === 'contacts' && (
          <FilterSection value="companies" title="Компанії" summary={filters.companies === 'with' ? 'З компаніями' : filters.companies === 'personal' ? 'Особисто' : 'Усі'} changed={filters.companies !== 'all'}>
            <Segmented
              ariaLabel="Компанії"
              value={filters.companies ?? 'all'}
              onChange={(v) => store.setFilters({ companies: v })}
              className="w-full [&>button]:flex-1 [&>button]:justify-center"
              options={[
                { value: 'all', label: 'Усі' },
                { value: 'with', label: 'З компаніями' },
                { value: 'personal', label: 'Особисто' },
              ]}
            />
          </FilterSection>
        )}
        <FilterSection value="archive" title="Архів" summary={filters.archived ? 'Архівні' : 'Активні'} changed={Boolean(filters.archived)}>
          <label className="flex items-center justify-between text-[13px]">
            Показати архівні
            <Switch checked={Boolean(filters.archived)} onCheckedChange={(v) => store.setFilters({ archived: v })} />
          </label>
        </FilterSection>
        <FilterSection value="settings" title="Налаштування" summary={`Колонки: ${cols.length}`} changed={false}>
          <span className="anno">Колонки</span>
          {(kind === 'contacts' ? CONTACT_COLS : COMPANY_COLS).slice(1).map((c) => (
            <label key={c.id} className="flex min-h-7 cursor-pointer items-center gap-2.5 text-[13px]">
              <Checkbox checked={!(hidden[kind] as string[]).includes(c.id)} onCheckedChange={() => store.toggleCol(kind, c.id)} />
              {c.label}
            </label>
          ))}
        </FilterSection>
      </FilterPanel>

      {merge && <MergeContactsDialog ids={merge} onOpenChange={(v) => !v && setMerge(null)} onMerged={() => (setMerge(null), sel.clear(), void qc.invalidateQueries({ queryKey: ['clients'] }))} />}
    </>
  )
}

function ContactCell({ row, col }: { row: ContactRow; col: ContactCol }) {
  const navigate = useNavigate()
  switch (col) {
    case 'contact':
      return (
        <span className="flex min-w-0 items-center gap-2.5">
          <ClientAvatar name={row.name} duplicate={Boolean(row.duplicate_of)} />
          <span className="truncate font-medium">{row.name}</span>
          {row.duplicate_of && (
            <button type="button" aria-label="Відкрити схожий запис" title="Можливий дубль — відкрити схожий запис" onClick={(e) => (e.stopPropagation(), navigate(`/clients/contacts/${row.duplicate_of}`))} className="grid flex-none cursor-pointer place-items-center border-none bg-transparent p-0 text-destructive">
              <ArrowRight className="size-4" />
            </button>
          )}
        </span>
      )
    case 'phone':
      return (
        <span className="flex items-center justify-between gap-2">
          <span className="truncate">{phoneFmt(row.phone)}</span>
          <Messengers kinds={row.messengers} phone={row.phone} telegram={row.telegram} />
        </span>
      )
    case 'companies':
      return row.main_company ? (
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate rounded-md border px-2 py-0.5 text-xs">{row.main_company}</span>
          {row.companies_extra > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-muted px-1 text-[11px] text-muted-foreground">+{row.companies_extra}</span>}
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">особисто</span>
      )
    case 'balance':
      return money(row.balance)
    case 'sum':
      return formatMoney(row.orders_sum)
    case 'orders':
      return formatInt(row.orders_count)
    case 'last':
      return row.last_order_at ? new Date(row.last_order_at).toLocaleDateString('uk-UA') : '—'
    case 'manager':
      return <span className="truncate">{row.manager_name ?? '—'}</span>
  }
}

function CompanyCell({ row, col }: { row: CompanyRow; col: CompanyCol }) {
  switch (col) {
    case 'company': {
      const m = row.name.match(/^(ТОВ|ФОП|ГО|АТ|ПП|КП|ПрАТ)\s+(.+)$/u)
      return (
        <span className="flex min-w-0 items-center gap-2.5">
          <ClientAvatar name={row.name} company duplicate={Boolean(row.duplicate_of)} />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">
              {m ? (
                <>
                  <span className="font-normal text-muted-foreground">{m[1]} </span>
                  {m[2]}
                </>
              ) : (
                row.name
              )}
            </span>
            {row.source && <span className="truncate text-xs text-muted-foreground">{row.source}</span>}
          </span>
        </span>
      )
    }
    case 'code':
      return <span className="mono">{row.code ?? '—'}</span>
    case 'contact':
      return row.main_contact ? (
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">{row.main_contact}</span>
          {row.contacts_extra > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-muted px-1 text-[11px] text-muted-foreground">+{row.contacts_extra}</span>}
        </span>
      ) : (
        <span className="rounded-sm bg-destructive-soft px-1.5 py-0.5 text-xs font-medium text-destructive">Немає контакту</span>
      )
    case 'edo':
      return row.edo ? <span className="text-success">✓</span> : <span className="text-muted-foreground">—</span>
    case 'contract':
      return row.contract ?? <span className="text-muted-foreground">—</span>
    case 'balance':
      return money(row.balance)
    case 'sum':
      return formatMoney(row.orders_sum)
    case 'orders':
      return formatInt(row.orders_count)
    case 'manager':
      return <span className="truncate">{row.manager_name ?? '—'}</span>
  }
}

function TabButton({ label, count, on, onClick, onDelete }: { label: string; count?: number; on: boolean; onClick: () => void; onDelete?: () => void }) {
  const btn = (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      onClick={onClick}
      className={cn('inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-md border-none px-2.5 text-[13px] font-medium whitespace-nowrap text-muted-foreground', on ? 'bg-background text-foreground shadow-xs' : 'bg-transparent hover:text-foreground')}
    >
      {label}
      <span className="num inline-flex h-[18px] min-w-[22px] items-center justify-center rounded-full bg-foreground/8 px-1.5 text-[11px] text-muted-foreground">{count === undefined ? '…' : formatInt(count)}</span>
    </button>
  )
  if (!onDelete) return btn
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{btn}</ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <ContextMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 />
          Видалити вкладку
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** «+» → a saved filter as a tab (e.g. «З боргом»). */
function NewTabButton({ onCreate }: { onCreate: (t: ClientTab) => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<ClientKind>('contacts')
  const [balance, setBalance] = useState<'all' | 'debt' | 'overpaid'>('debt')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Нова вкладка" className="grid size-[30px] cursor-pointer place-items-center rounded-md border-none bg-transparent text-muted-foreground hover:text-foreground">
          <Plus className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-3 p-4">
        <span className="text-base font-semibold">Нова вкладка</span>
        <Field label="Назва">
          <Input autoFocus maxLength={24} value={name} onChange={(e) => setName(e.target.value)} aria-label="Назва вкладки" />
        </Field>
        <Field label="Записи" plain>
          <Segmented ariaLabel="Записи" value={kind} onChange={setKind} options={[{ value: 'contacts', label: 'Контакти' }, { value: 'companies', label: 'Компанії' }]} />
        </Field>
        <Field label="Баланс" plain>
          <Segmented ariaLabel="Баланс вкладки" value={balance} onChange={setBalance} options={[{ value: 'all', label: 'Усі' }, { value: 'debt', label: 'Борг' }, { value: 'overpaid', label: 'Переплата' }]} />
        </Field>
        <div className="flex gap-2">
          <Button
            disabled={!name.trim()}
            onClick={() => {
              onCreate({ id: `ctab-${Date.now().toString(36)}`, name: name.trim(), kind, filter: { ...defaultClientFilters(), balance }, order: 99 })
              setOpen(false)
              setName('')
            }}
          >
            Створити
          </Button>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Скасувати
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

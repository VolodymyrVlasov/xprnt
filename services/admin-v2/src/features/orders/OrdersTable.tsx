import { useTable } from '@tanstack/react-table'
import { ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleAlert, LifeBuoy, Plus, RefreshCw, SearchX, WifiOff } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api'
import { now } from '@/lib/clock'
import { formatInt, plural } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'
import type { Order, OrderColumnId } from '@/types'

import { DeadlineCell } from './cells'
import { deadlineInfo } from './deadline'
import { COLUMN_META, journalColumns, journalFeatures } from './columns'
import type { JournalSort } from './filters'
import { type JournalLayout, ROW_MIN } from './useJournalLayout'

const EMPTY: Order[] = []

export interface OrdersTableProps {
  wrapperRef: (el: HTMLDivElement | null) => void
  layout: JournalLayout
  columns: OrderColumnId[]
  newOrders: Order[] | undefined
  newExpanded: boolean
  onToggleNew: () => void
  received: Order[] | undefined
  total: number
  allTotal: number
  page: number
  onPage: (p: number) => void
  sort: JournalSort
  onSort: (s: JournalSort) => void
  state: 'loading' | 'ready' | 'empty' | 'error'
  error: unknown
  onRetry: () => void
  emptyText: { hasFilters: boolean; text: string }
  onResetFilters: () => void
  onNewOrder: (() => void) | null
  selected: string[]
  highlight: string[]
  onRowClick: (o: Order, e: React.MouseEvent) => void
  onRowOpen: (o: Order) => void
  onRowContext: (o: Order) => void
}

/** Journal table: «Нові замовлення» + «Замовлення» in one table with a shared header (Orders-Table). */
export function OrdersTable(p: OrdersTableProps) {
  const [tick, setTick] = useState(0)
  // urgency countdowns move with the clock
  useEffect(() => {
    const t = window.setInterval(() => setTick((x) => x + 1), 30_000)
    return () => window.clearInterval(t)
  }, [])
  const at = now()
  void tick

  const newRows = p.newOrders ?? EMPTY
  const recRows = p.received ?? EMPTY
  const data = useMemo(() => [...newRows, ...recRows], [newRows, recRows])
  const visibility = useMemo(
    () => Object.fromEntries((Object.keys(COLUMN_META) as OrderColumnId[]).map((id) => [id, p.columns.includes(id)])),
    [p.columns],
  )
  const table = useTable({
    features: journalFeatures,
    columns: journalColumns,
    data,
    getRowId: (o) => o.id,
    state: { columnVisibility: visibility, columnOrder: p.columns },
  })
  const rows = table.getRowModel().rows
  const byId = new Map(rows.map((r) => [r.id, r]))
  const leaf = table.getVisibleLeafColumns()
  const colCount = leaf.length
  const newCount = newRows.length
  const shownNew = p.newExpanded ? newRows : newRows.slice(0, 3)
  const rowH = p.layout.rowH
  const lastPage = Math.max(1, Math.ceil(p.total / p.layout.pageSize))

  const colgroup = (
    <colgroup>
      {leaf.map((c) => {
        const w = COLUMN_META[c.id as OrderColumnId].width
        return <col key={c.id} style={w ? { width: w } : undefined} />
      })}
    </colgroup>
  )

  const renderRow = (o: Order, isNew: boolean, h: number) => {
    const row = byId.get(o.id)
    if (!row) return null
    const info = deadlineInfo(o, at)
    const sel = p.selected.includes(o.id)
    const hot = info.kind === 'today' || info.kind === 'overdue'
    return (
      <tr
        key={o.id}
        data-id={o.id}
        aria-selected={sel}
        tabIndex={-1}
        onClick={(e) => p.onRowClick(o, e)}
        onDoubleClick={() => p.onRowOpen(o)}
        onContextMenu={() => p.onRowContext(o)}
        style={{ height: h }}
        className={cn(
          'cursor-default select-none [&>td]:border-b [&>td]:px-3 [&>td]:py-1.5 [&>td]:align-middle',
          isNew && '[&>td]:bg-info-soft [&>td:first-child]:shadow-[inset_3px_0_0_var(--info)]',
          sel && !hot && info.kind !== 'urgent' && '[&>td]:bg-accent',
          sel && '[&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]',
          hot && '[&>td]:bg-destructive-soft',
          info.kind === 'urgent' && 'row-urgent',
          p.highlight.includes(o.id) && 'row-flash',
          !sel && !hot && !isNew && info.kind !== 'urgent' && 'hover:[&>td]:bg-accent/60',
        )}
      >
        {row.getVisibleCells().map((cell) => {
          const meta = COLUMN_META[cell.column.id as OrderColumnId]
          return (
            <td key={cell.id} className={cn('min-w-0 overflow-hidden', meta.align === 'right' && 'text-right', meta.align === 'center' && 'text-center')}>
              {cell.column.id === 'deadline' ? <DeadlineCell order={o} info={info} /> : <table.FlexRender cell={cell} />}
            </td>
          )
        })}
      </tr>
    )
  }

  const sortHeader = (id: OrderColumnId) => {
    const isCreated = id === 'number'
    const isDeadline = id === 'deadline'
    if (!isCreated && !isDeadline) return null
    const active = isCreated ? p.sort.startsWith('created') : p.sort.startsWith('deadline')
    const desc = p.sort.endsWith('desc')
    const Icon = !active ? ArrowUpDown : desc ? ChevronDown : ChevronUp
    return { active, Icon, next: (isCreated ? (active && desc ? 'created_asc' : 'created_desc') : active && !desc ? 'deadline_desc' : 'deadline_asc') as JournalSort }
  }

  const skeletonRows = Math.max(5, p.layout.capacity)
  const showOverlay = p.state === 'empty' || p.state === 'error'

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card" aria-busy={p.state === 'loading' || undefined}>
      <div ref={p.wrapperRef} className={cn('relative min-h-0 flex-1', showOverlay ? 'overflow-hidden' : 'overflow-auto')}>
        <table className="num w-full table-fixed border-collapse text-sm" aria-multiselectable="true">
          {colgroup}
          <thead>
            <tr>
              {leaf.map((c) => {
                const id = c.id as OrderColumnId
                const meta = COLUMN_META[id]
                const s = sortHeader(id)
                return (
                  <th
                    key={c.id}
                    title={id === 'payment' ? 'Стан оплати' : undefined}
                    aria-sort={s?.active ? (p.sort.endsWith('desc') ? 'descending' : 'ascending') : undefined}
                    className={cn(
                      'sticky top-0 z-[1] h-10 border-b bg-muted px-3 text-[13px] leading-[18px] font-medium whitespace-nowrap text-muted-foreground',
                      meta.align === 'right' ? 'text-right' : meta.align === 'center' ? 'text-center' : 'text-left',
                    )}
                  >
                    {s ? (
                      <button type="button" onClick={() => p.onSort(s.next)} className="inline-flex cursor-pointer items-center gap-1 border-none bg-transparent p-0 font-medium text-inherit hover:text-foreground">
                        {id === 'number' ? 'Замовлення · створено' : 'Дедлайн'}
                        <s.Icon className={cn('size-3.5', s.active && 'text-foreground')} />
                      </button>
                    ) : id === 'payment' ? (
                      'Опл.'
                    ) : (
                      meta.label.replace(' (ТТН)', '')
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>

          {p.state === 'loading' || showOverlay ? (
            <tbody>
              {Array.from({ length: skeletonRows }, (_, i) => (
                <tr key={i} style={{ height: rowH }} className="[&>td]:border-b [&>td]:px-3">
                  {leaf.map((c, j) => (
                    <td key={c.id}>
                      <Skeleton className={cn('h-3', p.state !== 'loading' && 'animate-none', j === 0 ? 'mx-auto size-6 rounded-full' : 'w-3/4')} />
                      {j > 0 && j < 3 && <Skeleton className={cn('mt-2 h-2.5 w-1/2', p.state !== 'loading' && 'animate-none')} />}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ) : (
            <tbody>
              {/* ---- «Нові замовлення» ---- */}
              <tr className="[&>td]:h-9 [&>td]:border-b [&>td]:bg-muted [&>td]:px-3 [&>td]:text-[13px]">
                <td colSpan={colCount}>
                  <div className="flex items-center gap-2">
                    {newCount ? <span className="dot-live" /> : <span className="size-2 rounded-full bg-input" />}
                    <span className="font-semibold">Нові замовлення</span>
                    <span
                      className={cn(
                        'num inline-flex h-[22px] items-center rounded-sm px-2 text-xs font-medium',
                        newCount ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground',
                      )}
                    >
                      {newCount}
                    </span>
                    <span className="truncate text-xs leading-4 text-muted-foreground">
                      {!newCount
                        ? 'Нових необроблених замовлень немає — щойно надійде нове, воно зʼявиться тут'
                        : newCount <= 3
                          ? 'з сайту, ще не прийняті менеджером'
                          : `з сайту, ще не прийняті менеджером · ${p.newExpanded ? `показано всі ${newCount}` : `показано 3 з ${newCount}`}`}
                    </span>
                  </div>
                </td>
              </tr>
              {p.layout.newScroll ? (
                <tr>
                  <td colSpan={colCount} className="border-b p-0">
                    <div className="overflow-auto" style={{ maxHeight: p.layout.newShown * rowH }}>
                      <table className="num w-full table-fixed border-collapse text-sm">
                        {colgroup}
                        <tbody>{shownNew.map((o) => renderRow(o, true, rowH))}</tbody>
                      </table>
                    </div>
                  </td>
                </tr>
              ) : (
                shownNew.map((o) => renderRow(o, true, rowH))
              )}
              {p.layout.showMoreRow && (
                <tr className="[&>td]:h-9 [&>td]:border-b [&>td]:bg-info-soft [&>td]:p-0">
                  <td colSpan={colCount}>
                    <button
                      type="button"
                      aria-expanded={p.newExpanded}
                      onClick={p.onToggleNew}
                      className="flex h-9 w-full cursor-pointer items-center justify-center gap-2.5 border-none bg-transparent text-[13px] leading-[18px] font-medium text-primary hover:bg-primary/8"
                    >
                      {p.newExpanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                      <span className="underline decoration-primary/40 underline-offset-[3px]">
                        {p.newExpanded
                          ? 'Згорнути до 3 найновіших'
                          : `Показати ще ${newCount - 3} ${plural(newCount - 3, ['нове замовлення', 'нових замовлення', 'нових замовлень'])}`}
                      </span>
                      {p.newExpanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                    </button>
                  </td>
                </tr>
              )}

              {/* ---- «Замовлення» ---- */}
              <tr className="[&>td]:h-9 [&>td]:border-b [&>td]:bg-muted [&>td]:px-3 [&>td]:text-[13px]">
                <td colSpan={colCount}>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">Замовлення</span>
                    <span className="num text-xs leading-4 text-muted-foreground">{formatInt(p.total)}</span>
                  </div>
                </td>
              </tr>
              {recRows.map((o) => renderRow(o, false, recRows.length < p.layout.pageSize ? ROW_MIN : rowH))}
            </tbody>
          )}
        </table>

        {showOverlay && (
          <div role="status" className="absolute inset-x-0 top-10 bottom-0 grid place-items-center bg-card/85">
            {p.state === 'error' ? (
              <ErrorOverlay error={p.error} onRetry={p.onRetry} />
            ) : (
              <div className="flex max-w-[420px] flex-col items-center gap-3 text-center">
                <div className="grid size-16 place-items-center rounded-full bg-muted text-muted-foreground">
                  <SearchX className="size-7" />
                </div>
                <h2 className="m-0 text-base leading-6 font-semibold">{p.emptyText.hasFilters ? 'Немає замовлень за вибраними критеріями' : 'Ще немає замовлень'}</h2>
                <p className="m-0 text-muted-foreground">{p.emptyText.text}</p>
                <div className="mt-1 flex items-center gap-2">
                  {p.emptyText.hasFilters && (
                    <Button variant="outline" onClick={p.onResetFilters}>
                      <RefreshCw />
                      Скинути фільтри
                    </Button>
                  )}
                  {p.onNewOrder && (
                    <Button onClick={p.onNewOrder}>
                      <Plus />
                      Нове замовлення
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {p.state !== 'error' && (
        <nav aria-label="Сторінки" className="flex h-12 flex-none items-center justify-between gap-3 border-t px-4 text-[13px] text-muted-foreground">
          {p.state === 'loading' ? (
            <>
              <Skeleton className="h-3 w-36" />
              <Skeleton className="h-6 w-40" />
            </>
          ) : (
            <>
              <span className="num">
                {p.state === 'empty'
                  ? `0 з ${formatInt(p.allTotal)} замовлень`
                  : `${formatInt((p.page - 1) * p.layout.pageSize + 1)}–${formatInt((p.page - 1) * p.layout.pageSize + recRows.length)} з ${formatInt(p.total)} ${plural(p.total, ['замовлення', 'замовлень', 'замовлень'])}`}
              </span>
              <Pagination page={p.page} last={p.state === 'empty' ? 1 : lastPage} onPage={p.onPage} disabled={p.state === 'empty'} />
            </>
          )}
        </nav>
      )}
    </section>
  )
}

function Pagination({ page, last, onPage, disabled }: { page: number; last: number; onPage: (p: number) => void; disabled?: boolean }) {
  const pages: Array<number | '…'> = []
  const push = (x: number | '…') => pages[pages.length - 1] !== x && pages.push(x)
  for (let i = 1; i <= last; i++) {
    if (i === 1 || i === last || Math.abs(i - page) <= 1 || (page <= 3 && i <= 3)) push(i)
    else push('…')
  }
  return (
    <div className="flex items-center gap-1">
      <Button variant="outline" size="icon-sm" aria-label="Попередня сторінка" disabled={disabled || page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft />
      </Button>
      {!disabled &&
        pages.map((x, i) =>
          x === '…' ? (
            <span key={`e${i}`} className="px-1 text-muted-foreground">
              …
            </span>
          ) : (
            <Button
              key={x}
              variant="ghost"
              size="sm"
              aria-current={x === page ? 'page' : undefined}
              onClick={() => onPage(x)}
              className={cn('num min-w-8 px-2', x === page && 'bg-secondary text-secondary-foreground')}
            >
              {x}
            </Button>
          ),
        )}
      <Button variant="outline" size="icon-sm" aria-label="Наступна сторінка" disabled={disabled || page >= last} onClick={() => onPage(page + 1)}>
        <ChevronRight />
      </Button>
    </div>
  )
}

const RETRY_DELAYS = [5, 15, 30]

/** Orders-Error: code + time, auto-retry 3× (5, 15, 30 s), offline state. */
function ErrorOverlay({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const [attempt, setAttempt] = useState(0)
  const [left, setLeft] = useState(RETRY_DELAYS[0])
  const [online, setOnline] = useState(navigator.onLine)
  const [stamp] = useState(() => now())

  useEffect(() => {
    const on = () => {
      setOnline(true)
      onRetry()
    }
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [onRetry])

  useEffect(() => {
    if (attempt >= RETRY_DELAYS.length || !online) return
    const t = window.setTimeout(() => {
      if (left > 1) return setLeft(left - 1)
      onRetry()
      const next = attempt + 1
      setAttempt(next)
      setLeft(RETRY_DELAYS[next] ?? 0)
    }, 1000)
    return () => window.clearTimeout(t)
  }, [left, attempt, online, onRetry])

  if (!online)
    return (
      <div className="flex max-w-[460px] flex-col items-center gap-3 text-center">
        <div className="grid size-16 place-items-center rounded-full bg-muted text-muted-foreground">
          <WifiOff className="size-7" />
        </div>
        <h2 className="m-0 text-base leading-6 font-semibold">Немає зʼєднання з інтернетом</h2>
        <p className="m-0 text-muted-foreground">Щойно мережа повернеться, журнал оновиться автоматично.</p>
      </div>
    )

  const code = error instanceof ApiError ? `ORD-${error.status || '000'}` : 'ORD-000'
  return (
    <div className="flex max-w-[460px] flex-col items-center gap-3 text-center">
      <div className="grid size-16 place-items-center rounded-full bg-destructive-soft text-destructive">
        <CircleAlert className="size-7" />
      </div>
      <h2 className="m-0 text-base leading-6 font-semibold">Не вдалося завантажити замовлення</h2>
      <p className="m-0 text-muted-foreground">
        Сервер не відповів вчасно. Ваші фільтри збережено — спробуйте ще раз або повідомте підтримку, якщо помилка повторюється.
      </p>
      <span className="mono text-xs font-normal text-muted-foreground">
        {code} · {stamp.toLocaleDateString('uk-UA')} {stamp.toLocaleTimeString('uk-UA')}
      </span>
      <div className="mt-1 flex items-center gap-2">
        <Button variant="outline" onClick={() => notImplemented(`Повідомлення в підтримку з кодом ${code}`)}>
          <LifeBuoy />
          Повідомити в підтримку
        </Button>
        <Button
          onClick={() => {
            setAttempt(RETRY_DELAYS.length)
            onRetry()
          }}
        >
          <RefreshCw />
          Спробувати ще раз
        </Button>
      </div>
      <span className="num text-xs text-muted-foreground">
        {attempt < RETRY_DELAYS.length ? `Повторна спроба через ${left} с · спроба ${attempt + 1} з ${RETRY_DELAYS.length}` : 'Автоматичні спроби вичерпано — повторіть вручну'}
      </span>
    </div>
  )
}


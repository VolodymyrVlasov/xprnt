import { useDraggable } from '@dnd-kit/core'
import { ArrowUpDown, ChevronDown, ChevronUp, CircleAlert, LoaderCircle, Printer, RefreshCw, SearchX } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'

import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useBranchScope } from '@/features/branches/scope'
import { formatInt, plural } from '@/lib/format'
import { rowPress } from '@/lib/rowPress'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'

import { EquipPicture } from './EquipIcon'
import type { EquipSort } from './filters'
import type { EquipmentRow, EquipmentStatus } from './types'

export function StatusChip({ status }: { status: EquipmentStatus }) {
  return (
    <span className={cn('inline-flex h-5 items-center rounded-[4px] px-1.5 text-xs font-medium whitespace-nowrap', status === 'working' ? 'bg-success-soft text-success' : 'bg-destructive-soft text-destructive')}>
      {status === 'working' ? 'Працює' : 'Ремонт'}
    </span>
  )
}

const chip = 'inline-flex h-6 flex-none items-center rounded-[5px] border bg-background px-2 text-xs whitespace-nowrap'

/** Option chips in card order; what does not fit becomes «+N» with the rest in a tooltip. */
function OptionChips({ names }: { names: string[] }) {
  const box = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(names.length)
  useLayoutEffect(() => {
    const el = box.current
    const m = measure.current
    if (!el || !m) return
    const calc = () => {
      const widths = Array.from(m.children).map((c) => (c as HTMLElement).offsetWidth)
      const avail = el.clientWidth
      const gap = 4
      const bubble = 34
      let used = 0
      let n = 0
      for (let i = 0; i < widths.length; i++) {
        const need = used + (n ? gap : 0) + widths[i]
        const rest = widths.length - i - 1
        if (need + (rest ? gap + bubble : 0) > avail) break
        used = need
        n++
      }
      setFit(Math.max(1, n))
    }
    calc()
    const ro = new ResizeObserver(calc)
    ro.observe(el)
    return () => ro.disconnect()
  }, [names])
  const shown = names.slice(0, fit)
  const rest = names.slice(fit)
  return (
    <div ref={box} className="relative flex min-w-0 items-center gap-1 overflow-hidden">
      <div ref={measure} aria-hidden className="pointer-events-none invisible absolute flex gap-1">
        {names.map((n, i) => (
          <span key={i} className={chip}>
            {n}
          </span>
        ))}
      </div>
      {shown.map((n, i) => (
        <span key={i} className={chip}>
          {n}
        </span>
      ))}
      {rest.length > 0 && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="num inline-flex h-[18px] min-w-[18px] flex-none items-center justify-center rounded-full bg-foreground/10 px-[5px] text-[11px] font-semibold text-muted-foreground">+{rest.length}</span>
          </TooltipTrigger>
          <TooltipContent>{rest.join(' · ')}</TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}

function Row({ r, selected, dragging, canDrag, onClick, onOpen, onContext }: { r: EquipmentRow; selected: boolean; dragging: boolean; canDrag: boolean; onClick: (e: React.MouseEvent) => void; onOpen: () => void; onContext: () => void }) {
  const { showBranch, nameOf } = useBranchScope()
  const phone = usePhone()
  // on a phone a finger scrolls the list
  const d = useDraggable({ id: `row:${r.id}`, disabled: !canDrag || phone })
  return (
    <tr
      ref={d.setNodeRef}
      // read-only roles: no drag attributes (dnd-kit would mark the row aria-disabled)
      {...(canDrag && !phone ? { ...d.attributes, ...d.listeners } : {})}
      role="row"
      data-id={r.id}
      aria-selected={selected}
      tabIndex={-1}
      onClick={onClick}
      onDoubleClick={onOpen}
      onContextMenu={onContext}
      {...rowPress(phone, onContext, onOpen)}
      className={cn(
        'h-[53px] cursor-default select-none [&>td]:border-b [&>td]:px-3 [&>td]:align-middle',
        selected ? '[&>td]:bg-accent [&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]' : 'hover:[&>td]:bg-accent/60',
        dragging && 'opacity-40',
      )}
    >
      <td>
        <EquipPicture imageUrl={r.imageUrl} icon={r.icon} className="size-9" iconClassName="size-4" />
      </td>
      <td className="m-l1 overflow-hidden text-sm font-medium whitespace-nowrap">
        <span className="block truncate">{r.name}</span>
      </td>
      <td className="m-w2 overflow-hidden">
        <OptionChips names={r.options} />
      </td>
      {showBranch && <td className="truncate">{nameOf(r.branchId)}</td>}
      <td className="m-r1">
        <StatusChip status={r.status} />
      </td>
    </tr>
  )
}

/** Equip-List table: Іконка · Назва · Опції · Стан; sortable by Назва and Стан; footer count + «Завантажити ще». */
export function EquipmentTable(p: {
  rows: EquipmentRow[]
  total: number
  state: 'loading' | 'ready' | 'empty' | 'error'
  hasFilters: boolean
  hasMore: boolean
  fetchingMore: boolean
  onMore: () => void
  onRetry: () => void
  onResetFilters: () => void
  sort: EquipSort
  onSort: (s: EquipSort) => void
  selected: string[]
  dragging: string[]
  canDrag: boolean
  onRowClick: (r: EquipmentRow, e: React.MouseEvent) => void
  onRowOpen: (r: EquipmentRow) => void
  onRowContext: (r: EquipmentRow) => void
}) {
  const { showBranch } = useBranchScope()
  const head = (key: 'name' | 'status', label: string) => {
    const active = p.sort.startsWith(key)
    const desc = p.sort.endsWith('desc')
    const Icon = !active ? ArrowUpDown : desc ? ChevronDown : ChevronUp
    return (
      <button
        type="button"
        onClick={() => p.onSort(`${key}_${active && !desc ? 'desc' : 'asc'}` as EquipSort)}
        className="inline-flex cursor-pointer items-center gap-1 border-none bg-transparent p-0 font-medium text-inherit hover:text-foreground"
      >
        {label}
        <Icon className={cn('size-3.5', active ? 'text-foreground' : 'opacity-0 group-hover/th:opacity-100')} />
      </button>
    )
  }
  const th = 'group/th sticky top-0 z-[1] h-10 border-b bg-muted px-3 text-left text-[13px] leading-[18px] font-medium whitespace-nowrap text-muted-foreground'
  const overlay = p.state === 'empty' || p.state === 'error'
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card" aria-busy={p.state === 'loading' || undefined}>
      <div data-journal-scroll className={cn('relative min-h-0 flex-1', overlay ? 'overflow-hidden' : 'overflow-auto')}>
        <table className="tbl mob-list w-full table-fixed border-collapse text-[13px]" aria-multiselectable="true">
          <colgroup>
            <col style={{ width: 72 }} />
            <col style={{ width: '30%' }} />
            <col />
            {showBranch && <col style={{ width: 140 }} />}
            <col style={{ width: 108 }} />
          </colgroup>
          <thead>
            <tr>
              <th className={th}>Іконка</th>
              <th className={th} aria-sort={p.sort.startsWith('name') ? (p.sort.endsWith('desc') ? 'descending' : 'ascending') : undefined}>
                {head('name', 'Назва')}
              </th>
              <th className={th}>Опції</th>
              {showBranch && <th className={th}>Філія</th>}
              <th className={th} aria-sort={p.sort.startsWith('status') ? (p.sort.endsWith('desc') ? 'descending' : 'ascending') : undefined}>
                {head('status', 'Стан')}
              </th>
            </tr>
          </thead>
          <tbody>
            {p.state === 'loading' || overlay
              ? Array.from({ length: 10 }, (_, i) => (
                  <tr key={i} className="h-[53px] [&>td]:border-b [&>td]:px-3">
                    <td>
                      <Skeleton className={cn('size-9 rounded-md', p.state !== 'loading' && 'animate-none')} />
                    </td>
                    <td>
                      <Skeleton className={cn('h-3 w-3/4', p.state !== 'loading' && 'animate-none')} />
                    </td>
                    <td>
                      <Skeleton className={cn('h-5 w-1/2', p.state !== 'loading' && 'animate-none')} />
                    </td>
                    {showBranch && <td />}
                    <td>
                      <Skeleton className={cn('h-5 w-14', p.state !== 'loading' && 'animate-none')} />
                    </td>
                  </tr>
                ))
              : p.rows.map((r) => (
                  <Row
                    key={r.id}
                    r={r}
                    selected={p.selected.includes(r.id)}
                    dragging={p.dragging.includes(r.id)}
                    canDrag={p.canDrag}
                    onClick={(e) => p.onRowClick(r, e)}
                    onOpen={() => p.onRowOpen(r)}
                    onContext={() => p.onRowContext(r)}
                  />
                ))}
          </tbody>
        </table>
        {overlay && (
          <div role="status" className="absolute inset-x-0 top-10 bottom-0 grid phone:top-0 place-items-center bg-card/85">
            {p.state === 'error' ? (
              <StateBlock tone="error" icon={<CircleAlert />} title="Не вдалося завантажити обладнання">
                <Button onClick={p.onRetry}>
                  <RefreshCw />
                  Спробувати ще раз
                </Button>
              </StateBlock>
            ) : (
              <StateBlock icon={p.hasFilters ? <SearchX /> : <Printer />} title={p.hasFilters ? 'Немає обладнання за вибраними критеріями' : 'У цій папці ще немає обладнання'}>
                {p.hasFilters && (
                  <Button variant="outline" onClick={p.onResetFilters}>
                    <RefreshCw />
                    Скинути фільтри
                  </Button>
                )}
              </StateBlock>
            )}
          </div>
        )}
      </div>
      {p.state !== 'error' && (
        <footer className="flex h-12 flex-none items-center justify-between gap-3 border-t px-4 text-[13px] text-muted-foreground">
          {p.state === 'loading' ? (
            <Skeleton className="h-3 w-40" />
          ) : (
            <span className="num">
              {formatInt(p.total)} {plural(p.total, ['одиниця обладнання', 'одиниці обладнання', 'одиниць обладнання'])}
            </span>
          )}
          {p.hasMore && p.state === 'ready' && (
            <Button variant="outline" size="sm" onClick={p.onMore} disabled={p.fetchingMore}>
              {p.fetchingMore ? <LoaderCircle className="animate-spin" /> : <ChevronDown />}
              Завантажити ще
            </Button>
          )}
        </footer>
      )}
    </section>
  )
}

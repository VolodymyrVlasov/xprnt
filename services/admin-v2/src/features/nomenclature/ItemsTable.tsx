import type { ReactNode } from 'react'

import { ChevronDown, LoaderCircle, RefreshCw, SearchX } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { rowPress } from '@/lib/rowPress'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'

import { COLUMN_LABEL, type NomColumnId } from './filters'
import { nDec, nInt, pct, uah2 } from './format'
import { CountBubble, EqShort } from './parts'
import { TIERS, type ItemRow } from './types'

interface Col {
  key: string
  id: NomColumnId
  label: string
  center: boolean
  width?: number
  tier?: number
}

/** places in the card on a phone (`mob-list` in globals.css); t0 — the price from the first threshold */
const PHONE_PLACE: Record<string, string> = { name: 'm-l1', t0: 'm-r1 m-lab', equipment: 'm-l2', stock: 'm-r2 m-lab' }
const TIER_W = 38
const WIDTH: Partial<Record<NomColumnId, number>> = { equipment: 150, stock: 84, cost: 84, margin: 70, article: 70, id: 56, supplier: 120 }

/**
 * Journal card exactly as the orders journal (Nom-List): radius, grey header row, selected row = accent + 3 px bar,
 * single-line 40 px rows, scroll inside, footer «N позицій у групі «…»» + «Завантажити ще».
 */
export function ItemsTable({
  rows,
  columns,
  state,
  footer,
  hasMore,
  fetchingMore,
  onMore,
  selected,
  onRowClick,
  onRowOpen,
  onResetFilters,
  hasFilters,
  emptyText,
  emptyAction,
}: {
  rows: ItemRow[]
  columns: NomColumnId[]
  state: 'loading' | 'ready' | 'empty' | 'error'
  footer: string
  hasMore: boolean
  fetchingMore: boolean
  onMore: () => void
  selected: string[]
  onRowClick: (r: ItemRow, e: React.MouseEvent) => void
  onRowOpen: (r: ItemRow) => void
  onResetFilters: () => void
  hasFilters: boolean
  emptyText: string
  /** the next step while there is nothing to list */
  emptyAction?: ReactNode
}) {
  const phone = usePhone()
  const cols = columns.flatMap((id): Col[] =>
    id === 'prices'
      ? TIERS.map((t, i) => ({ key: `t${i}`, id, label: `${t}+`, center: true, width: TIER_W, tier: i }))
      : [{ key: id, id, label: COLUMN_LABEL[id], center: id !== 'name' && id !== 'equipment' && id !== 'supplier', width: WIDTH[id] }],
  )

  const cell = (r: ItemRow, c: Col) => {
    switch (c.id) {
      case 'name':
        return (
          <Tooltip delayDuration={500}>
            <TooltipTrigger asChild>
              <span className="block truncate">{r.name}</span>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start">
              {[r.name, r.format, r.article && `арт. ${r.article}`].filter(Boolean).join(' · ')}
            </TooltipContent>
          </Tooltip>
        )
      case 'prices':
        return nInt(r.prices[c.tier!])
      case 'equipment':
        return <EquipmentCell names={r.equipment} />
      case 'stock':
        return <StockCell r={r} />
      case 'cost':
        return r.costUah === null ? '—' : uah2(r.costUah)
      case 'margin':
        return r.prices[0] && r.costUah !== null ? pct((r.prices[0] - r.costUah) / r.prices[0]) : '—'
      case 'article':
        return r.article
      case 'id':
        return <span className="mono text-xs">{r.id}</span>
      case 'supplier':
        return <span className="block truncate">{r.supplierName ?? '—'}</span>
    }
  }

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card" aria-busy={state === 'loading' || undefined}>
      <div data-journal-scroll className={cn('relative min-h-0 flex-1', state === 'empty' || state === 'error' ? 'overflow-hidden' : 'overflow-auto')}>
        <table className="tbl mob-list num w-full table-fixed border-collapse text-[13px]" aria-multiselectable="true">
          <colgroup>
            {cols.map((c) => (
              <col key={c.key} style={c.width ? { width: c.width } : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {cols.map((c) => (
                <th
                  key={c.key}
                  className={cn(
                    'sticky top-0 z-[1] h-10 border-b bg-muted pr-1.5 pl-1 text-xs leading-[18px] font-medium whitespace-nowrap text-muted-foreground',
                    c.center ? 'text-center' : 'text-left',
                    c.tier !== undefined && 'px-0',
                    c.id === 'stock' && 'pr-2.5',
                  )}
                >
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {state === 'loading'
              ? Array.from({ length: 10 }, (_, i) => (
                  <tr key={i} className="h-10 [&>td]:border-b [&>td]:px-2">
                    {cols.map((c) => (
                      <td key={c.key}>
                        <Skeleton className={cn('h-3', c.id === 'name' ? 'w-3/4' : 'mx-auto w-5')} />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((r) => {
                  const sel = selected.includes(String(r.id))
                  return (
                    <tr
                      key={r.id}
                      data-id={r.id}
                      aria-selected={sel}
                      onClick={(e) => onRowClick(r, e)}
                      onDoubleClick={() => onRowOpen(r)}
                      {...rowPress(phone, () => undefined, () => onRowOpen(r))}
                      className={cn(
                        'h-10 cursor-default select-none [&>td]:border-b [&>td]:px-2 [&>td]:align-middle',
                        sel ? '[&>td]:bg-accent [&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]' : 'hover:[&>td]:bg-accent/60',
                      )}
                    >
                      {cols.map((c) => (
                        <td key={c.key} data-l={c.label} className={cn('overflow-hidden whitespace-nowrap', PHONE_PLACE[c.key], c.center && 'text-center', c.tier !== undefined && 'px-0.5!', c.id === 'stock' && 'pr-2.5! phone:pr-0!')}>
                          {cell(r, c)}
                        </td>
                      ))}
                    </tr>
                  )
                })}
          </tbody>
        </table>

        {(state === 'empty' || state === 'error') && (
          <div role="status" className="absolute inset-x-0 top-10 bottom-0 grid phone:top-0 place-items-center bg-card/85">
            <div className="flex max-w-[420px] flex-col items-center gap-3 text-center">
              <div className="grid size-16 place-items-center rounded-full bg-muted text-muted-foreground">
                <SearchX className="size-7" />
              </div>
              <h2 className="m-0 text-base leading-6 font-semibold">{state === 'error' ? 'Не вдалося завантажити позиції' : hasFilters ? 'Немає позицій за вибраними критеріями' : emptyText}</h2>
              {!hasFilters && state === 'empty' && emptyAction}
              {hasFilters && state === 'empty' && (
                <Button variant="outline" onClick={onResetFilters}>
                  <RefreshCw />
                  Скинути фільтри
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      <footer className="flex h-12 flex-none items-center justify-between gap-3 border-t px-4 text-[13px] text-muted-foreground">
        {state === 'loading' ? <Skeleton className="h-3 w-40" /> : <span className="num truncate">{footer}</span>}
        {hasMore && state === 'ready' && (
          <Button variant="outline" size="sm" onClick={onMore} disabled={fetchingMore}>
            {fetchingMore ? <LoaderCircle className="animate-spin" /> : <ChevronDown />}
            Завантажити ще
          </Button>
        )}
      </footer>
    </section>
  )
}

function EquipmentCell({ names }: { names: string[] }) {
  if (!names.length) return <span className="text-muted-foreground">—</span>
  const shown = names.slice(0, 2)
  const rest = names.slice(2)
  return (
    <span className="flex items-center gap-1 overflow-hidden">
      {shown.map((n) => (
        <EqShort key={n}>{n}</EqShort>
      ))}
      {rest.length > 0 && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              <CountBubble n={rest.length} />
            </span>
          </TooltipTrigger>
          <TooltipContent>{rest.join(' · ')}</TooltipContent>
        </Tooltip>
      )}
    </span>
  )
}

/** Plain number in the item's units; 0 in grey (no low-stock colour — there are no «мало» thresholds). */
function StockCell({ r }: { r: ItemRow }) {
  const roll = r.carrier === 'roll'
  const text = roll && r.stock > 0 ? `${nDec(r.stock, 1)} м.п.` : nInt(r.stock)
  const span = <span className={cn(r.stock === 0 && 'text-muted-foreground')}>{text}</span>
  if (!roll || !r.stockByWidth.length) return span
  return (
    <Tooltip>
      <TooltipTrigger asChild>{span}</TooltipTrigger>
      <TooltipContent className="num">
        {r.stockByWidth.map((w) => (
          <div key={w.width}>
            {w.width} мм — {nDec(w.restMp, 2)} м.п.
          </div>
        ))}
      </TooltipContent>
    </Tooltip>
  )
}

import { type ReactNode, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { PlainSelect } from '@/features/import/PlainSelect'
import { type Column, Tabs } from '@/features/money/parts'
import { formatInt } from '@/lib/format'
import { useVirtualRows } from '@/lib/useVirtualRows'
import { cn } from '@/lib/utils'

import type { Picks, RowState, Verdict } from './model'

const STATE: Record<RowState, [string, string]> = {
  new: ['Нове', 'bg-success-soft text-success'],
  update: ['Оновиться', 'bg-warning-soft text-warning'],
  check: ['Перевірити', 'bg-warning-soft text-warning'],
  double: ['Дубль', 'bg-warning-soft text-warning'],
  error: ['Помилка', 'bg-destructive-soft text-destructive'],
  skip: ['Пропустити', 'bg-muted text-muted-foreground'],
}
export const StateChip = ({ v }: { v: Verdict }) => (
  <span title={v.reason} className={cn('inline-flex h-[22px] items-center rounded-sm px-2 text-xs font-medium whitespace-nowrap', STATE[v.state][1])}>
    {STATE[v.state][0]}
  </span>
)
/** two lines of a cell: what it is and how it is known in BAF */
export const Two = ({ title, sub }: { title: string; sub: string }) => (
  <div className="min-w-0 leading-[18px]">
    <div className="truncate font-semibold" title={title}>
      {title}
    </div>
    <div className="num truncate text-xs text-muted-foreground">{sub}</div>
  </div>
)

export interface CheckRow extends Verdict {
  key: string
  on: boolean
}
export interface Filter<R> {
  id: string
  label: string
  test: (r: R) => boolean
}
export interface Bulk {
  label: string
  options: { value: string; label: string }[]
  /** returns how to undo it */
  apply: (keys: string[], value: string) => () => void
  /** an option that asks something first: it is not applied at once */
  ask?: { value: string; run: (keys: string[]) => void }
}

const ROW_H = 52
/** step 3: rows of one list. A list has thousands of them, so only the visible ones are in the page. */
export function CheckCard<R extends CheckRow>({ label, rows, cols, filters, bulk, selected, picks, foot, onSelect, onPick }: { label: string; rows: R[]; cols: Column<R, string>[]; filters: Filter<R>[]; bulk: Bulk; selected: string | null; picks: Picks; foot: string; onSelect: (key: string) => void; onPick: (keys: string[], on: boolean) => void }) {
  const [filter, setFilter] = useState(filters[0].id)
  const [value, setValue] = useState<string | null>(null)
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const shown = rows.filter(filters.find((f) => f.id === filter)!.test)
  const virt = useVirtualRows({ el: scroller, count: shown.length, rowH: ROW_H, offset: 40 })
  // a row with a mistake may be ticked to correct several at once, it is still not written
  const ticked = (r: R) => r.on || (r.state === 'error' && picks.get(r.key) === true)
  const can = shown.filter((r) => r.state !== 'skip')
  const chosen = can.filter(ticked)
  const apply = () => {
    if (bulk.ask && value === bulk.ask.value) {
      bulk.ask.run(chosen.map((r) => r.key))
      return setValue(null)
    }
    const undo = bulk.apply(chosen.map((r) => r.key), value!)
    toast.success(`${bulk.options.find((o) => o.value === value)?.label}: ${formatInt(chosen.length)}`, { action: { label: 'Скасувати', onClick: undo } })
    setValue(null)
  }
  return (
    <section aria-label={label} className="flex min-h-0 flex-[0_1_auto] flex-col overflow-hidden rounded-lg border bg-card">
      <div className="card-head">
        <Tabs label="Стан" value={filter} onChange={(v) => (setFilter(v), scroller?.scrollTo(0, 0))} items={filters.map((f) => ({ id: f.id, label: f.label, count: rows.filter(f.test).length }))} />
        <div className="ml-auto flex items-center gap-2">
          <div className="w-[210px]">
            <PlainSelect label={bulk.label} value={value} options={bulk.options} none={bulk.label} onChange={setValue} />
          </div>
          <Button variant="outline" disabled={!value || !chosen.length} onClick={apply}>
            Застосувати{value && chosen.length ? ` · ${formatInt(chosen.length)}` : ''}
          </Button>
        </div>
      </div>
      <div ref={setScroller} className="min-h-0 overflow-auto">
        {/* on a narrow screen the table is wider than the card: the column without a width must not vanish */}
        <table className="tbl num w-full table-fixed border-collapse text-sm" style={{ minWidth: 44 + 120 + cols.reduce((n, c) => n + (Number(c.width) || 220), 0) }}>
          <colgroup>
            <col style={{ width: 44 }} />
            {cols.map((c) => (
              <col key={c.id} style={c.width ? { width: c.width } : undefined} />
            ))}
            <col style={{ width: 120 }} />
          </colgroup>
          <thead>
            <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-[1] [&>th]:h-10 [&>th]:border-b [&>th]:bg-card [&>th]:px-3 [&>th]:text-left [&>th]:text-[13px] [&>th]:font-medium [&>th]:whitespace-nowrap [&>th]:text-muted-foreground">
              <th>
                <Checkbox aria-label="Вибрати всі" disabled={!can.length} checked={chosen.length > 0 && (chosen.length === can.length || 'indeterminate')} onCheckedChange={() => onPick(can.map((r) => r.key), chosen.length < can.length)} />
              </th>
              {cols.map((c) => (
                <th key={c.id} className={c.right ? '!text-right' : undefined}>
                  {c.label}
                </th>
              ))}
              <th>Стан</th>
            </tr>
          </thead>
          <tbody>
            {virt.padTop > 0 && (
              <tr aria-hidden>
                <td colSpan={cols.length + 2} style={{ height: virt.padTop, padding: 0 }} />
              </tr>
            )}
            {shown.slice(virt.start, virt.end).map((r) => {
              const active = r.key === selected
              return (
                <tr key={r.key} aria-selected={active} onClick={() => onSelect(r.key)} style={{ height: ROW_H }} className={cn('cursor-pointer [&>td]:overflow-hidden [&>td]:border-b [&>td]:px-3 [&>td]:py-1', active ? '[&>td]:bg-muted [&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]' : 'hover:[&>td]:bg-accent/60')}>
                  <td onClick={(e) => e.stopPropagation()}>
                    <Checkbox aria-label="Імпортувати рядок" disabled={r.state === 'skip'} checked={ticked(r)} onCheckedChange={(v) => onPick([r.key], v === true)} />
                  </td>
                  {cols.map((c) => (
                    <td key={c.id} className={cn('truncate', c.right && 'text-right')}>
                      {c.cell(r)}
                    </td>
                  ))}
                  <td>
                    <StateChip v={r} />
                  </td>
                </tr>
              )
            })}
            {virt.padBottom > 0 && (
              <tr aria-hidden>
                <td colSpan={cols.length + 2} style={{ height: virt.padBottom, padding: 0 }} />
              </tr>
            )}
            {!shown.length && (
              <tr>
                <td colSpan={cols.length + 2} className="h-24 text-center text-muted-foreground">
                  Рядків немає
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div role="status" className="num flex h-11 flex-none items-center border-t px-4 text-[13px] text-muted-foreground">
        {foot}
      </div>
    </section>
  )
}

/** the chosen row: how it stands in BAF and what will be written */
export function DetailCard({ title, verdict, raw, onChecked, children }: { title: string; verdict: Verdict; raw?: string; onChecked: () => void; children?: ReactNode }) {
  const doubtful = verdict.state === 'check' || verdict.state === 'double'
  return (
    <section aria-label={title} className="flex max-h-[46%] flex-none flex-col overflow-hidden rounded-lg border bg-card">
      <div className="card-head">
        <h2 className="m-0 truncate text-sm font-semibold">{title}</h2>
        {verdict.reason && verdict.state !== 'skip' && <span className={cn('truncate text-[13px]', verdict.state === 'error' ? 'text-destructive' : 'text-warning')}>{verdict.reason}</span>}
        {doubtful && (
          <Button variant="ghost" size="sm" className="ml-auto" onClick={onChecked}>
            Перевірено
          </Button>
        )}
      </div>
      {raw && (
        <div className="flex flex-none items-center gap-2 border-b px-4 py-2.5 text-[13px] leading-[18px] text-muted-foreground">
          У BAF
          <span className="truncate font-mono text-foreground" title={raw}>
            {raw}
          </span>
        </div>
      )}
      <div className="min-h-0 overflow-auto">{children}</div>
    </section>
  )
}

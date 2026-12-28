import { ArrowDownToLine, ArrowUpFromLine, Banknote, Check, CreditCard, Landmark, Search } from 'lucide-react'
import { useEffect, useState } from 'react'

import { StateBlock } from '@/components/shared/StateBlock'
import { Checkbox } from '@/components/ui/checkbox'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDateTime, formatInt } from '@/lib/format'
import { useVirtualRows } from '@/lib/useVirtualRows'
import { rowPress } from '@/lib/rowPress'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'

import { CONNECTION_LABEL, KIND_LABEL, OPERATION_LABEL, shortAuthor, WAY_LABEL } from './model'
import type { Connection, OperationState, PayWay, Posting, Receipt } from './types'

export function Chip({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className={cn('inline-flex h-[22px] flex-none items-center gap-1.5 rounded-sm px-2 text-xs font-medium whitespace-nowrap', className)}>
      <span className="size-1.5 flex-none rounded-full bg-current" />
      {children}
    </span>
  )
}
const OK = 'bg-success-soft text-success'
const MUTED = 'bg-muted text-muted-foreground'

export function ReceiptBadge({ r }: { r: Pick<Receipt, 'state' | 'kind'> }) {
  if (r.state === 'error') return <Chip className="bg-destructive text-white">Помилка</Chip>
  return r.kind === 'return' ? <Chip className={MUTED}>Повернення</Chip> : <Chip className={OK}>Фіскалізовано</Chip>
}
const OPERATION_CLASS: Record<OperationState, string> = { new: 'bg-warning-soft text-warning', done: OK, over: 'bg-primary/12 text-primary', payout: MUTED, expense: MUTED, refund: MUTED }
export const OperationBadge = ({ state }: { state: OperationState }) => <Chip className={OPERATION_CLASS[state]}>{OPERATION_LABEL[state]}</Chip>

export function ConnectionBadge({ c }: { c: Connection | undefined }) {
  if (!c || c.state === 'off') return <span className="text-[13px] text-muted-foreground">{CONNECTION_LABEL.off}</span>
  return <Chip className={c.state === 'on' ? 'bg-success-soft text-success' : 'bg-destructive-soft text-destructive'}>{CONNECTION_LABEL[c.state]}</Chip>
}

/** who posted it, under the state */
export const By = ({ p }: { p: Posting }) => (
  <div className="truncate text-xs leading-4 text-muted-foreground" title={`${p.author}${p.manual ? ', вручну' : ''} · ${formatDateTime(p.at)}${p.reason ? ` · ${p.reason}` : ''}`}>
    {shortAuthor(p)}
  </div>
)

const WAY_ICON: Record<PayWay, typeof Banknote> = { cash: Banknote, card: CreditCard, liqpay: CreditCard, monopay: CreditCard, bank: Landmark }
export function Way({ r }: { r: Pick<Receipt, 'kind' | 'method'> }) {
  const service = r.kind === 'cashIn' || r.kind === 'cashOut'
  const Icon = r.kind === 'cashIn' ? ArrowDownToLine : r.kind === 'cashOut' ? ArrowUpFromLine : WAY_ICON[r.method]
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Icon className="size-4 flex-none text-muted-foreground" />
      <span className="truncate">{service ? KIND_LABEL[r.kind] : WAY_LABEL[r.method]}</span>
    </span>
  )
}
export const WayLabel = ({ m }: { m: PayWay }) => {
  const Icon = WAY_ICON[m]
  return (
    <>
      <Icon />
      {WAY_LABEL[m]}
    </>
  )
}

export function Card({ title, count, children, className, actions }: { title: string; count?: number; children: React.ReactNode; className?: string; actions?: React.ReactNode }) {
  return (
    <section className={cn('flex-none rounded-lg border bg-card', className)}>
      <div className="flex h-10 flex-none items-center justify-between rounded-t-[7px] border-b bg-muted px-4">
        <h2 className="m-0 text-sm font-semibold">{title}</h2>
        {count !== undefined && <span className="num inline-flex h-[18px] min-w-[22px] items-center justify-center rounded-full bg-foreground/8 px-1.5 text-[11px] text-muted-foreground">{count}</span>}
        {actions}
      </div>
      {children}
    </section>
  )
}

/** requisites of a document in one line */
export function Requisites({ label, items }: { label: string; items: Array<{ label: string; value: React.ReactNode; flex?: number }> }) {
  return (
    <section aria-label={label} className="flex flex-none rounded-lg border bg-card px-4 py-2 phone:grid phone:grid-cols-2 phone:gap-y-2 phone:px-3">
      {items.map((i) => (
        <div key={i.label} style={{ flex: `${i.flex ?? 1} 1 0` }} className="flex min-w-0 flex-col border-l px-4 py-1 first:border-l-0 first:pl-1 phone:border-l-0 phone:px-0 phone:pr-2 phone:first:pl-0">
          <span className="text-xs leading-4 whitespace-nowrap text-muted-foreground">{i.label}</span>
          <span className="num truncate text-[13px] leading-[18px]">{i.value}</span>
        </div>
      ))}
    </section>
  )
}

export function Tabs<T extends string>({ label, value, onChange, items }: { label: string; value: T; onChange: (v: T) => void; items: Array<{ id: T; label: string; count?: number }> }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-[3px]">
      {items.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn('inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-md border-none px-2.5 text-[13px] font-medium whitespace-nowrap text-muted-foreground', value === t.id ? 'bg-background text-foreground shadow-xs' : 'bg-transparent hover:text-foreground')}
        >
          {t.label}
          {Boolean(t.count) && <span className="num inline-flex h-[18px] min-w-[22px] items-center justify-center rounded-full bg-foreground/8 px-1.5 text-[11px] text-muted-foreground">{formatInt(t.count!)}</span>}
        </button>
      ))}
    </div>
  )
}

/** checkboxes of a filter; null — everything is on */
export function CheckList<T extends string>({ options, value, onChange }: { options: Array<{ id: T; label: React.ReactNode; count?: number }>; value: T[] | null; onChange: (v: T[] | null) => void }) {
  const on = (id: T) => value === null || value.includes(id)
  return options.map((o) => (
    <label key={o.id} className="flex min-h-7 cursor-pointer items-center gap-2.5 text-[13px]">
      <Checkbox
        checked={on(o.id)}
        onCheckedChange={(v) => {
          const next = options.map((x) => x.id).filter((id) => (id === o.id ? v === true : on(id)))
          onChange(next.length === options.length ? null : next)
        }}
      />
      {o.label}
      {o.count !== undefined && <span className="num ml-auto text-xs text-muted-foreground">{o.count}</span>}
    </label>
  ))
}

export interface Column<R, C extends string> {
  id: C
  label: string
  width?: number
  right?: boolean
  /** place in the card on a phone (`mob-list` in globals.css); without it the column is not shown there */
  m?: string
  cell: (r: R) => React.ReactNode
}

const ROW_H = 52
/** table of a journal: sticky head, virtual rows, selection by a click, opens by a double click or Enter */
export function JournalTable<R extends { id: string }, C extends string>({
  cols,
  rows,
  selected,
  onSelect,
  onOpen,
  danger,
  loading,
  more,
  empty,
  phoneH = 96,
  children,
}: {
  cols: Column<R, C>[]
  rows: R[]
  selected: string | null
  onSelect: (id: string) => void
  onOpen: (r: R) => void
  danger?: (r: R) => boolean
  loading: boolean
  more: { can: boolean; run: () => void }
  empty: { icon: React.ReactNode; title: string; action?: React.ReactNode } | null
  /** height of a card on a phone: the same for all, the list is virtual */
  phoneH?: number
  /** footer */
  children: React.ReactNode
}) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const phone = usePhone()
  const rowH = phone ? phoneH : ROW_H
  const virt = useVirtualRows({ el: scroller, count: rows.length, rowH, offset: phone ? 0 : 40 })
  const { can, run } = more
  useEffect(() => {
    if (virt.nearEnd && can) run()
  }, [virt.nearEnd, can, run])
  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card" aria-busy={loading || undefined}>
      <div ref={setScroller} className="relative min-h-0 flex-1 overflow-auto">
        <table className="tbl mob-list num w-full table-fixed border-collapse text-sm">
          <colgroup>
            {cols.map((c) => (
              <col key={c.id} style={c.width ? { width: c.width } : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {cols.map((c) => (
                <th key={c.id} className={cn('sticky top-0 z-[1] h-10 border-b bg-muted px-3 text-[13px] font-medium whitespace-nowrap text-muted-foreground first:pl-4', c.right ? 'text-right' : 'text-left')}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading &&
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
            {rows.slice(virt.start, virt.end).map((r) => {
              const isSel = selected === r.id
              const bad = danger?.(r)
              return (
                <tr
                  key={r.id}
                  data-id={r.id}
                  aria-selected={isSel}
                  tabIndex={0}
                  style={{ height: rowH }}
                  onClick={() => onSelect(r.id)}
                  onDoubleClick={() => onOpen(r)}
                  {...rowPress(phone, () => onSelect(r.id), () => onOpen(r))}
                  onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && onOpen(r)}
                  className={cn(
                    'cursor-default outline-none select-none [&>td]:border-b [&>td]:px-3 [&>td:first-child]:pl-4 focus-visible:[&>td]:bg-accent/60',
                    bad && 'row-bad [&>td]:bg-destructive-soft',
                    isSel && '[&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]',
                    !bad && (isSel ? '[&>td]:bg-accent' : 'hover:[&>td]:bg-accent/60'),
                  )}
                >
                  {cols.map((c) => (
                    <td key={c.id} data-l={c.label} className={cn('min-w-0 overflow-hidden', c.right && 'text-right whitespace-nowrap', c.m)}>
                      {c.cell(r)}
                    </td>
                  ))}
                </tr>
              )
            })}
            {virt.padBottom > 0 && <tr aria-hidden style={{ height: virt.padBottom }} />}
          </tbody>
        </table>
        {empty && !loading && rows.length === 0 && (
          <div role="status" className="absolute inset-x-0 top-10 bottom-0 grid phone:top-0 place-items-center bg-card">
            <StateBlock icon={empty.icon} title={empty.title}>
              {empty.action}
            </StateBlock>
          </div>
        )}
      </div>
      {children}
    </section>
  )
}

/** two lines of a cell */
export const Two = ({ a, b, mono }: { a: React.ReactNode; b?: React.ReactNode; mono?: boolean }) => (
  <>
    <div className={cn('truncate', mono && 'mono')}>{a}</div>
    {b && <div className="truncate text-xs leading-4 text-muted-foreground">{b}</div>}
  </>
)

/** field that finds a document: number, client or sum */
export function PickDocument<T extends { id: string }>({ label, text, items, loading, q, onQuery, render, onPick, disabled }: { label: string; text: string; items: T[]; loading: boolean; q: string; onQuery: (q: string) => void; render: (t: T) => React.ReactNode; onPick: (t: T) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild disabled={disabled}>
        <button type="button" role="combobox" aria-expanded={open} aria-label={label} className="flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-input-soft bg-background px-3.5 text-left text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default">
          <span className="num truncate">{text}</span>
          {!disabled && <Search className="size-4 flex-none text-muted-foreground" />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        <Command shouldFilter={false}>
          <CommandInput value={q} onValueChange={onQuery} placeholder="Номер або клієнт" />
          <CommandList>
            <CommandEmpty>{loading ? 'Шукаємо…' : 'Нічого не знайдено'}</CommandEmpty>
            {items.map((t) => (
              <CommandItem key={t.id} value={t.id} onSelect={() => (onPick(t), setOpen(false))}>
                {render(t)}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

export function Note({ tone, children }: { tone: 'ok' | 'warn' | 'bad'; children: React.ReactNode }) {
  return (
    <div role="status" className={cn('num flex items-center gap-2.5 rounded-lg px-3.5 py-2.5 text-[13px] leading-[18px]', tone === 'ok' ? OK : tone === 'warn' ? 'bg-warning-soft text-warning' : 'bg-destructive-soft text-destructive')}>
      {tone === 'ok' && <Check className="size-4 flex-none" />}
      <span className="flex flex-1 items-center justify-between gap-3 phone:flex-wrap phone:gap-x-2 phone:gap-y-1">{children}</span>
    </div>
  )
}

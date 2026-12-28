import { Search } from 'lucide-react'
import { useState } from 'react'

import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Field } from '@/components/ui/field'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useBranchScope } from '@/features/branches/scope'
import { Chip } from '@/features/money/parts'
import { cn } from '@/lib/utils'

import { useBalanceSearch } from './api'
import { itemText, qtyText, qtyUnit, signed, STATE_LABEL } from './model'
import type { Balance, DocState, DocType } from './types'

const STATE_CLASS: Record<DocState, string> = { draft: 'bg-muted text-muted-foreground', counting: 'bg-warning-soft text-warning', transit: 'bg-warning-soft text-warning', posted: 'bg-success-soft text-success', canceled: 'bg-muted text-muted-foreground' }
export const DocBadge = ({ state, type }: { state: DocState; type?: DocType }) => <Chip className={STATE_CLASS[state]}>{type === 'transfer' && state === 'posted' ? 'Прийнято' : STATE_LABEL[state]}</Chip>

export const Dash = () => <span className="text-muted-foreground">—</span>
export const Zero = ({ n, bold, unit }: { n: number; bold?: boolean; unit?: string }) => (
  <>
    <span className={cn(n === 0 ? 'font-normal text-muted-foreground' : bold && 'font-semibold')}>{qtyText(n)}</span>
    {unit && ` ${unit}`}
  </>
)
export const Diff = ({ n }: { n: number | null }) => (n === null ? <Dash /> : <span className={n === 0 ? 'text-muted-foreground' : 'font-semibold'}>{signed(n)}</span>)

export const th = 'sticky top-0 z-[1] h-10 border-b bg-muted px-3 text-[13px] font-medium whitespace-nowrap text-muted-foreground first:pl-4'
export const td = 'border-b px-3 first:pl-4'
export const NameCell = ({ name, sub }: { name: string; sub: string }) => (
  <td className={cn(td, 'min-w-0 overflow-hidden')}>
    <div className="truncate" title={name}>
      {name}
    </div>
    {sub && <div className="truncate text-xs leading-4 text-muted-foreground">{sub}</div>}
  </td>
)

/** the branch of a new document: asked only while «Усі філії» is chosen in the header */
export function BranchField({ value, onChange, label = 'Філія', except, disabled }: { value: string | null; onChange: (id: string) => void; label?: string; except?: string | null; disabled?: boolean }) {
  const { branches } = useBranchScope()
  return (
    <Field label={label}>
      <Select value={value ?? ''} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger className="w-full" aria-label={label}>
          <SelectValue placeholder="Виберіть філію" />
        </SelectTrigger>
        <SelectContent>
          {branches
            .filter((b) => b.id !== except)
            .map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {b.name}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

/** finds an item of the stock by its name or article */
export function PickItem({ text, onPick, branchId = null, disabled, placeholder = 'Додати позицію: назва або артикул' }: { text: string | null; onPick: (b: Balance) => void; branchId?: string | null; disabled?: boolean; placeholder?: string }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const found = useBalanceSearch(q, branchId, open)
  const label = text ?? placeholder
  return (
    <Popover open={open} onOpenChange={(v) => (setOpen(v), setQ(''))} modal>
      <PopoverTrigger asChild disabled={disabled}>
        <button type="button" role="combobox" aria-expanded={open} aria-label="Позиція" className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-md border border-input-soft bg-background px-3.5 text-left text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default">
          <Search className="size-4 flex-none text-muted-foreground" />
          <span className={cn('truncate', !text && 'text-muted-foreground')}>{label}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-[420px] p-0 phone:min-w-0">
        <Command shouldFilter={false}>
          <CommandInput value={q} onValueChange={setQ} placeholder="Назва або артикул" />
          <CommandList>
            <CommandEmpty>{found.isFetching ? 'Шукаємо…' : 'Нічого не знайдено'}</CommandEmpty>
            {found.data?.items.map((b) => (
              <CommandItem key={b.id} value={b.id} onSelect={() => (onPick(b), setOpen(false))}>
                <span className="min-w-0 flex-1 truncate">{itemText(b)}</span>
                <span className="num flex-none text-muted-foreground">{qtyUnit(b.onHand, b.unit)}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

/** card of a document page: a table that scrolls inside, a footer */
export function TableCard({ widths, head, children, footer }: { widths: Array<number | null>; head: Array<{ label: string; right?: boolean }>; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card phone:w-full phone:flex-none">
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="tbl num [--tbl-min:860px] w-full table-fixed border-collapse text-sm">
          <colgroup>
            {widths.map((w, i) => (
              <col key={i} style={w ? { width: w } : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {head.map((h, i) => (
                <th key={i} className={cn(th, h.right ? 'text-right' : 'text-left')}>
                  {h.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
      <footer className="num flex h-12 flex-none items-center border-t px-4 text-[13px] text-muted-foreground">{footer}</footer>
    </section>
  )
}
export const Side = ({ children }: { children: React.ReactNode }) => <div className="flex w-80 flex-none flex-col gap-4 overflow-auto phone:w-auto">{children}</div>

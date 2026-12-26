/** Fields of the calculator: one framed select everywhere, big number inputs, grey text buttons. */
import { Plus, X } from 'lucide-react'
import { useState } from 'react'

import { DefaultMark, Field } from '@/components/ui/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger } from '@/components/ui/select'
import { inputClass } from '@/lib/fieldStyles'
import { cn } from '@/lib/utils'

import { parseNum, showNum } from '../editor/panels/num'

export interface MenuItem {
  value: string
  label: string
  /** colours of the dot before the name */
  colors?: string[]
  /** grey text on the right: the stock of a material */
  note?: string
  disabled?: boolean
  /** ✓ of the default */
  isDefault?: boolean
}
export interface MenuGroup {
  label?: string
  items: MenuItem[]
}

const NONE = '__none'

/** one colour, two halves or a wheel */
const paint = (c: string[]) => (c.length < 2 ? c[0] : c.length === 2 ? `conic-gradient(${c[0]} 0 50%, ${c[1]} 0)` : `conic-gradient(${[...c, c[0]].join(', ')})`)
export const Dot = ({ colors, className }: { colors: string[]; className?: string }) => <i aria-hidden className={cn('block flex-none rounded-full border border-foreground/22', className)} style={{ background: paint(colors) }} />

/** «Без покриття», «Без обробки» is the first row when nothing may be selected */
export function MenuField({
  label,
  value,
  groups,
  none,
  onChange,
  onClear,
  clearLabel,
  disabled,
  invalid,
  big,
  open,
  onOpenChange,
  className,
}: {
  label: string
  value: string | null
  groups: MenuGroup[]
  none?: string
  onChange: (v: string | null) => void
  onClear?: () => void
  clearLabel?: string
  disabled?: boolean
  invalid?: boolean
  big?: boolean
  open?: boolean
  onOpenChange?: (o: boolean) => void
  className?: string
}) {
  const all = groups.flatMap((g) => g.items)
  const cur = all.find((i) => i.value === value)
  const titled = groups.filter((g) => g.items.length)
  return (
    <Field label={label} className={className}>
      <div className="relative">
        <Select value={cur ? cur.value : none !== undefined ? NONE : ''} onValueChange={(v) => v && onChange(v === NONE ? null : v)} disabled={disabled} open={open} onOpenChange={onOpenChange}>
          <SelectTrigger aria-label={label} aria-invalid={invalid || undefined} className={cn('w-full disabled:bg-background disabled:text-muted-foreground disabled:opacity-100', big && 'num pr-2.5 text-2xl font-medium data-[size=default]:h-14')}>
            <span className={cn('flex min-w-0 flex-1 items-center gap-2 text-left', big && 'justify-center', onClear && 'pr-8')}>
              {cur?.colors && <Dot colors={cur.colors} className="size-3.5" />}
              <span className="truncate">{cur?.label ?? none ?? '—'}</span>
              {cur?.isDefault && <DefaultMark className="ml-auto" />}
              {cur?.note && <span className="num ml-auto flex-none text-xs text-muted-foreground">{cur.note}</span>}
            </span>
          </SelectTrigger>
          <SelectContent position="popper" align="start" className="max-h-[360px] max-w-[520px]">
            {none !== undefined && <SelectItem value={NONE}>{none}</SelectItem>}
            {titled.map((g, i) => (
              <SelectGroup key={g.label ?? i}>
                {i > 0 && g.label && <SelectSeparator />}
                {g.label && <SelectLabel className="font-medium">{g.label}</SelectLabel>}
                {g.items.map((o) => (
                  <SelectItem key={o.value} value={o.value} disabled={o.disabled} className="[&>span:last-child]:flex-1">
                    {o.colors && <Dot colors={o.colors} className="size-3.5" />}
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {o.isDefault && o.value !== value && <DefaultMark />}
                    {o.note && <span className="num flex-none pl-4 text-xs text-muted-foreground">{o.note}</span>}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
        {onClear && !disabled && (
          <button
            type="button"
            aria-label={clearLabel}
            onClick={onClear}
            className="absolute top-1/2 right-[34px] grid h-[30px] w-7 -translate-y-1/2 cursor-pointer place-items-center rounded-md border-none bg-transparent p-0 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
    </Field>
  )
}

/** 56 px, 24 px digits, centred. `settled` — what the customer really gets, shown when the field is not in focus. */
export function BigNumber({ label, value, settled, onChange, onLeave, disabled, invalid }: { label: string; value: number; settled?: number | null; onChange: (v: number) => void; onLeave?: () => void; disabled?: boolean; invalid?: boolean }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <Field label={label} className="[&>[data-slot=field-label]]:left-[5px] [&>[data-slot=field-label]]:max-w-[calc(100%-8px)] [&>[data-slot=field-label]]:px-1">
      <input
        data-slot="input"
        inputMode="decimal"
        aria-label={label}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        value={text ?? showNum(settled ?? value)}
        onFocus={(e) => {
          setText(String(value).replace('.', ','))
          const el = e.currentTarget
          requestAnimationFrame(() => el.select())
        }}
        onChange={(e) => {
          setText(e.target.value)
          const v = parseNum(e.target.value)
          onChange(v !== null && v >= 0 ? v : 0)
        }}
        onBlur={() => {
          setText(null)
          onLeave?.()
        }}
        className={cn(inputClass, 'num h-14 px-1 text-center text-2xl font-medium md:text-2xl disabled:bg-background')}
      />
    </Field>
  )
}

/** a small grey text button: frequent sizes, «+ Постобробка» */
export function TextButton({ on, plus, className, children, ...props }: React.ComponentProps<'button'> & { on?: boolean; plus?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={cn('inline-flex h-6 cursor-pointer items-center gap-1 border-none bg-transparent p-0 text-xs leading-4 font-medium text-muted-foreground hover:text-foreground disabled:cursor-default disabled:hover:text-muted-foreground', on && 'font-semibold text-primary hover:text-primary disabled:hover:text-primary', className)}
    >
      {plus && <Plus className="size-4" />}
      {children}
    </button>
  )
}

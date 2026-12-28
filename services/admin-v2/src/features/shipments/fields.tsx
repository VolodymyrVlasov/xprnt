import { Search } from 'lucide-react'
import { useState } from 'react'

import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatInt } from '@/lib/format'
import { cn } from '@/lib/utils'

/** a value from a directory of Nova Poshta, with a search */
export function SearchPick({ label, value, text = (v) => v, options, loading, disabled, invalid, onPick }: { label: string; value: string; text?: (v: string) => string; options: string[]; loading?: boolean; disabled?: boolean; invalid?: boolean; onPick: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Field label={label}>
      <Popover open={open} onOpenChange={setOpen} modal>
        <PopoverTrigger asChild disabled={disabled}>
          <button
            type="button"
            role="combobox"
            aria-expanded={open}
            aria-label={label}
            aria-invalid={invalid || undefined}
            className={cn('flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-input-soft bg-background px-3.5 text-left text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:text-muted-foreground', invalid && 'border-destructive')}
          >
            <span className="num truncate" title={text(value)}>
              {text(value)}
            </span>
            {!disabled && <Search className="size-4 flex-none text-muted-foreground" />}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-64 p-0">
          <Command>
            <CommandInput placeholder={label} />
            <CommandList>
              <CommandEmpty>{loading ? 'Шукаємо…' : 'Нічого не знайдено'}</CommandEmpty>
              {options.map((o) => (
                <CommandItem key={o} value={o} onSelect={() => (onPick(o), setOpen(false))}>
                  {text(o)}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </Field>
  )
}

const show = (n: number) => (!n ? '' : Number.isInteger(n) ? formatInt(n) : String(n).replace('.', ','))

/** a positive number with a comma; keeps what is typed («1,» on the way to «1,2») */
export function NumberField({ label, unit, value, onChange, error, invalid, disabled }: { label: string; unit: string; value: number; onChange: (n: number) => void; error?: string; invalid?: boolean; disabled?: boolean }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <Field label={label} error={error}>
      <InputWithUnit
        unit={unit}
        aria-label={label}
        aria-invalid={Boolean(error) || invalid || undefined}
        disabled={disabled}
        value={text ?? show(value)}
        onChange={(e) => {
          const t = e.target.value.replace(/\s/g, '').replace('.', ',')
          if (!/^\d{0,6}(,\d{0,2})?$/.test(t)) return
          setText(t)
          onChange(Number(t.replace(',', '.')) || 0)
        }}
        onBlur={() => setText(null)}
      />
    </Field>
  )
}

import { format, isValid, parse } from 'date-fns'
import { CalendarDays } from 'lucide-react'
import { useState } from 'react'
import { uk } from 'react-day-picker/locale/uk'

import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

/** Reference date for date-fns parse (only the format matters). */
const REF = new Date(2000, 0, 1)

/** ДД.ММ.РРРР text field + calendar popover. value / onChange use yyyy-MM-dd (or null). */
export function DateInput({
  value,
  onChange,
  invalid,
  ariaLabel,
  className,
  disabled,
}: {
  value: string | null
  onChange: (v: string | null) => void
  invalid?: boolean
  ariaLabel: string
  /** inside a Field: «h-10» */
  className?: string
  disabled?: boolean
}) {
  const shown = value ? format(parse(value, 'yyyy-MM-dd', REF), 'dd.MM.yyyy') : ''
  const [draft, setDraft] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const date = value ? parse(value, 'yyyy-MM-dd', REF) : undefined

  const commit = (text: string) => {
    setDraft(null)
    if (!text.trim()) return onChange(null)
    const d = parse(text.trim(), 'dd.MM.yyyy', REF)
    if (isValid(d)) onChange(format(d, 'yyyy-MM-dd'))
  }

  return (
    <div className="relative flex items-center">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger disabled={disabled} aria-label={`${ariaLabel}: календар`} className="absolute left-2 grid size-6 cursor-pointer place-items-center rounded-sm text-muted-foreground hover:text-foreground">
          <CalendarDays className="size-4" />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0">
          <Calendar
            mode="single"
            locale={uk}
            weekStartsOn={1}
            selected={date}
            defaultMonth={date}
            onSelect={(d) => {
              if (d) onChange(format(d, 'yyyy-MM-dd'))
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
      <input
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        inputMode="numeric"
        placeholder="ДД.ММ.РРРР"
        value={draft ?? shown}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && commit((e.target as HTMLInputElement).value)}
        className={cn(
          'num h-9 w-full rounded-md border border-input bg-background pr-3 pl-9 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
          invalid && 'border-destructive',
          className,
        )}
      />
    </div>
  )
}

import { CalendarDays } from 'lucide-react'
import { useState } from 'react'
import type { DateRange } from 'react-day-picker'
import { uk } from 'react-day-picker/locale/uk'

import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { now } from '@/lib/clock'
import { cn } from '@/lib/utils'

/** Calendar icon in a segmented control → DateRangePicker. Shows the range when active. */
export function DateRangeButton({
  active,
  from,
  to,
  label,
  onChange,
}: {
  active: boolean
  from: Date
  to: Date
  label?: string
  onChange: (from: Date, to: Date) => void
}) {
  const [open, setOpen] = useState(false)
  const [range, setRange] = useState<DateRange | undefined>({ from, to })

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) setRange({ from, to })
      }}
    >
      <PopoverTrigger
        aria-label="Довільний період"
        className={cn(
          'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm px-2.5 text-[13px] leading-[18px] font-medium whitespace-nowrap text-muted-foreground',
          active ? 'bg-background text-foreground shadow-xs' : 'hover:text-foreground',
        )}
      >
        <CalendarDays className="size-4" />
        {active && label && <span className="num">{label}</span>}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto p-0">
        <Calendar
          mode="range"
          locale={uk}
          weekStartsOn={1}
          numberOfMonths={2}
          defaultMonth={new Date(to.getFullYear(), to.getMonth() - 1, 1)}
          disabled={{ after: now() }}
          selected={range}
          onSelect={(r) => {
            setRange(r)
            if (r?.from && r.to) {
              onChange(r.from, r.to)
              setOpen(false)
            }
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

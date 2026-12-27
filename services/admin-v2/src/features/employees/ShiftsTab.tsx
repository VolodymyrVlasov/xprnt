import { format, parseISO } from 'date-fns'
import { ChevronLeft, ChevronRight, Scale } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { TimeInput } from '@/components/shared/TimeInput'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { isAbsent, isoDay, ruleHours, shiftOf, ymd } from '@/features/production/model/calendar'
import type { Employee, Hours, Ymd } from '@/features/production/types'
import { dayLabel, HATCH } from '@/features/production/view'
import { ApiError } from '@/lib/api'
import { now } from '@/lib/clock'
import { formatMinutes } from '@/lib/format'
import { cn } from '@/lib/utils'

import { type EmployeesState, useSetShift } from './api'
import { DistributeDialog } from './DistributeDialog'
import { hoursOf, mondayOf, plusDays, weekDays } from './hours'
import { ABSENCE_LABEL, fullName, isWeekend, shortTime as short } from './view'

const WEEKS = 2

/** «Зміни» (Emp-Shifts): who works when; a day can be set by hand, the shifts of the all-rounders — divided equally. */
export function ShiftsTab({ data, tabs }: { data: EmployeesState; tabs: React.ReactNode }) {
  const today = ymd(now())
  const [from, setFrom] = useState(mondayOf(today))
  const [dialog, setDialog] = useState(false)
  const days = weekDays(from, WEEKS)
  const grid = { gridTemplateColumns: `196px repeat(${days.length}, minmax(0, 1fr)) 76px` }
  return (
    <>
      <div className="flex min-h-9 items-center gap-2">
        <Button onClick={() => setDialog(true)}>
          <Scale />
          Розподілити порівну
        </Button>
        <Button variant="outline" disabled={from === mondayOf(today)} onClick={() => setFrom(mondayOf(today))}>
          Сьогодні
        </Button>
        <Button variant="outline" size="icon" aria-label="Попередні два тижні" onClick={() => setFrom(plusDays(from, -7 * WEEKS))}>
          <ChevronLeft />
        </Button>
        <Button variant="outline" size="icon" aria-label="Наступні два тижні" onClick={() => setFrom(plusDays(from, 7 * WEEKS))}>
          <ChevronRight />
        </Button>
        <span className="num text-sm font-semibold whitespace-nowrap">
          {format(parseISO(days[0]), 'dd.MM')}–{format(parseISO(days.at(-1)!), 'dd.MM.yyyy')}
        </span>
        <div className="ml-auto">{tabs}</div>
      </div>
      <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card">
        <div role="table" aria-label="Зміни працівників" className="min-h-0 overflow-auto">
          <div role="row" className="sticky top-0 z-[1] grid h-10 items-center border-b bg-muted text-[13px] font-medium text-muted-foreground" style={grid}>
            <span role="columnheader" className="pl-4">
              Працівник
            </span>
            {days.map((d) => (
              <span key={d} role="columnheader" className={cn('num text-center text-xs', d === today && 'font-semibold text-primary')}>
                {dayLabel(d)}
              </span>
            ))}
            <span role="columnheader" className="pr-4 text-right">
              Разом
            </span>
          </div>
          {data.employees.map((e) => (
            <div key={e.id} role="row" className="grid items-stretch border-b last:border-b-0" style={grid}>
              <div role="rowheader" className="flex min-w-0 flex-col justify-center py-2.5 pr-2 pl-4">
                <span className="truncate text-sm leading-5 font-medium">{fullName(e)}</span>
                <span className="truncate text-xs leading-4 text-muted-foreground">{e.title}</span>
              </div>
              {days.map((d) => (
                <DayCell key={d} e={e} day={d} data={data} />
              ))}
              <span role="cell" className="num self-center pr-4 text-right text-[13px] font-semibold">
                {formatMinutes(days.reduce((s, d) => s + hoursOf(e, d, data), 0))}
              </span>
            </div>
          ))}
        </div>
        <footer className="flex min-h-12 flex-none flex-wrap items-center gap-x-4 gap-y-1 border-t px-4 text-xs text-muted-foreground">
          <Mark className="bg-success-soft">зміна в цеху</Mark>
          <Mark className="bg-info-soft">змінено вручну або розподілом</Mark>
          <Mark style={{ background: HATCH }}>інша робота</Mark>
          <Mark className="bg-warning-soft">відсутність</Mark>
        </footer>
      </section>
      {dialog && <DistributeDialog data={data} from={from} onClose={() => setDialog(false)} />}
    </>
  )
}

const Mark = ({ children, className, style }: { children: string; className?: string; style?: React.CSSProperties }) => (
  <span className="flex items-center gap-1.5">
    <i className={cn('size-2.5 rounded-[2px]', className)} style={style} />
    {children}
  </span>
)

function DayCell({ e, day, data }: { e: Employee; day: Ymd; data: EmployeesState }) {
  const [open, setOpen] = useState(false)
  const absent = isAbsent(e, day)
  const shift = shiftOf(e, day, data)
  const manual = data.shifts[e.id]?.[day] !== undefined
  const other = e.otherJob && ruleHours(e.otherJob.rule, day)
  const title = [dayLabel(day), absent ? ABSENCE_LABEL[absent.type] : shift ? `${shift.start}–${shift.end}` : 'не працює', other && `інша робота ${other.start}–${other.end}`].filter(Boolean).join(' · ')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div role="cell" className={cn('border-l p-0.5', isWeekend(day) && 'bg-muted/50')}>
        <PopoverTrigger asChild>
          <button type="button" title={title} aria-label={`${fullName(e)}, ${title}`} className="num flex h-full min-h-[52px] w-full cursor-pointer flex-col items-stretch justify-center gap-0.5 rounded-[4px] border-none bg-transparent p-0 text-center text-xs leading-4 hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
            {absent ? (
              <span className="truncate rounded-[3px] bg-warning-soft px-0.5 py-1 text-[11px] text-warning">{ABSENCE_LABEL[absent.type]}</span>
            ) : shift ? (
              <span className={cn('rounded-[3px] py-1 font-semibold whitespace-nowrap', manual ? 'bg-info-soft' : 'bg-success-soft')}>
                {short(shift.start)}–{short(shift.end)}
              </span>
            ) : (
              !other && <span className="text-muted-foreground">—</span>
            )}
            {other && (
              <span className="rounded-[3px] py-0.5 text-[11px] whitespace-nowrap text-muted-foreground" style={{ background: HATCH }}>
                {short(other.start)}–{short(other.end)}
              </span>
            )}
          </button>
        </PopoverTrigger>
      </div>
      <PopoverContent className="w-[270px]" style={{ '--field-bg': 'var(--popover)' } as React.CSSProperties}>
        <DayForm e={e} day={day} shift={shift} other={other ?? null} manual={manual} branch={data.branch} onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}

function DayForm({ e, day, shift, other, manual, branch, onDone }: { e: Employee; day: Ymd; shift: Hours | null; other: Hours | null; manual: boolean; branch: EmployeesState['branch']; onDone: () => void }) {
  const [h, setH] = useState<Hours>(shift ?? { start: branch.start, end: branch.end })
  const set = useSetShift()
  const save = (hours: Hours | null | undefined) => set.mutate({ id: e.id, day, hours }, { onSuccess: onDone, onError: (x) => toast.error('Зміну не збережено', { description: x instanceof ApiError ? x.detail : undefined }) })
  const clash = other && h.start < other.end && other.start < h.end
  return (
    <div className="flex flex-col gap-3">
      <div>
        <div className="text-sm leading-5 font-semibold">{fullName(e)}</div>
        <div className="num text-xs text-muted-foreground">
          {dayLabel(day)}
          {other && ` · інша робота ${other.start}–${other.end}`}
          {!branch.days.includes(isoDay(day)) && ' · філія не працює'}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <Field label="Початок">
          <TimeInput value={h.start} onChange={(start) => setH({ ...h, start })} />
        </Field>
        <Field label="Кінець">
          <TimeInput value={h.end} onChange={(end) => setH({ ...h, end })} />
        </Field>
      </div>
      {clash && <p className="m-0 text-xs text-destructive">Перетинається з іншою роботою</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={set.isPending} onClick={() => save(h)}>
          Зберегти
        </Button>
        {shift && (
          <Button size="sm" variant="outline" disabled={set.isPending} onClick={() => save(null)}>
            Не працює
          </Button>
        )}
        {manual && (
          <Button size="sm" variant="ghost" disabled={set.isPending} onClick={() => save(undefined)}>
            {e.scheduleId ? 'За графіком' : 'Очистити'}
          </Button>
        )}
      </div>
    </div>
  )
}

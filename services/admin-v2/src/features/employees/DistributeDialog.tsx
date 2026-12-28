import { useState } from 'react'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { BranchField } from '@/features/branches/BranchField'
import { useBranchScope } from '@/features/branches/scope'
import { branchHours, isoDay } from '@/features/production/model/calendar'
import type { DistributeInput, DistributeResult, Employee, Ymd } from '@/features/production/types'
import { dayLabel } from '@/features/production/view'
import { formatMinutes, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import { type EmployeesState, useApplyShifts, useShiftPreview } from './api'
import { plusDays, weekDays } from './hours'
import { canWorkAt, fullName, shortTime } from './view'

const WEEKS = 4
const MIN_SHIFT_H = 3

/** «Розподілити порівну» (Emp-Shifts-Auto): equal days and hours for people with another job, with a preview. */
export function DistributeDialog({ data, from, onClose }: { data: EmployeesState; from: Ymd; onClose: () => void }) {
  const scope = useBranchScope()
  const [branchId, setBranchId] = useState(scope.branchId ?? data.branches[0].id)
  const people = data.employees.filter((e) => (e.plan === 'reserve' || e.otherJob) && canWorkAt(e, branchId))
  const [ids, setIds] = useState(people.map((e) => e.id))
  const [period, setPeriod] = useState<{ from: Ymd | null; to: Ymd | null }>({ from, to: plusDays(from, WEEKS * 7 - 1) })
  const [minShift, setMinShift] = useState(String(MIN_SHIFT_H))
  const [maxWeek, setMaxWeek] = useState('')
  const [equalDays, setEqualDays] = useState(true)
  const input: DistributeInput = { branchId, ids, from: period.from ?? '', to: period.to ?? '', minShiftMin: Math.max(1, Number(minShift) || MIN_SHIFT_H) * 60, maxWeekMin: Number(maxWeek) ? Number(maxWeek) * 60 : null, equalDays }
  const valid = ids.length > 0 && input.from !== '' && input.to >= input.from
  const preview = useShiftPreview(input, valid)
  const apply = useApplyShifts()
  const r = preview.data
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="gap-5 sm:max-w-[760px]" style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}>
        <DialogTitle>Розподілити порівну</DialogTitle>
        <DialogDescription className="sr-only">Зміни працівників, які мають іншу роботу</DialogDescription>
        {scope.showBranch && <BranchField value={branchId} branches={data.branches} onChange={setBranchId} className="w-[240px]" />}
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {people.map((e) => (
            <label key={e.id} className="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked={ids.includes(e.id)} onCheckedChange={(on) => setIds(on === true ? [...ids, e.id] : ids.filter((x) => x !== e.id))} />
              {fullName(e)}
            </label>
          ))}
          <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm">
            Однаково днів
            <Switch checked={equalDays} onCheckedChange={setEqualDays} />
          </label>
        </div>
        <div className="grid grid-cols-4 phone:grid-cols-2 gap-2.5">
          <Field label="З">
            <DateInput className="h-10" ariaLabel="З" value={period.from} onChange={(v) => setPeriod({ ...period, from: v })} />
          </Field>
          <Field label="По">
            <DateInput className="h-10" ariaLabel="По" value={period.to} invalid={!valid && ids.length > 0} onChange={(v) => setPeriod({ ...period, to: v })} />
          </Field>
          <Field label="Найкоротша зміна">
            <InputWithUnit unit="год" inputMode="numeric" value={minShift} onChange={(e) => setMinShift(e.target.value.replace(/\D/g, ''))} />
          </Field>
          <Field label="Не більше на тиждень">
            <InputWithUnit unit="год" inputMode="numeric" placeholder="—" value={maxWeek} onChange={(e) => setMaxWeek(e.target.value.replace(/\D/g, ''))} />
          </Field>
        </div>
        {!valid ? null : r ? <Preview r={r} people={people.filter((e) => ids.includes(e.id))} from={input.from} to={input.to} workDays={branchHours(data, branchId).days} busy={preview.isFetching} /> : <Skeleton className="h-[230px]" />}
        <DialogFooter className="sm:flex-row sm:justify-start">
          <Button
            disabled={!valid || !r || apply.isPending}
            onClick={() =>
              apply.mutate(input, {
                onSuccess: () => {
                  toast.success('Зміни розподілено', { description: 'Окремі дні можна змінити в таблиці' })
                  onClose()
                },
                onError: (e) => toast.error('Не вдалося розподілити', { description: e.message }),
              })
            }
          >
            Застосувати
          </Button>
          <Button variant="outline" onClick={onClose}>
            Скасувати
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Totals of each person and the calendar by weeks. */
function Preview({ r, people, from, to, workDays, busy }: { r: DistributeResult; people: Employee[]; from: Ymd; to: Ymd; workDays: number[]; busy: boolean }) {
  const weeks: Ymd[][] = []
  for (let d = from; d <= to; d = plusDays(weekDays(d)[0], 7)) weeks.push(weekDays(d).filter((x) => x >= from && x <= to))
  return (
    <div className={cn('flex flex-col gap-3', busy && 'opacity-60')}>
      <div className="flex flex-wrap gap-2.5">
        {people.map((e) => {
          const t = r.totals[e.id] ?? { days: 0, minutes: 0 }
          return (
            <span key={e.id} className="num flex flex-1 items-baseline justify-between gap-3 rounded-md border px-3 py-2 text-sm">
              {fullName(e)}
              <b className="whitespace-nowrap">
                {t.days} {plural(t.days, ['день', 'дні', 'днів'])} · {formatMinutes(t.minutes)}
              </b>
            </span>
          )
        })}
      </div>
      <div className="max-h-[300px] overflow-auto rounded-md border">
        <table className="num w-full table-fixed border-collapse text-xs">
          <tbody>
            {weeks.map((week) => (
              <tr key={week[0]} className="border-b last:border-b-0">
                {weekDays(week[0])
                  .filter((d) => workDays.includes(isoDay(d)))
                  .map((d) => {
                    const who = people.flatMap((e) => (r.shifts[e.id]?.[d] ? [{ e, h: r.shifts[e.id][d]! }] : []))
                    return (
                      <td key={d} className={cn('h-14 border-r p-1.5 align-top last:border-r-0', !week.includes(d) && 'opacity-30')}>
                        <span className={cn('block', r.empty.includes(d) ? 'text-muted-foreground' : 'font-medium')}>{dayLabel(d)}</span>
                        {who.map(({ e, h }) => (
                          <span key={e.id} className={cn('mt-0.5 block truncate rounded-[3px] px-1 leading-4', people.indexOf(e) % 2 ? 'bg-info-soft' : 'bg-success-soft')}>
                            {e.name} {shortTime(h.start)}–{shortTime(h.end)}
                          </span>
                        ))}
                      </td>
                    )
                  })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.empty.length > 0 && (
        <p className="num m-0 text-[13px] text-muted-foreground">
          Без резерву: {r.empty.length} {plural(r.empty.length, ['робочий день', 'робочі дні', 'робочих днів'])} ({r.empty.map((d) => dayLabel(d)).join(', ')})
        </p>
      )}
    </div>
  )
}

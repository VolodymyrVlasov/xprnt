import { Plus, X } from 'lucide-react'
import { useState } from 'react'

import { DateInput } from '@/components/shared/DateInput'
import { Segmented } from '@/components/shared/Segmented'
import { TimeInput } from '@/components/shared/TimeInput'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { WeekDays } from '@/features/production/WeekDays'
import { ruleHours, ymd } from '@/features/production/model/calendar'
import type { Hours, WeekHours, WorkRule } from '@/features/production/types'
import { now } from '@/lib/clock'
import { cn } from '@/lib/utils'

import { DEFAULT_HOURS } from './view'

const NAMES = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд']
const daysOf = (w: WeekHours) => Object.keys(w).map(Number)
const sameHours = (w: WeekHours) => new Set(Object.values(w).map((h) => `${h!.start}${h!.end}`)).size <= 1

/** A repeating schedule: by days of the week (one or several alternating weeks) or «N через M» (Emp-Schedule-Edit). */
export function RuleEditor({ value: r, onChange, disabled }: { value: WorkRule; onChange: (r: WorkRule) => void; disabled?: boolean }) {
  const type = (t: WorkRule['type']) => {
    if (t === r.type) return
    const h = r.type === 'cycle' ? { start: r.start, end: r.end } : (Object.values(r.weeks[0] ?? {})[0] ?? DEFAULT_HOURS)
    onChange(t === 'cycle' ? { type: 'cycle', from: r.from, on: 2, off: 2, start: h.start, end: h.end } : { type: 'weekly', from: r.from, weeks: [Object.fromEntries([1, 2, 3, 4, 5].map((d) => [d, h]))] })
  }
  const from = (label: string) => (
    <Field label={label} className="w-[170px]">
      <DateInput className="h-10" disabled={disabled} value={r.from} onChange={(v) => v && onChange({ ...r, from: v })} ariaLabel={label} />
    </Field>
  )
  const weeks = (list: WeekHours[]) => r.type === 'weekly' && onChange({ ...r, weeks: list })
  return (
    <div className="flex flex-col gap-3">
      {!disabled && (
        <Segmented
          ariaLabel="Як повторюється"
          value={r.type}
          onChange={type}
          className="self-start"
          options={[
            { value: 'weekly', label: 'За днями тижня' },
            { value: 'cycle', label: 'Кілька через кілька' },
          ]}
        />
      )}
      {r.type === 'cycle' ? (
        <div className="flex flex-wrap gap-2.5">
          <Num label="Робочих днів" value={r.on} min={1} disabled={disabled} onChange={(on) => onChange({ ...r, on })} />
          <Num label="Вихідних" value={r.off} min={0} disabled={disabled} onChange={(off) => onChange({ ...r, off })} />
          <Time label="Початок" value={r.start} disabled={disabled} onChange={(start) => onChange({ ...r, start })} />
          <Time label="Кінець" value={r.end} disabled={disabled} onChange={(end) => onChange({ ...r, end })} />
          {from('Перший робочий день')}
        </div>
      ) : (
        <>
          {r.weeks.map((w, i) => (
            <Week key={i} title={r.weeks.length > 1 ? `${i + 1}-й тиждень` : null} value={w} disabled={disabled} onChange={(x) => weeks(r.weeks.map((y, k) => (k === i ? x : y)))} onRemove={r.weeks.length > 1 ? () => weeks(r.weeks.filter((_, k) => k !== i)) : undefined} />
          ))}
          {r.weeks.length > 1 && from('1-й тиждень починається')}
          {!disabled && (
            <Button variant="ghost" size="sm" className="self-start" onClick={() => weeks([...r.weeks, structuredClone(r.weeks.at(-1)!)])}>
              <Plus />
              Додати тиждень, що чергується
            </Button>
          )}
        </>
      )}
      <Preview rule={r} />
    </div>
  )
}

function Week({ title, value: w, onChange, onRemove, disabled }: { title: string | null; value: WeekHours; onChange: (w: WeekHours) => void; onRemove?: () => void; disabled?: boolean }) {
  const h = Object.values(w)[0] ?? DEFAULT_HOURS
  const [perDay, setPerDay] = useState(!sameHours(w))
  const all = (p: Partial<Hours>) => onChange(Object.fromEntries(daysOf(w).map((d) => [d, { ...w[d]!, ...p }])))
  return (
    <div className={cn('flex flex-col gap-2', title && 'rounded-md border p-3')}>
      {title && (
        <div className="flex h-6 items-center justify-between text-[13px] font-semibold">
          {title}
          {onRemove && !disabled && (
            <Button variant="ghost" size="icon-xs" aria-label={`Прибрати ${title}`} onClick={onRemove}>
              <X />
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2.5">
        <div className="pb-1">
          <WeekDays value={daysOf(w)} disabled={disabled} onChange={(days) => onChange(Object.fromEntries(days.map((d) => [d, w[d] ?? h])))} />
        </div>
        {!perDay && daysOf(w).length > 0 && (
          <>
            <Time label="Початок" value={h.start} disabled={disabled} onChange={(start) => all({ start })} />
            <Time label="Кінець" value={h.end} disabled={disabled} onChange={(end) => all({ end })} />
          </>
        )}
      </div>
      {perDay &&
        daysOf(w).map((d) => (
          <div key={d} className="flex items-center gap-2.5">
            <span className="w-6 pt-2 text-[13px] text-muted-foreground">{NAMES[d - 1]}</span>
            <Time label="Початок" value={w[d]!.start} disabled={disabled} onChange={(start) => onChange({ ...w, [d]: { ...w[d]!, start } })} />
            <Time label="Кінець" value={w[d]!.end} disabled={disabled} onChange={(end) => onChange({ ...w, [d]: { ...w[d]!, end } })} />
          </div>
        ))}
      {!disabled && daysOf(w).length > 1 && (
        <label className="flex cursor-pointer items-center gap-2 self-start text-[13px]">
          <Switch
            size="sm"
            checked={perDay}
            onCheckedChange={(on) => {
              setPerDay(on)
              if (!on) all(h)
            }}
          />
          Різні години за днями
        </label>
      )}
    </div>
  )
}

function Time({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <Field label={label} className="w-[110px]">
      <TimeInput value={value} disabled={disabled} onChange={onChange} />
    </Field>
  )
}

function Num({ label, value, min, onChange, disabled }: { label: string; value: number; min: number; onChange: (v: number) => void; disabled?: boolean }) {
  return (
    <Field label={label} className="w-[110px]">
      <Input type="number" min={min} max={31} className="num disabled:bg-background" value={value} disabled={disabled} onChange={(e) => onChange(Math.max(min, Math.min(31, Math.round(Number(e.target.value)) || 0)))} />
    </Field>
  )
}

/** Two weeks of the rule from this Monday: to check the first day of a cycle at a glance. */
export function Preview({ rule }: { rule: WorkRule }) {
  const today = ymd(now())
  const d0 = new Date(now())
  d0.setDate(d0.getDate() - ((d0.getDay() + 6) % 7))
  const days = Array.from({ length: 14 }, (_, i) => ymd(new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i)))
  return (
    <div aria-label="Два тижні за цим графіком" className="flex gap-1">
      {days.map((d, i) => {
        const h = ruleHours(rule, d)
        return (
          <span key={d} title={`${NAMES[i % 7]} ${d.slice(8)}.${d.slice(5, 7)} · ${h ? `${h.start}–${h.end}` : 'вихідний'}`} className={cn('num flex min-w-0 flex-1 whitespace-nowrap flex-col items-center rounded-[4px] py-1 text-[11px] leading-[14px]', h ? 'bg-success-soft' : 'bg-muted text-muted-foreground', d === today && 'shadow-[inset_0_0_0_1.5px_var(--primary)]', i === 7 && 'ml-1.5')}>
            {d.slice(8)}
            <span className="text-muted-foreground">{h ? `${Number(h.start.slice(0, 2))}–${Number(h.end.slice(0, 2))}` : '—'}</span>
          </span>
        )
      })}
    </div>
  )
}

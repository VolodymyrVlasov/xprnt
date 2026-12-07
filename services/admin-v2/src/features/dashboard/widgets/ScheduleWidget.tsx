import { addDays, format, startOfWeek } from 'date-fns'
import { uk } from 'date-fns/locale'
import { useState } from 'react'
import { useNavigate } from 'react-router'

import { Segmented } from '@/components/shared/Segmented'
import { now } from '@/lib/clock'
import { formatMinutes, formatPercent } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'
import type { ScheduleJob, ScheduleResponse, Workday } from '@/types'

import { useSchedule } from '../api'
import { WIDGETS } from '../widgetRegistry'
import type { WidgetProps } from './types'
import { Legend, Swatch, WidgetCard, WidgetError, WidgetSkeleton } from './WidgetCard'

type Scope = 'day' | 'week'

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
const jobDate = (j: ScheduleJob) => j.start.slice(0, 10)
const jobStart = (j: ScheduleJob) => toMin(j.start.slice(11, 16))

const HATCH = 'repeating-linear-gradient(45deg, var(--muted), var(--muted) 3px, var(--border) 3px, var(--border) 6px)'

function workGeometry(wd: Workday) {
  const start = toMin(wd.start)
  const end = toMin(wd.end)
  const lunchStart = toMin(wd.lunch_start)
  const lunchEnd = lunchStart + wd.lunch_minutes
  return { start, end, lunchStart, lunchEnd, workMinutes: end - start - wd.lunch_minutes }
}

function busyMinutesIn(jobs: ScheduleJob[], from: number, to: number) {
  return jobs.reduce((s, j) => {
    const a = jobStart(j)
    const b = a + j.duration
    return s + Math.max(0, Math.min(b, to) - Math.max(a, from))
  }, 0)
}

/** Widget-Schedule / Report-Schedule logic (logic/04-analytics.md): day = 10-min cells, week = hour fill. */
export function ScheduleWidget({ w, edit, initialScope }: WidgetProps & { initialScope: Scope }) {
  const [scope, setScope] = useState<Scope>(initialScope)
  const date = format(now(), 'yyyy-MM-dd')
  const q = useSchedule(date, scope)
  const navigate = useNavigate()

  return (
    <WidgetCard
      w={w}
      edit={edit}
      icon={WIDGETS.schedule.icon}
      title="Графік виробництва"
      titleId={initialScope === 'day' ? 'w-sch' : 'w-sch2'}
      action="Графік робіт"
      onAction={() => navigate('/production/schedule')}
      controls={
        <Segmented
          ariaLabel="Масштаб"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'day', label: 'День' },
            { value: 'week', label: 'Тиждень' },
          ]}
        />
      }
    >
      {q.isError ? (
        <WidgetError error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <WidgetSkeleton rows={6} height={22} />
      ) : scope === 'day' ? (
        <DayGrid data={q.data} date={date} onBusy={(n) => navigate(`/orders/${n}`)} />
      ) : (
        <WeekGrid data={q.data} />
      )}
    </WidgetCard>
  )
}

export function DayGrid({ data, date, onBusy }: { data: ScheduleResponse; date: string; onBusy: (orderNumber: string) => void }) {
  const g = workGeometry(data.workday)
  const step = data.workday.step
  const jobs = data.jobs.filter((j) => jobDate(j) === date)
  const n = now()
  const nowMin = n.getHours() * 60 + n.getMinutes()
  const perRow = 60 / step

  type Cell = { t: number; kind: 'busy' | 'free' | 'lunch'; job?: ScheduleJob }
  const cells: Cell[] = []
  for (let t = g.start; t < g.end; t += step) {
    if (t >= g.lunchStart && t < g.lunchEnd) {
      cells.push({ t, kind: 'lunch' })
      continue
    }
    const job = jobs.find((j) => jobStart(j) < t + step && jobStart(j) + j.duration > t)
    cells.push({ t, kind: job ? 'busy' : 'free', job })
  }
  const rows: Cell[][] = []
  for (let i = 0; i < cells.length; i += perRow) rows.push(cells.slice(i, i + perRow))

  const busy = cells.filter((c) => c.kind === 'busy').length * step
  const free = g.workMinutes - busy
  // «Наступне вікно» — first free interval ≥ 30 min after the current time
  let next: string | null = null
  let runStart: number | null = null
  for (const c of cells) {
    if (c.t + step <= nowMin) continue
    if (c.kind === 'free') {
      runStart ??= c.t
      if (c.t + step - runStart >= 30) {
        let end = c.t + step
        const idx = cells.indexOf(c)
        for (let k = idx + 1; k < cells.length && cells[k].kind === 'free'; k++) end = cells[k].t + step
        next = `${hhmm(runStart)}–${hhmm(end)}`
        break
      }
    } else runStart = null
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-5">
        <span>
          <span className="text-muted-foreground">Завантаження</span> <b className="num">{formatPercent((busy / g.workMinutes) * 100, 0)}</b>
        </span>
        <span>
          <span className="text-muted-foreground">Вільно</span> <b className="num">{formatMinutes(free)}</b>
        </span>
        <span>
          <span className="text-muted-foreground">Наступне вікно</span> <b className="num">{next ?? '—'}</b>
        </span>
      </div>
      <div
        className="grid items-center gap-[3px]"
        style={{ gridTemplateColumns: `48px repeat(${perRow}, minmax(0, 1fr))` }}
        aria-label={`Графік на ${format(n, 'dd.MM.yyyy')}: зайнято ${formatMinutes(busy)}, вільно ${formatMinutes(free)}`}
      >
        {rows.map((row) => (
          <Row key={row[0].t} label={hhmm(row[0].t)}>
            {row.map((c) => {
              const isNow = nowMin >= c.t && nowMin < c.t + step
              const title = `${hhmm(c.t)} · ${c.kind === 'lunch' ? 'Обід' : c.job ? `${c.job.order_number} · ${c.job.operation}` : 'Вільно'}`
              return (
                <button
                  key={c.t}
                  type="button"
                  title={title}
                  aria-label={title}
                  disabled={c.kind === 'lunch'}
                  onClick={() => (c.job ? onBusy(c.job.order_number) : notImplemented(`Нове завдання на ${hhmm(c.t)}`))}
                  className={cn(
                    'relative h-[22px] cursor-pointer overflow-hidden rounded-[3px] border-none p-0 disabled:cursor-default',
                    c.kind === 'busy' && 'bg-chart-1',
                    c.kind === 'free' && 'bg-success-soft shadow-[inset_0_0_0_1px_var(--border)]',
                    isNow && 'z-[1] outline-2 outline-offset-1 outline-foreground',
                  )}
                  style={c.kind === 'lunch' ? { background: HATCH } : undefined}
                />
              )
            })}
          </Row>
        ))}
      </div>
      <Legend
        items={[
          { swatch: <Swatch className="bg-success-soft shadow-[inset_0_0_0_1px_var(--border)]" />, label: 'вільно' },
          { swatch: <Swatch className="bg-chart-1" />, label: 'заплановано' },
          { swatch: <Swatch style={{ background: HATCH }} />, label: `обід ${data.workday.lunch_minutes} хв` },
          { swatch: <Swatch className="shadow-[inset_0_0_0_2px_var(--foreground)]" />, label: `зараз ${format(n, 'HH:mm')}` },
        ]}
      />
    </>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <span className="num pr-1.5 text-right text-xs leading-4 text-muted-foreground">{label}</span>
      {children}
    </>
  )
}

const dayShort = (d: Date) => {
  const s = format(d, 'EEEEEE', { locale: uk })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function WeekGrid({ data }: { data: ScheduleResponse }) {
  const g = workGeometry(data.workday)
  const n = now()
  const monday = startOfWeek(n, { weekStartsOn: 1 })
  const days = Array.from({ length: 5 }, (_, i) => addDays(monday, i))
  const hours = Array.from({ length: Math.ceil((g.end - g.start) / 60) }, (_, i) => g.start + i * 60)
  const today = format(n, 'yyyy-MM-dd')
  const nowMin = n.getHours() * 60 + n.getMinutes()

  const perDay = days.map((d) => {
    const key = format(d, 'yyyy-MM-dd')
    const jobs = data.jobs.filter((j) => jobDate(j) === key)
    return { d, key, jobs, busy: busyMinutesIn(jobs, g.start, g.end) }
  })
  const totalBusy = perDay.reduce((s, x) => s + x.busy, 0)
  const freest = perDay.reduce((a, b) => (b.busy < a.busy ? b : a))
  const freestName = format(freest.d, 'EEEE', { locale: uk }).replace('’', 'ʼ')

  return (
    <>
      <div className="flex flex-wrap items-center gap-5">
        <span>
          <span className="text-muted-foreground">Завантаження тижня</span>{' '}
          <b className="num">{formatPercent((totalBusy / (g.workMinutes * days.length)) * 100, 0)}</b>
        </span>
        <span>
          <span className="text-muted-foreground">Найвільніший день</span> <b>{freestName}</b>
        </span>
      </div>
      <div
        className="grid items-center gap-[3px]"
        style={{ gridTemplateColumns: `72px repeat(${hours.length}, minmax(0, 1fr))` }}
        aria-label={`Завантаження тижня ${format(days[0], 'dd')}–${format(days[4], 'dd.MM.yyyy')}`}
      >
        <span />
        {hours.map((h) => (
          <span key={h} className="num text-center text-xs leading-4 text-muted-foreground">
            {h / 60}
          </span>
        ))}
        {perDay.map(({ d, key, jobs }) => (
          <WeekRow key={key} label={`${dayShort(d)} ${format(d, 'dd.MM')}`} bold={key === today}>
            {hours.map((h) => {
              const lunchFrom = Math.max(h, g.lunchStart)
              const lunchTo = Math.min(h + 60, g.lunchEnd)
              const lunch = Math.max(0, lunchTo - lunchFrom)
              const busy = busyMinutesIn(jobs, h, h + 60)
              const pct = Math.round((busy / 60) * 100)
              const title = `${dayShort(d)} ${format(d, 'dd.MM')}, ${hhmm(h)} · зайнято ${pct} %`
              return (
                <div
                  key={h}
                  title={title}
                  className={cn(
                    'relative h-[26px] overflow-hidden rounded-[3px] bg-success-soft shadow-[inset_0_0_0_1px_var(--border)]',
                    key === today && nowMin >= h && nowMin < h + 60 && 'z-[1] overflow-visible outline-2 outline-offset-1 outline-foreground',
                  )}
                >
                  {lunch > 0 && (
                    <div className="absolute inset-y-0" style={{ left: `${((lunchFrom - h) / 60) * 100}%`, width: `${(lunch / 60) * 100}%`, background: HATCH }} />
                  )}
                  {busy > 0 && (
                    <div className="absolute inset-y-0 bg-chart-1" style={{ left: `${lunch > 0 && lunchFrom === h ? (lunch / 60) * 100 : 0}%`, width: `${(busy / 60) * 100}%` }} />
                  )}
                </div>
              )
            })}
          </WeekRow>
        ))}
      </div>
      <Legend
        items={[
          { swatch: <Swatch className="bg-success-soft shadow-[inset_0_0_0_1px_var(--border)]" />, label: 'вільно' },
          { swatch: <Swatch className="bg-chart-1" />, label: 'заплановано' },
          { swatch: <Swatch style={{ background: HATCH }} />, label: `обід ${data.workday.lunch_minutes} хв` },
          { swatch: <Swatch className="shadow-[inset_0_0_0_2px_var(--foreground)]" />, label: `зараз ${format(n, 'HH:mm')}` },
        ]}
      />
    </>
  )
}

function WeekRow({ label, bold, children }: { label: string; bold: boolean; children: React.ReactNode }) {
  return (
    <>
      <span className={cn('num pr-1.5 text-xs leading-4 whitespace-nowrap', bold ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{label}</span>
      {children}
    </>
  )
}

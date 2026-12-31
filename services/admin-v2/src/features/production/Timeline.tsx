import { Pin } from 'lucide-react'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { now } from '@/lib/clock'
import { formatMinutes } from '@/lib/format'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'

import { lunchOf, toHHMM, toMin, ymd } from './model/calendar'
import type { TimelineRow } from './rows'
import type { BranchHours, BranchPlan, PlanTask, Segment, Ymd } from './types'
import { dayLabel, HATCH, KIND_COLOR, KIND_LABEL, KINDS, loadOf, minuteOf, percent, piecesOn, rowsOf } from './view'

/** One day of the workshop: rows of people or machines, bars of operations (Report-Schedule, Widget-Schedule). */
export function Timeline({ rows, branch, day, compact, renderTask }: { rows: TimelineRow[]; branch: BranchHours; day: Ymd; compact?: boolean; renderTask: (t: PlanTask) => React.ReactNode }) {
  const a = toMin(branch.start)
  const b = toMin(branch.end)
  const pos = (from: number, to: number) => ({ left: `${((from - a) / (b - a)) * 100}%`, width: `${((to - from) / (b - a)) * 100}%` })
  const hours = Array.from({ length: Math.ceil((b - a) / 60) }, (_, i) => a + i * 60)
  const [lunchA, lunchB] = lunchOf(branch)
  const at = now()
  const nowMin = at.getHours() * 60 + at.getMinutes()
  const showNow = ymd(at) === day && nowMin >= a && nowMin <= b
  const cols = compact ? 'grid-cols-[104px_minmax(0,1fr)]' : 'grid-cols-[190px_minmax(0,1fr)] phone:grid-cols-[120px_minmax(0,1fr)]'
  return (
    <div role="table" aria-label={`Графік на ${dayLabel(day)}`} className={cn('flex flex-col', !compact && 'phone:min-w-[760px]')}>
      <div role="row" className={cn('grid', cols)}>
        <span role="columnheader" aria-label="Виконавець" />
        <div role="columnheader" aria-label="Години" className="relative h-5">
          {hours.map((h) => (
            <span key={h} className="num absolute text-xs leading-4 text-muted-foreground" style={{ left: pos(h, h).left }}>
              {compact ? h / 60 : toHHMM(h)}
            </span>
          ))}
        </div>
      </div>
      {rows.map((r) => (
        <div key={r.id} role="row" className={cn('grid items-stretch border-t', cols)}>
          <div role="rowheader" className={cn('flex min-w-0 flex-col justify-center pr-3', compact ? 'py-1.5' : 'py-2.5')}>
            <span className={cn('truncate font-medium', compact ? 'text-xs leading-4' : 'text-sm leading-5')}>{compact ? r.title.split(' ')[0] : r.title}</span>
            <span className="num truncate text-xs leading-4 text-muted-foreground">{compact ? r.sub.split(' · ')[0] : r.sub}</span>
          </div>
          <div role="cell" className={cn('relative', compact ? 'h-11' : 'h-16')} style={{ background: r.open ? HATCH : undefined }}>
            {(r.open ?? []).map((s) => (
              <span key={s.start} className="absolute inset-y-0 bg-success-soft" style={pos(minuteOf(s.start), minuteOf(s.end))} />
            ))}
            {hours.slice(1).map((h) => (
              <span key={h} className="absolute inset-y-0 w-px bg-border" style={{ left: pos(h, h).left }} />
            ))}
            {r.open === null && <span className="absolute inset-y-0" style={{ ...pos(lunchA, lunchB), background: HATCH }} />}
            {piecesOn(r.tasks, day).map(({ task, segment }) => (
              <TaskBar key={`${task.id}:${segment.start}`} task={task} segment={segment} compact={compact} style={pos(minuteOf(segment.start), minuteOf(segment.end))}>
                {renderTask(task)}
              </TaskBar>
            ))}
            {showNow && <span className="pointer-events-none absolute inset-y-0 z-[2] w-0.5 -translate-x-1/2 bg-destructive" style={{ left: pos(nowMin, nowMin).left }} />}
          </div>
        </div>
      ))}
    </div>
  )
}

/** a shorter bar has no room for the order number, it is in the tooltip */
const LABEL_MIN = 50

function TaskBar({ task, segment, compact, style, children }: { task: PlanTask; segment: Segment; compact?: boolean; style: React.CSSProperties; children: React.ReactNode }) {
  const title = `${segment.start.slice(11)}–${segment.end.slice(11)} · ${task.order} · ${KIND_LABEL[task.kind]}: ${task.opName}`
  const color = KIND_COLOR[task.kind]
  // a phone has no room for a card beside the bar: it comes from below (Mob-Person-Task)
  const phone = usePhone()
  const [Root, Trigger] = phone ? [Sheet, SheetTrigger] : [Popover, PopoverTrigger]
  return (
    <Root>
      <Trigger asChild>
        <button
          type="button"
          title={title}
          aria-label={title}
          className="absolute inset-y-1 z-[1] flex cursor-pointer flex-col items-start justify-center overflow-hidden rounded-[4px] border border-l-[3px] px-1 text-left text-[11px] leading-[14px] text-foreground hover:brightness-95 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none data-[state=open]:ring-2 data-[state=open]:ring-ring"
          style={{ ...style, borderColor: color, background: `color-mix(in oklab, ${color} 22%, var(--card))` }}
        >
          {!compact && minuteOf(segment.end) - minuteOf(segment.start) >= LABEL_MIN && (
            <>
              <span className="num flex max-w-full items-center gap-0.5 font-semibold whitespace-nowrap">
                {task.pinned && <Pin className="size-2.5 flex-none" />}
                {task.order}
              </span>
              <span className="max-w-full truncate">{task.opName}</span>
            </>
          )}
        </button>
      </Trigger>
      {phone ? (
        <SheetContent side="bottom" showCloseButton={false} aria-describedby={undefined} className="max-h-[85dvh] gap-0 overflow-y-auto rounded-t-2xl bg-popover pb-[env(safe-area-inset-bottom)]">
          <SheetTitle className="sr-only">{title}</SheetTitle>
          {children}
        </SheetContent>
      ) : (
        <PopoverContent align="start" className="w-[340px] p-0">
          {children}
        </PopoverContent>
      )}
    </Root>
  )
}

/** Load of people by days (week scale). */
export function WeekLoad({ plan, days, compact, onDay }: { plan: BranchPlan; days: Ymd[]; compact?: boolean; onDay?: (d: Ymd) => void }) {
  const today = ymd(now())
  const grid = { gridTemplateColumns: `${compact ? 104 : 170}px repeat(${days.length}, minmax(0, 1fr))` }
  return (
    <div role="table" aria-label="Завантаження тижня" className="flex flex-col">
      <div role="row" className="grid gap-x-1.5 pb-1.5" style={grid}>
        <span role="columnheader" aria-label="Виконавець" />
        {days.map((d) => (
          <span key={d} role="columnheader" className={cn('num text-xs leading-4', d === today ? 'font-semibold' : 'text-muted-foreground')}>
            {dayLabel(d)}
          </span>
        ))}
      </div>
      {rowsOf(plan.people, plan.tasks, days).map((p) => (
        <div key={p.id} role="row" className={cn('grid items-center gap-x-1.5 border-t', compact ? 'py-1.5' : 'py-2.5')} style={grid}>
          <div role="rowheader" className="flex min-w-0 flex-col pr-3">
            <span className={cn('truncate font-medium', compact ? 'text-xs leading-4' : 'text-sm leading-5')}>{compact ? p.name.split(' ')[0] : p.name}</span>
            {!compact && <span className="truncate text-xs leading-4 text-muted-foreground">{p.title}</span>}
          </div>
          {days.map((d) => {
            const { busy, work } = loadOf(p, plan.tasks, d)
            const pct = percent(busy, work)
            const title = work ? `${dayLabel(d)}: зайнято ${formatMinutes(busy)} із ${formatMinutes(work)}` : `${dayLabel(d)}: не працює`
            return (
              <button key={d} type="button" role="cell" title={title} aria-label={title} disabled={!onDay} onClick={() => onDay?.(d)} className={cn('relative flex cursor-pointer flex-col justify-center overflow-hidden rounded-[4px] border px-1.5 text-left disabled:cursor-default', compact ? 'h-8' : 'h-[52px]', work ? 'bg-success-soft' : 'border-transparent')} style={work ? undefined : { background: HATCH }}>
                {work > 0 && <span className="absolute inset-y-0 left-0 bg-chart-1/30" style={{ width: `${pct}%` }} />}
                {work > 0 && <span className="num relative text-[13px] leading-[18px] font-semibold">{pct} %</span>}
                {work > 0 && !compact && <span className="num relative truncate text-[11px] leading-4 text-muted-foreground">вільно {formatMinutes(Math.max(0, work - busy))}</span>}
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

const Dot = ({ children, style, className }: { children: string; style?: React.CSSProperties; className?: string }) => (
  <span className="flex items-center gap-1.5 text-xs leading-4 text-muted-foreground">
    <i className={cn('size-2.5 flex-none rounded-[2px]', className)} style={style} />
    {children}
  </span>
)

export function PlanLegend({ week }: { week?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
      {week ? <Dot className="bg-chart-1/40">зайнято</Dot> : KINDS.map((k) => <Dot key={k} style={{ background: KIND_COLOR[k] }}>{KIND_LABEL[k].toLowerCase()}</Dot>)}
      <Dot className="bg-success-soft shadow-[inset_0_0_0_1px_var(--border)]">вільно</Dot>
      <Dot style={{ background: HATCH }}>{week ? 'не працює' : 'обід або не працює'}</Dot>
    </div>
  )
}

/** Words, colours and sums of the plan of the workshop for the screens. */
import { format, parseISO } from 'date-fns'
import { uk } from 'date-fns/locale'

import { toMin } from './model/calendar'
import type { OpKind, PlanPerson, PlanTask, Segment, Ymd } from './types'

export const KIND_LABEL: Record<OpKind, string> = { print: 'Друк', coat: 'Ламінація', cut: 'Порізка', post: 'Постобробка', pack: 'Пакування' }
export const KIND_COLOR: Record<OpKind, string> = { print: 'var(--chart-1)', coat: 'var(--chart-2)', cut: 'var(--chart-3)', post: 'var(--chart-4)', pack: 'var(--chart-5)' }
export const KINDS = Object.keys(KIND_LABEL) as OpKind[]

export const HATCH = 'repeating-linear-gradient(45deg, var(--muted), var(--muted) 3px, var(--border) 3px, var(--border) 6px)'

/** «2026-11-25T10:20» → minutes from midnight */
export const minuteOf = (iso: string) => toMin(iso.slice(11, 16))
export const dayOf = (iso: string): Ymd => iso.slice(0, 10)

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const weekday = (day: Ymd) => cap(format(parseISO(day), 'EEEEEE', { locale: uk }))
export const dayLabel = (day: Ymd) => `${weekday(day)} ${format(parseISO(day), 'dd.MM')}`
/** «сьогодні о 18:00», «завтра о 18:00», «пн 30.11 о 18:00» */
export function whenLabel(iso: string, today: Ymd): string {
  const day = dayOf(iso)
  const left = Math.round((parseISO(day).getTime() - parseISO(today).getTime()) / 86_400_000)
  return `${left === 0 ? 'сьогодні' : left === 1 ? 'завтра' : dayLabel(day).toLowerCase()} о ${iso.slice(11, 16)}`
}

const minutes = (list: Segment[]) => list.reduce((s, x) => s + minuteOf(x.end) - minuteOf(x.start), 0)
/** pieces of work that fall on a day */
export const piecesOn = (tasks: PlanTask[], day: Ymd) => tasks.flatMap((task) => task.segments.filter((s) => dayOf(s.start) === day).map((segment) => ({ task, segment })))

/** the load of a person on a day, minutes */
export function loadOf(p: PlanPerson, tasks: PlanTask[], day: Ymd) {
  const busy = minutes(piecesOn(tasks.filter((t) => t.employeeId === p.id), day).map((x) => x.segment))
  const work = minutes(p.days[day] ?? [])
  return { busy, work, free: Math.max(0, work - busy) }
}
export const percent = (busy: number, work: number) => (work ? Math.min(100, Math.round((busy / work) * 100)) : 0)

/** people who get a row: the main ones always, the rest — when they have a shift or work */
export const rowsOf = (people: PlanPerson[], tasks: PlanTask[], days: Ymd[]) => people.filter((p) => p.plan === 'main' || days.some((d) => (p.days[d]?.length ?? 0) > 0) || tasks.some((t) => t.employeeId === p.id && t.segments.some((s) => days.includes(dayOf(s.start)))))

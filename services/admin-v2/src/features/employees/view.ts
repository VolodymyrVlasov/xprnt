/** Words of the section «Працівники». */
import { format, parseISO } from 'date-fns'

import { isoDay, ymd } from '@/features/production/model/calendar'
import type { AbsenceType, Employee, Hours, PlanRole, WeekHours, WorkRule } from '@/features/production/types'
import { now } from '@/lib/clock'
import { plural } from '@/lib/format'

export const PLAN_LABEL: Record<PlanRole, string> = { main: 'Основний', reserve: 'Резерв', none: 'Не планується' }
export const PLAN_CLASS: Record<PlanRole, string> = { main: 'bg-success-soft text-success', reserve: 'bg-info-soft text-info', none: 'bg-muted text-muted-foreground' }
export const ABSENCE_LABEL: Record<AbsenceType, string> = { vacation: 'Відпустка', sick: 'Лікарняний', dayoff: 'Вихідний' }

const DAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд']
export const fullName = (e: Pick<Employee, 'name' | 'lastname'>) => `${e.name} ${e.lastname}`.trim()
/** «Основна філія» and «Також працює»; an admin may take a shift in any branch */
export const canWorkAt = (e: Pick<Employee, 'branchId' | 'extraBranchIds' | 'role'>, branchId: string) => e.role === 'admin' || e.branchId === branchId || e.extraBranchIds.includes(branchId)
export const initials = (e: Pick<Employee, 'name' | 'lastname'>) => `${e.name.charAt(0)}${e.lastname.charAt(0)}`

/** «пн–пт 07:00–15:00», «пн, ср 10:00–14:00» */
export function weekText(w: WeekHours): string {
  const groups: { hours: string; days: number[] }[] = []
  for (let d = 1; d <= 7; d++) {
    const h = w[d]
    if (!h) continue
    const hours = `${h.start}–${h.end}`
    const last = groups.at(-1)
    if (last?.hours === hours && last.days.at(-1) === d - 1) last.days.push(d)
    else groups.push({ hours, days: [d] })
  }
  return groups.map((g) => `${g.days.length > 2 ? `${DAYS[g.days[0] - 1]}–${DAYS[g.days.at(-1)! - 1]}` : g.days.map((d) => DAYS[d - 1]).join(', ')} ${g.hours}`).join('; ') || 'вихідний тиждень'
}

export function ruleText(r: WorkRule): string {
  if (r.type === 'cycle') return `${r.on} ${plural(r.on, ['робочий', 'робочі', 'робочих'])} через ${r.off} ${plural(r.off, ['вихідний', 'вихідні', 'вихідних'])}, ${r.start}–${r.end}, з ${format(parseISO(r.from), 'dd.MM.yyyy')}`
  return r.weeks.length === 1 ? weekText(r.weeks[0]) : r.weeks.map((w, i) => `${i + 1}-й тиждень: ${weekText(w)}`).join(' · ')
}

export const isWeekend = (day: string) => isoDay(day) > 5

export const DEFAULT_HOURS: Hours = { start: '10:00', end: '19:00' }
export const newRule = (): WorkRule => ({ type: 'weekly', from: ymd(now()), weeks: [Object.fromEntries([1, 2, 3, 4, 5].map((d) => [d, DEFAULT_HOURS]))] })

/** «10:00» → «10», «16:30» stays */
export const shortTime = (t: string) => t.replace(/^0/, '').replace(':00', '')

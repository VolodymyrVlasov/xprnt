/** Working time of people: schedules, shifts, absences, the other job. Plain TS, minutes from midnight. */
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'

import type { BranchHours, CalendarBranch, Employee, Hours, ShiftHours, ShiftMap, WorkRule, WorkSchedule, Ymd } from '../types'

export type Interval = [from: number, to: number]

export const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
export const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
export const ymd = (d: Date): Ymd => format(d, 'yyyy-MM-dd')
/** 1 — Monday … 7 — Sunday */
export const isoDay = (day: Ymd) => ((parseISO(day).getDay() + 6) % 7) + 1

export function daysBetween(from: Ymd, to: Ymd): Ymd[] {
  const a = parseISO(from)
  return Array.from({ length: Math.max(0, differenceInCalendarDays(parseISO(to), a) + 1) }, (_, i) => ymd(addDays(a, i)))
}

/** hours of a repeating schedule on a day; null — a day off */
export function ruleHours(rule: WorkRule, day: Ymd): Hours | null {
  if (rule.type === 'weekly') {
    if (!rule.weeks.length) return null
    // whole weeks from the Monday of `from`
    const w = Math.floor((differenceInCalendarDays(parseISO(day), parseISO(rule.from)) + isoDay(rule.from) - 1) / 7)
    return rule.weeks[((w % rule.weeks.length) + rule.weeks.length) % rule.weeks.length][isoDay(day)] ?? null
  }
  const len = rule.on + rule.off
  if (len <= 0) return null
  const n = differenceInCalendarDays(parseISO(day), parseISO(rule.from))
  return ((n % len) + len) % len < rule.on ? { start: rule.start, end: rule.end } : null
}

/** an empty cut (a branch without lunch) does not divide the day */
export const subtract = (list: Interval[], [a, b]: Interval): Interval[] =>
  list.flatMap(([x, y]) => (b <= x || a >= y || a === b ? [[x, y] as Interval] : ([[x, a], [b, y]] as Interval[]).filter(([p, q]) => q > p)))
export const length = (list: Interval[]) => list.reduce((s, [a, b]) => s + b - a, 0)

export const lunchOf = (b: BranchHours): Interval => [toMin(b.lunchStart), toMin(b.lunchStart) + b.lunchMinutes]
export const isAbsent = (e: Employee, day: Ymd) => e.absences.find((x) => x.from <= day && day <= x.to) ?? null

export interface Calendar {
  /** every branch: a person may have a shift in another one */
  branches: CalendarBranch[]
  schedules: WorkSchedule[]
  shifts: ShiftMap
}

export const branchHours = (c: Calendar, id: string): BranchHours => (c.branches.find((b) => b.id === id) ?? c.branches[0]).hours

/** the shift of a person: set by hand, else by the schedule in the main branch; none on its days off, unless set by hand */
export function shiftOf(e: Employee, day: Ymd, c: Calendar): Required<ShiftHours> | null {
  if (isAbsent(e, day)) return null
  const own = c.shifts[e.id]?.[day]
  if (own !== undefined) return own && { ...own, branchId: own.branchId ?? e.branchId }
  const rule = c.schedules.find((s) => s.id === e.scheduleId)?.rule
  const h = rule && branchHours(c, e.branchId).days.includes(isoDay(day)) ? ruleHours(rule, day) : null
  return h && { ...h, branchId: e.branchId }
}

/** working intervals of a day: the shift inside the hours of its branch, without lunch. With `branchId` — only in that branch */
export function workIntervals(e: Employee, day: Ymd, c: Calendar, branchId?: string): Interval[] {
  const h = shiftOf(e, day, c)
  if (!h || (branchId && h.branchId !== branchId)) return []
  const branch = branchHours(c, h.branchId)
  const a = Math.max(toMin(h.start), toMin(branch.start))
  const b = Math.min(toMin(h.end), toMin(branch.end))
  return b > a ? subtract([[a, b]], lunchOf(branch)) : []
}

/** when a person could work here: the hours of the branch minus the other job with the way. The longest piece */
export function freeWindow(e: Employee, day: Ymd, branch: BranchHours): Interval | null {
  if (isAbsent(e, day) || !branch.days.includes(isoDay(day))) return null
  let free: Interval[] = [[toMin(branch.start), toMin(branch.end)]]
  const busy = e.otherJob && ruleHours(e.otherJob.rule, day)
  if (busy) free = subtract(free, [toMin(busy.start) - e.otherJob!.travelMin, toMin(busy.end) + e.otherJob!.travelMin])
  return free.sort((x, y) => y[1] - y[0] - (x[1] - x[0]))[0] ?? null
}

/**
 * «Розподілити порівну»: shifts of people who also work elsewhere. One person a day; when several are free on
 * the same day it may be divided between two. Aims, in order of weight: equal hours, equal days, no empty days.
 */
import type { BranchHours, DistributeInput, DistributeResult, Employee, Hours, ShiftMap, Ymd } from '../types'
import { addDays, parseISO } from 'date-fns'

import { daysBetween, freeWindow, type Interval, isoDay, length, lunchOf, subtract, toHHMM, ymd } from './calendar'

type DayPlan = { who: number; at: Interval }[]

const STEP = 30
const HOURS_WEIGHT = 1.5
const DAY_WEIGHT = 120
/** a day with somebody is better than two people on one day */
const COVERED_DAY = 40
/** without equal days: the price of one more trip */
const TRIP = 60

/** `busy` — the person already has a shift in another branch on that day */
export function distribute(all: Employee[], branch: BranchHours, input: DistributeInput, busy: (e: Employee, day: Ymd) => boolean = () => false): DistributeResult {
  const people = input.ids.flatMap((id) => all.find((e) => e.id === id) ?? [])
  const days = daysBetween(input.from, input.to).filter((d) => branch.days.includes(isoDay(d)))
  const lunch = lunchOf(branch)
  const net = (at: Interval) => length(subtract([at], lunch))
  // the Monday of the week of a day
  const weeks = days.map((d) => ymd(addDays(parseISO(d), 1 - isoDay(d))))

  // ---- what each day may look like
  const options: DayPlan[][] = days.map((day) => {
    const free = people.map((e, who) => {
      const at = busy(e, day) ? null : freeWindow(e, day, branch)
      if (!at) return []
      // the whole window, or a shorter shift at its beginning or end
      const sizes = [at[1] - at[0], ...[input.minShiftMin, input.minShiftMin + 60, input.minShiftMin + 120].flatMap((x) => [x, x + branch.lunchMinutes])]
      const parts = sizes.flatMap((x): Interval[] => (x <= at[1] - at[0] ? [[at[0], at[0] + x], [at[1] - x, at[1]]] : []))
      return parts.filter((p, i) => net(p) >= input.minShiftMin && parts.findIndex((q) => q[0] === p[0] && q[1] === p[1]) === i).map((p) => ({ who, at: p }))
    })
    const out: DayPlan[] = [[], ...free.flat().map((x) => [x])]
    for (const a of free.flat()) for (const b of free.flat()) if (a.who !== b.who && a.at[1] <= b.at[0]) out.push([a, b])
    return out
  })

  const sums = (plan: DayPlan[]) => {
    const minutes = people.map(() => 0)
    const count = people.map(() => 0)
    const week = new Map<string, number>()
    plan.forEach((d, i) =>
      d.forEach((x) => {
        const m = net(x.at)
        minutes[x.who] += m
        count[x.who]++
        const k = `${x.who}:${weeks[i]}`
        week.set(k, (week.get(k) ?? 0) + m)
      }),
    )
    return { minutes, count, over: input.maxWeekMin === null ? 0 : [...week.values()].reduce((s, m) => s + Math.max(0, m - input.maxWeekMin!), 0) }
  }
  const spread = (x: number[]) => (x.length ? Math.max(...x) - Math.min(...x) : 0)
  const score = (plan: DayPlan[]) => {
    const s = sums(plan)
    return s.minutes.reduce((a, b) => a + b, 0) - HOURS_WEIGHT * spread(s.minutes) + COVERED_DAY * plan.filter((d) => d.length).length - (input.equalDays ? DAY_WEIGHT * spread(s.count) : TRIP * s.count.reduce((a, b) => a + b, 0)) - 10 * s.over
  }

  // ---- improve one day, then two days at once, while it helps
  const plan: DayPlan[] = days.map(() => [])
  let best = score(plan)
  const attempt = (changes: [number, DayPlan][]) => {
    const was = changes.map(([i]) => plan[i])
    for (const [i, d] of changes) plan[i] = d
    const s = score(plan)
    if (s > best + 1e-6) {
      best = s
      return true
    }
    changes.forEach(([i], k) => (plan[i] = was[k]))
    return false
  }
  for (let again = true; again; ) {
    again = false
    for (let i = 0; i < days.length; i++) for (const o of options[i]) if (attempt([[i, o]])) again = true
    if (again) continue
    for (let i = 0; i < days.length; i++) for (let j = i + 1; j < days.length; j++) for (const a of options[i]) for (const b of options[j]) if (attempt([[i, a], [j, b]])) again = true
  }

  // ---- the rest of the difference: later start or earlier end of the longest shifts
  for (let guard = 0; guard < 1000; guard++) {
    const { minutes } = sums(plan)
    const most = minutes.indexOf(Math.max(...minutes))
    if (spread(minutes) < STEP) break
    const shift = plan
      .flat()
      .filter((x) => x.who === most && net(x.at) - STEP >= input.minShiftMin)
      .sort((x, y) => net(y.at) - net(x.at))[0]
    if (!shift) break
    const i = plan.findIndex((d) => d.includes(shift))
    // the part next to the shift of the other person stays joined to it
    const first = plan[i].length > 1 && plan[i][0] === shift
    const at: Interval = first || shift.at[0] > lunch[0] ? [shift.at[0] + STEP, shift.at[1]] : [shift.at[0], shift.at[1] - STEP]
    plan[i] = plan[i].map((x) => (x === shift ? { ...x, at } : x))
    if (spread(sums(plan).minutes) >= spread(minutes)) {
      plan[i] = plan[i].map((x) => (x.at === at ? shift : x))
      break
    }
  }

  const { minutes, count } = sums(plan)
  const shifts: ShiftMap = {}
  people.forEach((e, who) => {
    const own: Record<Ymd, Hours | null> = {}
    days.forEach((d, i) => {
      if (busy(e, d)) return
      const x = plan[i].find((y) => y.who === who)
      own[d] = x ? { start: toHHMM(x.at[0]), end: toHHMM(x.at[1]) } : null
    })
    shifts[e.id] = own
  })
  return { shifts, totals: Object.fromEntries(people.map((e, i) => [e.id, { days: count[i], minutes: minutes[i] }])), empty: days.filter((_, i) => !plan[i].length) }
}

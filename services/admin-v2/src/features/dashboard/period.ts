import { addDays, differenceInCalendarDays, endOfMonth, format, isLastDayOfMonth, startOfWeek, startOfYear, subMonths, subYears } from 'date-fns'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { now } from '@/lib/clock'
import { formatRange } from '@/lib/format'

export type PeriodPreset = 'today' | 'week' | 'year' | 'custom'

export interface Period {
  preset: PeriodPreset
  /** yyyy-MM-dd */
  from: string
  to: string
}

const ymd = (d: Date) => format(d, 'yyyy-MM-dd')
export const parseYmd = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** «Сьогодні» = current day; «Тиждень» = Monday … now; «Рік» = 1 January … now (Widget-Finance note). */
export function presetPeriod(preset: Exclude<PeriodPreset, 'custom'>): Period {
  const n = now()
  const from = preset === 'today' ? n : preset === 'week' ? startOfWeek(n, { weekStartsOn: 1 }) : startOfYear(n)
  return { preset, from: ymd(from), to: ymd(n) }
}

export function customPeriod(from: Date, to: Date): Period {
  return { preset: 'custom', from: ymd(from), to: ymd(to) }
}

/**
 * Same stretch of the previous period: Mon–Wed of last week, 1–25 of last month. The server compares with these very
 * dates, so what the page says is what was counted.
 */
export function prevRange(p: Period): { from: Date; to: Date } {
  const from = parseYmd(p.from)
  const to = parseYmd(p.to)
  const len = differenceInCalendarDays(to, from) + 1
  if (p.preset === 'year' || len > 300) {
    return { from: new Date(from.getFullYear() - 1, from.getMonth(), from.getDate()), to: new Date(to.getFullYear() - 1, to.getMonth(), to.getDate()) }
  }
  if (p.preset === 'custom' && len > 1 && from.getDate() === 1 && from.getMonth() === to.getMonth()) {
    const last = endOfMonth(subMonths(from, 1))
    return { from: subMonths(from, 1), to: to.getDate() < last.getDate() && !isLastDayOfMonth(to) ? new Date(last.getFullYear(), last.getMonth(), to.getDate()) : last }
  }
  const prevFrom = addDays(from, p.preset === 'today' || (len === 1 && p.preset === 'custom') ? -1 : -7 * Math.ceil(len / 7))
  return { from: prevFrom, to: addDays(prevFrom, len - 1) }
}

/** the same dates a year ago (Report-Finance) */
export function lastYear(p: Period): { from: Date; to: Date } {
  return { from: subYears(parseYmd(p.from), 1), to: subYears(parseYmd(p.to), 1) }
}

export function periodLabel(p: Period): string {
  return formatRange(parseYmd(p.from), parseYmd(p.to))
}

interface PeriodState {
  /** Global dashboard period (buttons in the «Фінанси» header), saved for the user */
  global: Record<string, Period>
  revenue: Record<string, Period>
  setGlobal: (userId: string, p: Period) => void
  setRevenue: (userId: string, p: Period) => void
}

export const usePeriodStore = create<PeriodState>()(
  persist(
    (set) => ({
      global: {},
      revenue: {},
      setGlobal: (userId, p) => set((s) => ({ global: { ...s.global, [userId]: p } })),
      setRevenue: (userId, p) => set((s) => ({ revenue: { ...s.revenue, [userId]: p } })),
    }),
    { name: 'xprnt-dashboard-period' },
  ),
)

export function defaultRevenuePeriod(): Period {
  const n = now()
  return customPeriod(new Date(n.getFullYear(), n.getMonth(), 1), n)
}

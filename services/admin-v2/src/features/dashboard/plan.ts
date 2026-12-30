import { format, parseISO } from 'date-fns'
import { uk } from 'date-fns/locale'

import type { RevenuePoint } from '@/types'

/** % of the plan of a point; null — there is no plan. A day off has a plan of 0, so any income there is over it. */
export function planPct(p: RevenuePoint): number | null {
  if (p.plan === null) return null
  return p.plan > 0 ? (p.revenue / p.plan) * 100 : p.revenue > 0 ? 100 : null
}

/** ≥100 % of the plan — chart-1, 80–99 % — chart-3, <80 % — chart-5; without a plan there is nothing to compare with */
export function planColor(pct: number | null): string {
  if (pct === null || pct >= 100) return 'var(--chart-1)'
  return pct >= 80 ? 'var(--chart-3)' : 'var(--chart-5)'
}

/** the dashed line: the plan of a working day */
export const planLine = (points: RevenuePoint[]): number => Math.max(0, ...points.map((p) => p.plan ?? 0))

/** the month up to today: received, expected by now, days that have reached their plan */
export function monthProgress(points: RevenuePoint[]) {
  const working = points.filter((p) => p.plan !== null && p.plan > 0)
  return {
    fact: points.reduce((s, p) => s + p.revenue, 0),
    expected: points.reduce((s, p) => s + (p.plan ?? 0), 0),
    days: working.length,
    done: working.filter((p) => p.revenue >= p.plan!).length,
    best: points.reduce<RevenuePoint | null>((a, p) => (p.revenue > (a?.revenue ?? 0) ? p : a), null),
  }
}

/** «Грудень 2026» */
export const monthName = (month: string) => format(parseISO(`${month}-01`), 'LLLL yyyy', { locale: uk }).replace(/^./, (x) => x.toUpperCase())
export const DISTRIBUTION = { even: 'рівномірно', workdays: 'за робочими днями' } as const

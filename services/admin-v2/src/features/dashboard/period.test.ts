import { describe, expect, it } from 'vitest'

import { customPeriod, lastYear, prevRange } from './period'
import { monthProgress, planColor, planLine, planPct } from './plan'

const d = (s: string) => new Date(`${s}T00:00`)
const prev = (preset: 'today' | 'week' | 'year' | 'custom', from: string, to: string) => {
  const r = prevRange({ preset, from, to })
  return [r.from.toLocaleDateString('sv'), r.to.toLocaleDateString('sv')]
}

describe('the compared period', () => {
  it('is the same stretch before', () => {
    expect(prev('today', '2026-12-30', '2026-12-30')).toEqual(['2026-12-29', '2026-12-29'])
    expect(prev('week', '2026-12-28', '2026-12-30')).toEqual(['2026-12-21', '2026-12-23'])
    // on Monday the week is one day long: Monday against Monday
    expect(prev('week', '2026-12-28', '2026-12-28')).toEqual(['2026-12-21', '2026-12-21'])
    expect(prev('year', '2026-01-01', '2026-01-05')).toEqual(['2025-01-01', '2025-01-05'])
  })
  it('of a month is the month before', () => {
    expect(prev('custom', '2026-12-01', '2026-12-25')).toEqual(['2026-11-01', '2026-11-25'])
    expect(prev('custom', '2026-11-01', '2026-11-30')).toEqual(['2026-10-01', '2026-10-31'])
    expect(prev('custom', '2026-03-01', '2026-03-30')).toEqual(['2026-02-01', '2026-02-28'])
    expect(prev('custom', '2026-12-10', '2026-12-12')).toEqual(['2026-12-03', '2026-12-05'])
  })
  it('of a report is a year ago', () => {
    expect(lastYear(customPeriod(d('2026-12-01'), d('2026-12-25'))).from).toEqual(d('2025-12-01'))
  })
})

describe('the plan', () => {
  const day = (revenue: number, plan: number | null) => ({ date: '2026-12-01', revenue, orders: 1, plan })
  it('colours a day by its share; a day off and a month without a plan are not a failure', () => {
    expect([day(100, 100), day(85, 100), day(10, 100), day(50, 0), day(0, 0), day(50, null)].map((p) => planPct(p))).toEqual([100, 85, 10, 100, null, null])
    expect([100, 85, 10, null].map(planColor)).toEqual(['var(--chart-1)', 'var(--chart-3)', 'var(--chart-5)', 'var(--chart-1)'])
  })
  it('counts the progress only by the days that have a plan', () => {
    expect(monthProgress([day(120, 100), day(20, 0), day(50, 100)])).toMatchObject({ fact: 190, expected: 200, days: 2, done: 1, best: { revenue: 120 } })
    expect(monthProgress([day(0, null)])).toMatchObject({ expected: 0, days: 0, best: null })
    expect(planLine([day(1, 0), day(1, 100)])).toBe(100)
  })
})

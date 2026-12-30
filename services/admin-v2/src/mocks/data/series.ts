/**
 * Deterministic generated analytics: same date → same numbers, no storage needed.
 * Hand-written artboard values override the generated ones where they exist.
 */
import { addDays, differenceInCalendarDays, format, getDaysInMonth, isAfter, isWeekend, startOfDay } from 'date-fns'

import { DEMO_NOW } from '@/lib/clock'
import type { ChannelStat, FinanceResponse, FinanceTotals, RevenuePoint } from '@/types'

import { CHANNELS_WEEK, FINANCE_WEEK, REVENUE_NOV_2026, SELLER_COMPANIES } from './artboard'

/** mulberry32 PRNG seeded by a string */
function rand(key: string): number {
  let h = 1779033703
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 3432918353)
  let t = (h ^= h >>> 16) + 0x6d2b79f5
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export const ymd = (d: Date) => format(d, 'yyyy-MM-dd')

const COMPANY_SHARE = [0.667, 0.249, 0.084]
const AVG_CHECK = 3100

export function dailyRevenue(day: Date): number {
  if (isAfter(startOfDay(day), startOfDay(DEMO_NOW))) return 0
  if (day.getFullYear() === 2026 && day.getMonth() === 10 && day.getDate() <= REVENUE_NOV_2026.length) {
    return REVENUE_NOV_2026[day.getDate() - 1]
  }
  const base = isWeekend(day) ? 24_000 : 49_000
  return Math.round((base * (0.6 + rand(ymd(day)) * 0.8)) / 10) * 10
}

export function dailyOrders(day: Date): number {
  return Math.round(dailyRevenue(day) / AVG_CHECK)
}

function eachDay(from: Date, to: Date): Date[] {
  const n = differenceInCalendarDays(to, from)
  return Array.from({ length: Math.max(0, n + 1) }, (_, i) => addDays(from, i))
}

function totals(from: Date, to: Date): FinanceTotals {
  const days = eachDay(from, to)
  const revenue = days.reduce((s, d) => s + dailyRevenue(d), 0)
  const orders = days.reduce((s, d) => s + dailyOrders(d), 0)
  return {
    revenue,
    orders,
    avg_check: orders ? Math.round(revenue / orders) : 0,
    quote_requests: Math.round(orders * 0.42),
  }
}

/** «План доходу» of the samples: even, 1 500 000 a month */
const planOf = (day: Date, amount: number) => amount / getDaysInMonth(day)

export function split(t: FinanceTotals, share: number): FinanceTotals {
  const revenue = Math.round(t.revenue * share)
  const orders = Math.round(t.orders * share)
  return { revenue, orders, avg_check: orders ? Math.round(revenue / orders) : 0, quote_requests: Math.round(t.quote_requests * share) }
}

/** GET /analytics/finance?from&to&compare=prev */
export function finance(from: Date, to: Date): FinanceResponse {
  if (ymd(from) === FINANCE_WEEK.from && ymd(to) === FINANCE_WEEK.to) {
    return {
      total: FINANCE_WEEK.total,
      prev: FINANCE_WEEK.prev,
      by_company: FINANCE_WEEK.by_company.map((t, i) => ({ ...t, company_id: SELLER_COMPANIES[i].id, name: SELLER_COMPANIES[i].name, prev: split(FINANCE_WEEK.prev, COMPANY_SHARE[i]) })),
    }
  }
  const len = differenceInCalendarDays(to, from) + 1
  const total = totals(from, to)
  // Previous period: same length right before (week → same weekdays last week, year → last year).
  const isYear = len > 300 || (from.getMonth() === 0 && from.getDate() === 1 && len > 31)
  const prevFrom = isYear ? new Date(from.getFullYear() - 1, from.getMonth(), from.getDate()) : addDays(from, len === 1 ? -1 : -7 * Math.ceil(len / 7))
  const prevTo = isYear ? new Date(to.getFullYear() - 1, to.getMonth(), to.getDate()) : addDays(prevFrom, len - 1)
  const prev = totals(prevFrom, prevTo)
  return {
    total,
    prev,
    by_company: SELLER_COMPANIES.map((c, i) => ({ ...split(total, COMPANY_SHARE[i]), company_id: c.id, name: c.name, prev: split(prev, COMPANY_SHARE[i]) })),
  }
}

/** Ratio of a period's revenue to the artboard week — scales the hand-written widget rows. */
export function periodScale(from: Date, to: Date): number {
  return finance(from, to).total.revenue / FINANCE_WEEK.total.revenue
}

/** GET /analytics/revenue/daily?from&to&group=hour|day|month */
export function revenueSeries(from: Date, to: Date, group: 'hour' | 'day' | 'month', plan: number | null): RevenuePoint[] {
  if (group === 'hour') {
    // 9 working hours 10:00…18:00 of one day
    const total = dailyRevenue(from)
    const weights = Array.from({ length: 9 }, (_, i) => 0.5 + rand(`${ymd(from)}-${i}`))
    const sum = weights.reduce((a, b) => a + b, 0)
    const lastHour = ymd(from) === ymd(DEMO_NOW) ? DEMO_NOW.getHours() : 18
    return weights.map((w, i) => {
      const h = 10 + i
      const revenue = h <= lastHour ? Math.round((total * w) / sum / 10) * 10 : 0
      return { date: `${ymd(from)}T${String(h).padStart(2, '0')}:00`, revenue, orders: Math.round(revenue / AVG_CHECK), plan: plan && planOf(from, plan) / 9 }
    })
  }
  if (group === 'month') {
    return Array.from({ length: 12 }, (_, m) => {
      const start = new Date(from.getFullYear(), m, 1)
      const end = new Date(from.getFullYear(), m + 1, 0)
      const t = isAfter(start, DEMO_NOW) ? { revenue: 0, orders: 0 } : totals(start, end)
      return { date: ymd(start), revenue: t.revenue, orders: t.orders, plan }
    })
  }
  return eachDay(from, to).map((d) => ({ date: ymd(d), revenue: dailyRevenue(d), orders: dailyOrders(d), plan: plan && planOf(d, plan) }))
}

/** GET /analytics/channels?from&to */
export function channels(from: Date, to: Date): ChannelStat[] {
  if (ymd(from) === FINANCE_WEEK.from && ymd(to) === FINANCE_WEEK.to) return CHANNELS_WEEK
  const k = periodScale(from, to)
  return CHANNELS_WEEK.map((c) => ({ ...c, orders: Math.round(c.orders * k), revenue: Math.round((c.revenue * k) / 10) * 10 }))
}

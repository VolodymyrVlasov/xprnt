import { startOfMonth } from 'date-fns'
import { http, HttpResponse } from 'msw'

import { DEMO_NOW } from '@/lib/clock'
import type { RevenuePlan, TopCategory, TopProduct } from '@/types'

import { CATEGORY_PRODUCTS, REVENUE_PLAN_AMOUNT, SELLER_COMPANIES, TOP_CATEGORIES } from '../data/artboard'
import { channels, finance, periodScale, revenueSeries, split, ymd } from '../data/series'
import { branchShare } from '../branchScope'
import { db } from '../db'
import { API, dateParam, error, handle } from './utils'

function range(url: URL) {
  return { from: dateParam(url, 'from', DEMO_NOW), to: dateParam(url, 'to', DEMO_NOW) }
}

/** Analytics endpoints are admin-only («Фінансові дані»). */
const adminOnly = (role: string) => (role === 'admin' ? null : error(403, 'Фінансові дані доступні лише адміністратору'))

/** «План доходу» until the page is reloaded; every month of the samples has the same one */
const plans = new Map<string, RevenuePlan>()
const planOf = (month: string): RevenuePlan => plans.get(month) ?? { month, amount: REVENUE_PLAN_AMOUNT, distribution: 'even', history: [] }

const SHARES = [0.34, 0.24, 0.18, 0.14, 0.1]

export const analyticsHandlers = [
  http.get(
    `${API}/analytics/finance`,
    handle((ctx) => {
      const { url, user } = ctx
      const denied = adminOnly(user.role.role)
      if (denied) return denied
      const { from, to } = range(url)
      const part = branchShare(ctx)
      const f = finance(from, to)
      if (part === 1) return HttpResponse.json(f)
      return HttpResponse.json({ total: split(f.total, part), prev: split(f.prev, part), by_company: f.by_company.map((c) => ({ ...c, ...split(c, part), prev: split(c.prev, part) })) })
    }),
  ),

  // Report-Finance: revenue by month and seller company for a year (stacked bars) + unpaid per company
  http.get(
    `${API}/analytics/finance/monthly`,
    handle((ctx) => {
      const { url, user } = ctx
      const denied = adminOnly(user.role.role)
      if (denied) return denied
      const year = Number(url.searchParams.get('year') ?? DEMO_NOW.getFullYear())
      const part = branchShare(ctx)
      const months = Array.from({ length: DEMO_NOW.getFullYear() === year ? DEMO_NOW.getMonth() + 1 : 12 }, (_, m) => {
        const from = new Date(year, m, 1)
        const to = m === DEMO_NOW.getMonth() && year === DEMO_NOW.getFullYear() ? DEMO_NOW : new Date(year, m + 1, 0)
        const f = finance(from, to)
        return { month: `${year}-${String(m + 1).padStart(2, '0')}`, by_company: f.by_company.map((c) => ({ company_id: c.company_id, name: c.name, revenue: Math.round(c.revenue * part) })) }
      })
      const unpaid = Object.fromEntries(SELLER_COMPANIES.map((c, i) => [c.id, Math.round(([61400, 18200, 6800][i] ?? 0) * part)]))
      return HttpResponse.json({ months, unpaid })
    }),
  ),

  http.get(
    `${API}/analytics/revenue/daily`,
    handle((ctx) => {
      const { url, user } = ctx
      const denied = adminOnly(user.role.role)
      if (denied) return denied
      const { from, to } = range(url)
      const group = (url.searchParams.get('group') ?? 'day') as 'hour' | 'day' | 'month'
      const part = branchShare(ctx)
      return HttpResponse.json(revenueSeries(from, to, group, planOf(ymd(from).slice(0, 7)).amount).map((p) => ({ ...p, revenue: Math.round(p.revenue * part), orders: Math.round(p.orders * part), plan: p.plan && p.plan * part })))
    }),
  ),

  http.get(
    `${API}/analytics/plan`,
    handle((ctx) => {
      const denied = adminOnly(ctx.user.role.role)
      if (denied) return denied
      const plan = planOf(ctx.url.searchParams.get('month') ?? ymd(startOfMonth(DEMO_NOW)).slice(0, 7))
      return HttpResponse.json({ ...plan, amount: plan.amount && Math.round(plan.amount * branchShare(ctx)) })
    }),
  ),

  http.put(
    `${API}/analytics/plan`,
    handle(async ({ request, user }) => {
      const denied = adminOnly(user.role.role)
      if (denied) return denied
      const b = (await request.json()) as Pick<RevenuePlan, 'month' | 'amount' | 'distribution'>
      const change = { id: crypto.randomUUID(), at: new Date().toISOString(), author: `${user.name} ${user.lastname ?? ''}`.trim(), amount: b.amount, distribution: b.distribution }
      const plan = { ...b, history: [change, ...planOf(b.month).history] }
      plans.set(b.month, plan)
      return HttpResponse.json(plan)
    }),
  ),

  http.get(
    `${API}/analytics/categories/top`,
    handle((ctx) => {
      const { url, user } = ctx
      const denied = adminOnly(user.role.role)
      if (denied) return denied
      const { from, to } = range(url)
      const metric = url.searchParams.get('metric') === 'revenue' ? 'revenue' : 'qty'
      const limit = Number(url.searchParams.get('limit') ?? 5)
      const k = periodScale(from, to) * branchShare(ctx)
      const rows: TopCategory[] = TOP_CATEGORIES.map((c) => ({
        id: db.categories.find((x) => x.name === c.name)?.id ?? c.name,
        name: c.name,
        revenue: Math.round((c.revenue * k) / 100) * 100,
        qty: Math.max(1, Math.round(c.qty * k)),
        pieces: Math.max(1, Math.round(c.qty * k)) * 100,
      }))
      rows.sort((a, b) => b[metric] - a[metric])
      if (limit >= 10) {
        // the report shows 10 rows: the known categories + more + «Інше»
        const more = [['Брошури', 72_400, 18], ['Книги', 58_900, 9], ['Друк на чашках', 41_200, 47], ['Друк на полотні', 33_700, 12]] as const
        for (const [name, revenue, qty] of more) if (!rows.some((r) => r.name === name)) rows.push({ id: name, name, revenue: Math.round((revenue * k) / 100) * 100, qty: Math.max(1, Math.round(qty * k)), pieces: Math.max(1, Math.round(qty * k)) * 100 })
        rows.sort((a, b) => b[metric] - a[metric])
        const top = rows.slice(0, 9)
        const rest = rows.slice(9)
        top.push({ id: 'other', name: 'Інше', revenue: rest.reduce((x, r) => x + r.revenue, 0) + Math.round((220_860 * k) / 100) * 100, qty: rest.reduce((x, r) => x + r.qty, 0) + Math.round(74 * k), pieces: rest.reduce((x, r) => x + r.pieces, 0) + Math.round(74 * k) * 100 })
        return HttpResponse.json(top)
      }
      return HttpResponse.json(rows.slice(0, limit))
    }),
  ),

  http.get(
    `${API}/analytics/categories/:id/products/top`,
    handle((ctx) => {
      const { url, params, user } = ctx
      const denied = adminOnly(user.role.role)
      if (denied) return denied
      const category = db.categories.find((c) => c.id === params.id)
      if (!category) return error(404, 'Категорію не знайдено')
      const base = TOP_CATEGORIES.find((c) => c.name === category.name)!
      const { from, to } = range(url)
      const k = periodScale(from, to) * branchShare(ctx)
      const limit = Number(url.searchParams.get('limit') ?? 5)
      const names = CATEGORY_PRODUCTS[category.name] ?? []
      const rows: TopProduct[] = names.slice(0, limit).map((name, i) => ({
        id: db.products.find((p) => p.name === name)?.id ?? name,
        name,
        revenue: Math.round((base.revenue * k * SHARES[i]) / 100) * 100,
        qty: Math.max(1, Math.round(base.qty * k * SHARES[i])),
        pieces: Math.max(1, Math.round(base.qty * k * SHARES[i])) * 100,
      }))
      return HttpResponse.json(rows)
    }),
  ),

  // Report-Channels: orders per week by channel (last 8 weeks) + comparison extras
  http.get(
    `${API}/analytics/channels/weekly`,
    handle((ctx) => {
      const denied = adminOnly(ctx.user.role.role)
      if (denied) return denied
      const monday = new Date(DEMO_NOW)
      monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
      const part = branchShare(ctx)
      const base = { site: 38, telegram: 28, viber: 15, email: 9 }
      const weeks = Array.from({ length: 8 }, (_, i) => {
        const d = new Date(monday)
        d.setDate(d.getDate() - (7 - i) * 7)
        const k = (i === 7 ? 0.62 : 0.85 + ((i * 37) % 30) / 100) * part
        return { week: ymd(d), site: Math.round(base.site * k), telegram: Math.round(base.telegram * k), viber: Math.round(base.viber * k), email: Math.round(base.email * k) }
      })
      const extra = { site: { new_clients: Math.round(41 * part), conversion: null, delta: 6.1 }, telegram: { new_clients: Math.round(37 * part), conversion: 58, delta: 14.8 }, viber: { new_clients: Math.round(12 * part), conversion: 64, delta: -3.2 }, email: { new_clients: Math.round(6 * part), conversion: 71, delta: 1.0 } }
      return HttpResponse.json({ weeks, extra })
    }),
  ),

  http.get(
    `${API}/analytics/channels`,
    handle((ctx) => {
      const { url, user } = ctx
      const denied = adminOnly(user.role.role)
      if (denied) return denied
      const { from, to } = range(url)
      const part = branchShare(ctx)
      return HttpResponse.json(channels(from, to).map((c) => ({ ...c, orders: Math.round(c.orders * part), revenue: Math.round(c.revenue * part) })))
    }),
  ),
]

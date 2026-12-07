import { startOfMonth } from 'date-fns'
import { http, HttpResponse } from 'msw'

import { DEMO_NOW } from '@/lib/clock'
import type { TopCategory, TopProduct } from '@/types'

import { CATEGORY_PRODUCTS, REVENUE_PLAN_AMOUNT, TOP_CATEGORIES } from '../data/artboard'
import { channels, finance, periodScale, revenueSeries, ymd } from '../data/series'
import { db } from '../db'
import { API, dateParam, error, handle } from './utils'

function range(url: URL) {
  return { from: dateParam(url, 'from', DEMO_NOW), to: dateParam(url, 'to', DEMO_NOW) }
}

/** Analytics endpoints are admin-only («Фінансові дані»). */
const adminOnly = (role: string) => (role === 'admin' ? null : error(403, 'Фінансові дані доступні лише адміністратору'))

const SHARES = [0.34, 0.24, 0.18, 0.14, 0.1]

export const analyticsHandlers = [
  http.get(
    `${API}/analytics/finance`,
    handle(({ url, user }) => {
      const denied = adminOnly(user.role.role)
      if (denied) return denied
      const { from, to } = range(url)
      return HttpResponse.json(finance(from, to))
    }),
  ),

  http.get(
    `${API}/analytics/revenue/daily`,
    handle(({ url, user }) => {
      const denied = adminOnly(user.role.role)
      if (denied) return denied
      const { from, to } = range(url)
      const group = (url.searchParams.get('group') ?? 'day') as 'hour' | 'day' | 'month'
      return HttpResponse.json(revenueSeries(from, to, group))
    }),
  ),

  http.get(
    `${API}/analytics/plan`,
    handle(({ url }) => {
      const month = url.searchParams.get('month') ?? ymd(startOfMonth(DEMO_NOW)).slice(0, 7)
      return HttpResponse.json({ month, amount: REVENUE_PLAN_AMOUNT, distribution: 'even' })
    }),
  ),

  http.get(
    `${API}/analytics/categories/top`,
    handle(({ url, user }) => {
      const denied = adminOnly(user.role.role)
      if (denied) return denied
      const { from, to } = range(url)
      const metric = url.searchParams.get('metric') === 'qty' ? 'qty' : 'revenue'
      const limit = Number(url.searchParams.get('limit') ?? 5)
      const k = periodScale(from, to)
      const rows: TopCategory[] = TOP_CATEGORIES.map((c) => ({
        id: db.categories.find((x) => x.name === c.name)?.id ?? c.name,
        name: c.name,
        revenue: Math.round((c.revenue * k) / 100) * 100,
        qty: Math.max(1, Math.round(c.qty * k)),
      }))
      rows.sort((a, b) => b[metric] - a[metric])
      return HttpResponse.json(rows.slice(0, limit))
    }),
  ),

  http.get(
    `${API}/analytics/categories/:id/products/top`,
    handle(({ url, params, user }) => {
      const denied = adminOnly(user.role.role)
      if (denied) return denied
      const category = db.categories.find((c) => c.id === params.id)
      if (!category) return error(404, 'Категорію не знайдено')
      const base = TOP_CATEGORIES.find((c) => c.name === category.name)!
      const { from, to } = range(url)
      const k = periodScale(from, to)
      const limit = Number(url.searchParams.get('limit') ?? 5)
      const names = CATEGORY_PRODUCTS[category.name] ?? []
      const rows: TopProduct[] = names.slice(0, limit).map((name, i) => ({
        id: db.products.find((p) => p.name === name)?.id ?? name,
        name,
        revenue: Math.round((base.revenue * k * SHARES[i]) / 100) * 100,
        qty: Math.max(1, Math.round(base.qty * k * SHARES[i])),
      }))
      return HttpResponse.json(rows)
    }),
  ),

  http.get(
    `${API}/analytics/channels`,
    handle(({ url, user }) => {
      const denied = adminOnly(user.role.role)
      if (denied) return denied
      const { from, to } = range(url)
      return HttpResponse.json(channels(from, to))
    }),
  ),
]

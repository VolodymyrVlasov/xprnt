import { http, HttpResponse } from 'msw'

import { now } from '@/lib/clock'
import type { PriceSheet, ProductPricing } from '@/types/pricing'

import { db, saveDb } from '../db'
import { API, error, handle } from './utils'

// Ціни, доступ і права (specs/23-finance: PNG only, no SPEC). Mock contract — to be confirmed with the backend.

const MULT = [3.6, 3.1, 2.8, 2.5, 2.2]
const TIERS = [1, 10, 20, 50, 100]

function seedPricing(): ProductPricing {
  const sheet = (from: string, to: string | null, cost: number, rate: number, by: string, first: number): PriceSheet => ({ id: crypto.randomUUID(), from, to, cost, rate, rounding: 10, multipliers: MULT, by, comment: '', first_price: first })
  return {
    sku: 'PS-A2-SAT200',
    name: 'Постер А2, сатин 200 г/м²',
    article: 'PS-A2-SAT200',
    code: '100402',
    category: 'Постери',
    cost_note: 'за 1 шт · папір, чорнило, амортизація',
    tiers: TIERS,
    sheets: [sheet('2026-11-01', null, 1.85, 48.2, 'Володимир Власов', 320), sheet('2026-09-15', '2026-10-31', 1.78, 45.9, 'Володимир Власов', 290), sheet('2026-06-01', '2026-09-14', 1.7, 44.1, 'Ганна Мороз', 270)],
  }
}

const admin = (role: string) => (role === 'admin' ? null : error(403, 'Фінансові дані — лише admin'))

export const financeHandlers = [
  http.get(
    `${API}/prices/:sku`,
    handle(({ user }) => {
      const denied = admin(user.role.role)
      if (denied) return denied
      db.pricing ??= seedPricing()
      return HttpResponse.json(db.pricing)
    }),
  ),
  http.post(
    `${API}/prices/:sku`,
    handle(async ({ request, user }) => {
      const denied = admin(user.role.role)
      if (denied) return denied
      db.pricing ??= seedPricing()
      const b = (await request.json()) as Omit<PriceSheet, 'id' | 'to' | 'by' | 'first_price'>
      if (!b.from || !(b.cost > 0) || !(b.rate > 0)) return error(422, 'Вкажіть дату, собівартість і курс')
      const r = b.rounding || 1
      const first = Math.round((b.cost * b.rate * b.multipliers[0]) / r) * r
      const prev = db.pricing.sheets[0]
      const day = new Date(b.from)
      day.setDate(day.getDate() - 1)
      prev.to = day.toISOString().slice(0, 10)
      db.pricing.sheets.unshift({ ...b, id: crypto.randomUUID(), to: null, by: `${user.name} ${user.lastname ?? ''}`.trim(), first_price: first })
      saveDb()
      return HttpResponse.json(db.pricing, { status: 201 })
    }),
  ),
  // Права доступу: overrides of the default matrix (sections × roles)
  http.get(`${API}/system/permissions`, handle(() => HttpResponse.json(db.permissions ?? {}))),
  http.put(
    `${API}/system/permissions`,
    handle(async ({ request, user }) => {
      if (user.role.role !== 'admin') return error(403, 'Лише для адміністратора')
      db.permissions = (await request.json()) as Record<string, boolean>
      saveDb()
      return HttpResponse.json({ saved_at: now().toISOString() })
    }),
  ),
]

import { addDays, addMinutes, differenceInCalendarDays, format, isWeekend, lastDayOfMonth } from 'date-fns'

import { formatInt, formatMoney } from '@/lib/format'
import type { Order } from '@/types'

import type { MergedRule, MergedState } from './types'

export const MERGED_STATES: MergedState[] = ['open', 'invoiced', 'partial', 'paid']
export const MERGED_STATE_LABEL: Record<MergedState, string> = { open: 'Відкрите', invoiced: 'До оплати', partial: 'Частково', paid: 'Оплачено' }

/** kopecks without float noise */
export const cents = (n: number) => Math.round(n * 100) / 100

/** State follows from the invoice and what is left to pay. */
export function mergedState(o: { invoiced: boolean; due: number; paid: number }): MergedState {
  if (!o.invoiced) return 'open'
  if (o.due <= 0) return 'paid'
  return o.paid > 0 ? 'partial' : 'invoiced'
}

/** A payment closes the orders from the oldest to the newest while the money lasts. */
export function allocate<T extends { id: string; createdAt: string; sum: number }>(orders: T[], amount: number): Array<{ order: T; amount: number; full: boolean }> {
  let left = cents(amount)
  const out: Array<{ order: T; amount: number; full: boolean }> = []
  for (const order of [...orders].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (left <= 0) break
    const part = Math.min(left, order.sum)
    out.push({ order, amount: cents(part), full: part >= order.sum })
    left = cents(left - part)
  }
  return out
}

/** why the order cannot join a document, null: it can */
export function joinBlock(o: Pick<Order, 'super_order_id' | 'status' | 'is_reprint' | 'baf'>): string | null {
  if (o.super_order_id) return `вже у ${o.super_order_id}`
  if (o.status === 'canceled') return 'скасовано'
  if (o.status === 'returned') return 'повернено'
  if (o.status === 'calculation' || o.status === 'remind') return 'ще розрахунок'
  if (o.is_reprint) return 'передрук без оплати'
  if (o.baf?.paid) return 'частину оплачено в BAF'
  return null
}

/** Last moment of the collecting period: the end of the month, or of the 14th day. */
export function ruleEnd(rule: MergedRule, createdAt: string): Date | null {
  if (rule.kind !== 'period') return null
  const from = new Date(createdAt)
  const last = rule.every === 'month' ? lastDayOfMonth(from) : addDays(from, 13)
  last.setHours(0, 0, 0, 0)
  return addMinutes(addDays(last, 1), -1)
}

export function ruleMet(rule: MergedRule, createdAt: string, total: number, at: Date): boolean {
  if (total <= 0) return false
  if (rule.kind === 'sum') return total >= rule.amount
  const end = ruleEnd(rule, createdAt)
  return end !== null && at > end
}

/** «За сумою · 40 000 ₴», «За період · місяць», «Вручну» */
export function ruleText(rule: MergedRule): string {
  if (rule.kind === 'sum') return `За сумою · ${formatMoney(rule.amount, 0)}`
  if (rule.kind === 'period') return `За період · ${rule.every === 'month' ? 'місяць' : 'два тижні'}`
  return 'Вручну'
}

/** «03–25.11.2026», «15.10–14.11.2026», «25.11.2026» */
export function periodText(from: string | null, to: string | null): string {
  if (!from || !to) return '—'
  const [a, b] = [new Date(from), new Date(to)]
  const end = format(b, 'dd.MM.yyyy')
  if (format(a, 'dd.MM.yyyy') === end) return end
  if (a.getFullYear() !== b.getFullYear()) return `${format(a, 'dd.MM.yyyy')}–${end}`
  return `${format(a, a.getMonth() === b.getMonth() ? 'dd' : 'dd.MM')}–${end}`
}

export const autoTitle = (payer: string, from: string | null, to: string | null) => (from ? `${payer} · ${periodText(from, to)}` : payer)

/** «Сплатити до» without a term in the contract: 5 working days */
export function addWorkdays(date: Date, n: number): Date {
  let d = date
  for (let left = n; left > 0; ) {
    d = addDays(d, 1)
    if (!isWeekend(d)) left--
  }
  return d
}

/** «40 000», «1234,5» → number; anything else → null */
export function parseAmount(text: string): number | null {
  const t = text.replace(/[\s\u00a0₴]/g, '').replace(',', '.')
  return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : null
}

export const amountText = (n: number) => (Number.isInteger(n) ? formatInt(n) : formatMoney(n).replace(/\s₴$/u, ''))

export const overdueDays = (dueDate: string, at: Date) => differenceInCalendarDays(at, new Date(`${dueDate}T00:00:00`))

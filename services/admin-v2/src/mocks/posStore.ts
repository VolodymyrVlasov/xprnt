import type { PosRow, PosTab } from '@/features/pos/types'
import type { Order } from '@/types'

import { payerOf } from './mergedStore'
import { canTake, type MoneyDb, moneyOf } from './moneyStore'

/** «Каса» → «Оплата» over the mock data: which orders wait for the cashier. The money itself is in moneyStore. */

const DEAD = ['canceled', 'returned']
/** the client has not agreed yet */
const DRAFT = ['calculation', 'remind']

export function phoneOf(db: MoneyDb, o: Order): string | null {
  const contact = db.contacts.find((c) => c.id === o.contact_id) ?? payerOf(db, o.customer_id)?.contact
  return contact?.points.find((p) => p.kind === 'phone')?.value ?? null
}

const digits = (s: string) => s.replace(/\D/g, '')
/** «067 412» finds «+38067412…»; a number of an order is not a phone */
export const phoneHas = (phone: string | null, q: string) => /^[\d\s()+-]{4,}$/.test(q) && digits(phone ?? '').includes(digits(q).replace(/^38(?=0)/, ''))

export function posOrders(db: MoneyDb, b: { tab: PosTab; q: string; /** the branch of the cashier; none — all */ branches?: string[] }, at: Date): PosRow[] {
  const q = b.q.trim().toLowerCase()
  const orders = db.orders.filter((o) => b.branches?.includes(o.branch_id) ?? true)
  const row = (o: Order, amount: number): PosRow => ({ id: o.id, number: o.number, client: o.customer_name, amount })
  if (q) {
    return orders
      .filter((o) => [o.number, o.customer_name, o.contact_name].some((v) => v.toLowerCase().includes(q)) || phoneHas(phoneOf(db, o), q))
      .sort((x, y) => y.created_at.localeCompare(x.created_at))
      .map((o) => {
        const m = moneyOf(db, o)
        return row(o, m.missing || m.due || m.total)
      })
  }
  if (b.tab === 'receipts') {
    const day = at.toDateString()
    const last = new Map<string, string>()
    for (const r of db.money.receipts) if (r.orderId && r.state === 'done' && new Date(r.at).toDateString() === day && r.at > (last.get(r.orderId) ?? '')) last.set(r.orderId, r.at)
    return orders
      .filter((o) => last.has(o.id))
      .sort((x, y) => last.get(y.id)!.localeCompare(last.get(x.id)!))
      .map((o) => row(o, moneyOf(db, o).total))
  }
  return orders
    .flatMap((o) => {
      const m = moneyOf(db, o)
      if (m.missing > 0) return [{ o, amount: m.missing, first: true }]
      const waits = m.due > 0 && !o.super_order_id && ![...DEAD, ...DRAFT].includes(o.status) && canTake(db, o.company_id, 'cash')
      return waits ? [{ o, amount: m.due, first: false }] : []
    })
    // money without a receipt first
    .sort((x, y) => Number(y.first) - Number(x.first) || y.o.created_at.localeCompare(x.o.created_at))
    .map((x) => row(x.o, x.amount))
}

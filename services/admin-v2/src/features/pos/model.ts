import { needsReceipt } from '@/features/money/model'
import type { OrderMoney, PayWay } from '@/features/money/types'
import { cents } from '@/features/merged/model'

import type { PosOrder } from './types'

/** ways of a client at the counter; the services confirm their payments themselves */
export const POS_WAYS: PayWay[] = ['cash', 'card']

/**
 * What the cashier can do with the order:
 * `receipt` — the money is taken, the receipt is not issued; `merged` — it is paid by the invoice of the super-order;
 * `account` — the company of the order has no cash register; `closed` — canceled or free.
 */
export type PosStep = 'pay' | 'receipt' | 'done' | 'merged' | 'account' | 'closed'

export function stepOf(o: Pick<PosOrder, 'money' | 'status' | 'mergedNumber'>): PosStep {
  const { money: m } = o
  if (m.missing > 0) return 'receipt'
  if (m.received > 0 && m.due <= 0) return 'done'
  if (o.mergedNumber) return 'merged'
  if (o.status === 'canceled' || o.status === 'returned' || m.due <= 0) return 'closed'
  return POS_WAYS.some((w) => m.ways.includes(w)) ? 'pay' : 'account'
}

/** cash to give back; null — less than the sum was given. An empty field means exactly the sum */
export const changeOf = (due: number, given: number | null) => (given === null ? 0 : given < due ? null : cents(given - due))

export const failedSale = (m: OrderMoney) => m.receipts.findLast((r) => r.kind === 'sale' && r.state === 'error')
export const lastSale = (m: OrderMoney) => m.receipts.findLast((r) => r.kind === 'sale' && r.state === 'done')
/** how the money that has no receipt came */
export const unissuedWay = (m: OrderMoney): PayWay => m.payments.findLast((p) => !p.canceled && needsReceipt(p.method))?.method ?? (m.method && needsReceipt(m.method) ? m.method : 'cash')

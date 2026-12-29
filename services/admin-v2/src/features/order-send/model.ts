import type { Order } from '@/types'

/** why the order cannot go to the client for confirmation; null — it can */
export function sendBlock(o: Pick<Order, 'status' | 'is_reprint'>): string | null {
  if (o.status === 'calculation' || o.status === 'remind') return 'це розрахунок'
  if (o.status === 'canceled') return 'замовлення скасовано'
  if (o.status === 'returned') return 'замовлення повернено'
  return o.is_reprint ? 'це передрук' : null
}

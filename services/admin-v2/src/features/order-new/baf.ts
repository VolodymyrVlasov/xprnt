import type { OrderItem } from '@/components/order/types'
import type { BafOrderView } from '@/features/baf/types'

/** «Нове замовлення» made from an old order: every line of BAF becomes an item or is deleted */
export interface BafSource {
  id: string
  number: string
  total: number
  /** counts as paid: nothing for a repeat of a closed order */
  paid: number
  lines: { id: string; title: string; qty: number; unit: string; sum: number; itemId: string | null }[]
  /** «Сума як у BAF» */
  same: boolean
}

export const bafSource = (o: BafOrderView): BafSource => ({ id: o.id, number: o.number, total: o.total, paid: o.open ? o.paid : 0, lines: o.lines.map((l, i) => ({ id: `baf-${i}`, title: l.name, qty: l.qty, unit: l.unit, sum: l.sum, itemId: null })), same: false })

/** a line whose item was deleted goes with it */
export const keepLines = (b: BafSource, items: OrderItem[]): BafSource => ({ ...b, lines: b.lines.filter((l) => !l.itemId || items.some((i) => i.id === l.itemId)) })
export const waiting = (b: BafSource | null) => b?.lines.filter((l) => !l.itemId) ?? []
/** what brings the new total down to the old one; a lower new total stays */
export const bafDiscount = (b: BafSource, net: number) => (b.same && !waiting(b).length ? Math.max(0, Math.round((net - b.total) * 100) / 100) : 0)

/**
 * Machines of an order item's calculation.
 *
 * WORKAROUND: order items (OrderItem / DocItem) carry no machine data yet — only the text of the calculation
 * (name, params, materials: «Друк 4+0 · цифровий», «Плотерна порізка по контуру», «Різання на гільйотині»…).
 * Until the calculator stores the machine of each stage on the item, this one helper reads that text.
 */
import { create } from 'zustand'

import type { OrderItem } from '@/components/order/types'

const RULES: { test: RegExp; equipmentId: string }[] = [
  { test: /цифров/i, equipmentId: 'eq-4065' },
  { test: /широкоформат|постер|банер/i, equipmentId: 'eq-tm350' },
  { test: /плотер/i, equipmentId: 'eq-plotter' },
  { test: /гільйотин/i, equipmentId: 'eq-6560' },
  { test: /ламінац/i, equipmentId: 'eq-laminator' },
  { test: /біговк|бігуван/i, equipmentId: 'eq-creaser' },
  { test: /люверс/i, equipmentId: 'eq-eyelet' },
]

export function itemMachineIds(item: Pick<OrderItem, 'name' | 'params' | 'materials'>): string[] {
  const text = [item.name, item.params, ...item.materials.map((m) => m.name)].join(' · ')
  return [...new Set(RULES.filter((r) => r.test.test(text)).map((r) => r.equipmentId))]
}

/** Dialog «Поломка обладнання · <order>» — opened from BasisItems (journal F9, row context menu, order document). */
interface BreakdownState {
  target: { orderRef: string; number: string; itemId: string } | null
  open: (t: { orderRef: string; number: string; itemId: string }) => void
  close: () => void
}

export const useOrderBreakdown = create<BreakdownState>()((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}))

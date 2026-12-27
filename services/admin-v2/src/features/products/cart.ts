import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'

import type { OrderItem } from '@/components/order/types'
import { formatInt, formatMoney } from '@/lib/format'

/** previews of designs can outgrow the storage: the cart then lives until the page is reloaded */
const storage: StateStorage = {
  getItem: (k) => localStorage.getItem(k),
  setItem: (k, v) => {
    try {
      localStorage.setItem(k, v)
    } catch {
      localStorage.removeItem(k)
    }
  },
  removeItem: (k) => localStorage.removeItem(k),
}

interface CartState {
  /** one cart per employee: user id → calculated lines with price snapshots */
  carts: Record<string, OrderItem[]>
  /** the panel «Кошик» */
  open: boolean
  setOpen: (open: boolean) => void
  /** add a line, or replace the one with the same id */
  put: (userId: string, item: OrderItem) => void
  duplicate: (userId: string, id: string) => void
  remove: (userId: string, ids: string[]) => void
}

const NONE: OrderItem[] = []

export const useCart = create<CartState>()(
  persist(
    (set) => {
      const change = (userId: string, fn: (items: OrderItem[]) => OrderItem[]) => set((s) => ({ carts: { ...s.carts, [userId]: fn(s.carts[userId] ?? NONE) } }))
      return {
        carts: {},
        open: false,
        setOpen: (open) => set({ open }),
        put: (userId, item) => change(userId, (xs) => (xs.some((x) => x.id === item.id) ? xs.map((x) => (x.id === item.id ? item : x)) : [...xs, item])),
        duplicate: (userId, id) => change(userId, (xs) => xs.flatMap((x) => (x.id === id ? [x, { ...x, id: crypto.randomUUID() }] : [x]))),
        remove: (userId, ids) => change(userId, (xs) => xs.filter((x) => !ids.includes(x.id))),
      }
    },
    { name: 'xprnt-cart', storage: createJSONStorage(() => storage), partialize: (s) => ({ carts: s.carts }) },
  ),
)

export const useCartItems = (userId: string) => useCart((s) => s.carts[userId] ?? NONE)

const cost = (i: OrderItem) => i.price - i.discount
export const cartTotal = (items: OrderItem[]) => items.reduce((s, i) => s + cost(i), 0)

const lineText = (i: OrderItem) => [i.name, i.params, `${formatInt(i.qty)} ${i.unit} — ${formatMoney(cost(i))}${i.qty > 1 ? ` (${formatMoney(cost(i) / i.qty)}/${i.unit})` : ''}`].filter(Boolean).join('\n')

/** the message for the customer: one calculation, or a numbered list with the total */
export function clientText(items: OrderItem[]): string {
  if (items.length === 1) return lineText(items[0])
  return [...items.map((i, n) => `${n + 1}. ${lineText(i)}`), `Разом: ${formatMoney(cartTotal(items))}`].join('\n\n')
}

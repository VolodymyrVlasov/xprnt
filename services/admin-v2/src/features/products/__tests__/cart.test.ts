import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { OrderItem } from '@/components/order/types'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
const { cartTotal, clientText, useCart } = await import('../cart')

const line = (id: string, price: number, qty = 40): OrderItem => ({
  id,
  name: `Листівки ${id}`,
  params: '148 × 105 мм · CMYK 4+4',
  qty,
  unit: 'шт',
  price,
  discount: 0,
  layoutOk: false,
  preflightOk: false,
  imposeOk: false,
  materials: [],
  files: { layout: null, imposition: null },
  minutes: 10,
})
const plain = (s: string) => s.replace(/\u00a0|\u202f/g, ' ')
const ids = (user: string) => (useCart.getState().carts[user] ?? []).map((i) => i.id)

describe('cart of «Вироби»', () => {
  beforeEach(() => useCart.setState({ carts: {} }))

  it('every employee has an own cart; a line with the same id is replaced in its place', () => {
    const { put } = useCart.getState()
    put('u1', line('a', 100))
    put('u1', line('b', 200))
    put('u2', line('c', 300))
    put('u1', line('a', 150))
    expect(ids('u1')).toEqual(['a', 'b'])
    expect(ids('u2')).toEqual(['c'])
    expect(cartTotal(useCart.getState().carts.u1)).toBe(350)
  })

  it('a copy goes after its line and lives on its own; sold lines leave the cart', () => {
    const { put, duplicate, remove } = useCart.getState()
    put('u1', line('a', 100))
    put('u1', line('b', 200))
    duplicate('u1', 'a')
    expect(ids('u1')).toHaveLength(3)
    expect(ids('u1')[1]).not.toBe('a')
    remove('u1', ['a', 'b'])
    expect(ids('u1')).toHaveLength(1)
  })

  it('text for the customer: one calculation, or a numbered list with the total', () => {
    expect(plain(clientText([line('A6', 558)]))).toBe('Листівки A6\n148 × 105 мм · CMYK 4+4\n40 шт — 558,00 ₴ (13,95 ₴/шт)')
    const two = plain(clientText([line('A6', 558), line('A5', 442, 1)]))
    expect(two).toContain('2. Листівки A5')
    expect(two).toContain('1 шт — 442,00 ₴\n\nРазом: 1 000,00 ₴')
  })
})

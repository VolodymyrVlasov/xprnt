import { getResponse } from 'msw'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { notifLink } from '@/features/notifications/meta'
import type { AppNotification, NotifThread } from '@/types/notifications'

const BASE = 'http://localhost'
const store = new Map<string, string>()
vi.stubGlobal('location', new URL(BASE))
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })

const { db } = await import('../db')
const { makeToken } = await import('../handlers/utils')
const { equipmentHandlers } = await import('../handlers/equipment')
const { notificationsHandlers } = await import('../handlers/notifications')

const userOf = (role: string) => db.users.find((u) => u.role.role === role)!
async function call<T>(role: string, path: string, body?: unknown): Promise<T> {
  const request = new Request(`${BASE}/api/v1${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${makeToken(userOf(role).id)}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const res = await getResponse([...equipmentHandlers, ...notificationsHandlers], request)
  expect(res?.ok).toBe(true)
  return (await res!.json()) as T
}
const breakdowns = async (role: string, equipmentId: string) =>
  (await call<{ items: AppNotification[] }>(role, '/notifications')).items.filter((n) => n.type === 'breakdown' && n.equipmentId === equipmentId)

// every mock call waits 300–700 ms (handle), so the default 5 s is tight on CI
describe('breakdown notifications', { timeout: 20_000 }, () => {
  let order: string
  beforeAll(() => {
    order = db.orders[0].number
  })

  it('from the equipment journal: one per admin and manager, no order, opens the machine card', async () => {
    await call('prepress', '/equipment/items/eq-tm350/events', { type: 'breakdown', comment: 'Не подає рулон' })
    for (const role of ['admin', 'manager']) {
      const ns = await breakdowns(role, 'eq-tm350')
      expect(ns).toHaveLength(1)
      expect(ns[0].order).toBeUndefined()
      expect(notifLink(ns[0])).toBe('/workshop/equipment/eq-tm350')
    }
    expect(await breakdowns('prepress', 'eq-tm350')).toHaveLength(0)
    // no order → no messenger thread
    expect((await call<NotifThread[]>('admin', '/notifications/threads')).every((t) => Boolean(t.order))).toBe(true)
  })

  it('from an order: still exactly one per user, opens the order thread', async () => {
    await call('prepress', '/equipment/items/eq-4065/events', { type: 'breakdown', comment: 'Смуги на друку', orderId: order })
    for (const role of ['admin', 'manager']) {
      const ns = await breakdowns(role, 'eq-4065')
      expect(ns).toHaveLength(1)
      expect(ns[0].order).toBe(order)
      expect(notifLink(ns[0])).toBe(`/notifications?order=${order}`)
    }
  })

  it('a return to work does not notify', async () => {
    const before = (await breakdowns('admin', 'eq-tm350')).length
    await call('admin', '/equipment/items/eq-tm350/events', { type: 'restored', comment: 'Замінено ролик' })
    expect(await breakdowns('admin', 'eq-tm350')).toHaveLength(before)
  })
})

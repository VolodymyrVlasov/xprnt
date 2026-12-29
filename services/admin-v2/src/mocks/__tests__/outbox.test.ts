/** Automatic messages: 30 seconds to cancel or hold, a paid order goes into work (Auto-Message). */
import { getResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { leftText, type OutboxItem } from '@/features/order-send/outbox'
import type { Order } from '@/types'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
vi.mock('msw', async (load) => ({ ...(await load<typeof import('msw')>()), delay: async () => undefined }))

const { handlers } = await import('../handlers')
const mock = await import('../db')
const { chatStore } = await import('../chatStore')
const { officeStore } = await import('../officeStore')
const { makeToken } = await import('../handlers/utils')
const clock = await import('@/lib/clock')

type R = 'manager' | 'prepress' | 'postpress' | 'admin'
async function ask<T>(role: R, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const r = await getResponse(handlers, new Request(`http://localhost/api/v1${path}`, { method, headers: { Authorization: `Bearer ${makeToken(mock.userByRole(role).id)}` }, body: body === undefined ? undefined : JSON.stringify(body) }), { baseUrl: 'http://localhost' })
  return { status: r!.status, body: (await r!.json().catch(() => null)) as T }
}
const contact = () => mock.db.contacts.find((c) => c.name === 'Ірина Мельник')!
const said = () => chatStore.get().chats.find((x) => x.contactId === contact().id)!.messages.filter((m) => m.auto && m.orderNumber).map((m) => m.text)
const history = (o: Order) => mock.db.history.filter((h) => h.order_id === o.id).map((h) => h.text)
const stored = (o: Order) => mock.db.orders.find((x) => x.id === o.id)!
const box = async (role: R = 'manager') => (await ask<OutboxItem[]>(role, 'GET', '/outbox')).body
const act = (ids: string[], action: string, role: R = 'manager') => ask<{ late: string[]; items: OutboxItem[] }>(role, 'POST', '/outbox', { ids, action })
const to = (o: Order, status: string, role: R = 'manager', extra = {}) => ask<Order>(role, 'PUT', `/orders/${o.number}/status`, { status, ...extra })
const pay = (o: Order) => ask('manager', 'POST', `/orders/${o.number}/payments`, { key: o.id, method: 'cash', amount: Number(o.total_price) })
async function create(p: object = {}) {
  const r = await ask<Order>('manager', 'POST', '/orders', {
    contact_id: contact().id, payer_company_id: null, payment_method: 'cash', delivery: { type: 'pickup', ttn: null, city: 'Київ', point: 'Поділ' }, deadline: '2026-11-28T18:00:00', channel: 'offline', urgent: false, discount: 0,
    items: [{ name: 'Листівка', qty: 100, unit: 'шт', price: 292, discount: 0, params: '85 × 85 мм · 4+0', files: {}, layoutOk: true, preflightOk: true }], ...p,
  })
  expect(r.status).toBe(201)
  return r.body
}
const wait = (s: number) => vi.setSystemTime(Date.now() + s * 1000)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.spyOn(clock, 'now').mockImplementation(() => new Date(2026, 10, 25, 14, 20))
  mock.resetDb()
  chatStore.reset()
  officeStore.reset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('automatic messages', () => {
  it('payment: the order goes into work, the message waits 30 seconds and goes into the conversation', async () => {
    const o = await create()
    expect((await pay(o)).status).toBeLessThan(300)
    expect(stored(o)).toMatchObject({ status: 'execution', payment_status: 'paid', auto_started: true })
    expect(await box()).toMatchObject([{ order: o.number, event: 'paid', channel: 'telegram', client: 'Ірина Мельник', state: 'count' }])
    wait(29)
    expect((await box())[0].state).toBe('count')
    expect(said()).toEqual([])
    wait(1)
    expect((await box())[0].state).toBe('sent')
    expect(said()).toHaveLength(1)
    expect(said()[0]).toContain(o.number)
    wait(7)
    expect(await box()).toEqual([])
    expect(said()).toHaveLength(1)
    expect(history(o)).toContain('Клієнту надіслано повідомлення «Оплату отримано» · Telegram')
  })

  it('cancel: nothing goes; pause: waits until a person sends it', async () => {
    const [a, b] = [await create(), await create()]
    await pay(a)
    await pay(b)
    const [x, y] = await box()
    await act([x.id], 'cancel')
    await act([y.id], 'pause')
    wait(600)
    expect(await box()).toMatchObject([{ order: b.number, state: 'paused' }])
    expect(said()).toEqual([])
    expect(history(a)).toContain('Повідомлення клієнту скасовано: «Оплату отримано» · Telegram')
    await act([y.id], 'send')
    expect(said()).toHaveLength(1)
    // too late to cancel
    expect((await act([y.id], 'cancel')).body.late).toEqual([b.number])
  })

  it('«Готово» of the workshop: the one who set it and the manager of the order see it, others do not', async () => {
    const o = await create()
    Object.assign(stored(o), { status: 'printed', payment_status: 'paid' })
    expect((await to(o, 'done', 'postpress')).status).toBe(200)
    const [q] = await box('postpress')
    expect(q).toMatchObject({ event: 'readyPickup' })
    expect(await box('manager')).toHaveLength(1)
    expect(await box('prepress')).toEqual([])
    await act([q.id], 'cancel', 'prepress')
    expect(await box('manager')).toHaveLength(1)
  })

  it('a state taken back in time: the message is dropped', async () => {
    const o = await create()
    Object.assign(stored(o), { status: 'printed', payment_status: 'paid' })
    await to(o, 'done')
    await to(o, 'printed', 'manager', { reason: 'Помилка менеджера', comment: 'Помилково' })
    wait(31)
    expect(await box()).toEqual([])
    expect(said()).toEqual([])
    expect(history(o)).toContain('Повідомлення «Готове, самовивіз» не надіслано: стан змінено')
  })

  it('outside the hours it waits for the morning', async () => {
    const o = await create()
    vi.mocked(clock.now).mockImplementation(() => new Date(2026, 10, 25, 21, 0))
    await pay(o)
    wait(60)
    expect(await box()).toMatchObject([{ state: 'morning', from: '09:00' }])
    vi.mocked(clock.now).mockImplementation(() => new Date(2026, 10, 26, 9, 0))
    expect(await box()).toMatchObject([{ state: 'sent' }])
  })

  it('an order of the site paid before it is accepted starts with the acceptance', async () => {
    const o = await create()
    Object.assign(stored(o), { manager_id: null, manager_name: null })
    await pay(o)
    expect(stored(o).status).toBe('paid')
    expect(await box()).toEqual([])
    await ask('manager', 'POST', `/orders/${o.number}/accept`)
    expect(stored(o).status).toBe('execution')
    expect(await box()).toMatchObject([{ event: 'paid' }])
  })

  it('a canceled posting takes back only what started by itself', async () => {
    const [a, b] = [await create(), await create()]
    await pay(a)
    await pay(b)
    stored(b).status = 'printing'
    for (const o of [a, b]) {
      const p = mock.db.money.payments.find((x) => x.orderId === o.id)!
      expect((await ask('admin', 'POST', `/payments/${p.id}/cancel`, { reason: 'Помилка' })).status).toBeLessThan(300)
    }
    expect([stored(a).status, stored(b).status]).toEqual(['pending', 'printing'])
    wait(31)
    await box()
    expect(said()).toEqual([])
  })

  it('no way to write to the client: the history says so', async () => {
    const o = await create()
    const c = contact()
    c.points = []
    chatStore.get().chats.splice(0)
    await pay(o)
    expect(await box()).toEqual([])
    expect(history(o)).toContain('Повідомлення «Оплату отримано» не надіслано: у клієнта немає каналу звʼязку')
  })

  it.each([[30_000, '0:30'], [29_001, '0:30'], [900, '0:01'], [0, '0:00'], [-5, '0:00'], [65_000, '1:05']])('%i ms → %s', (ms, t) => expect(leftText(ms)).toBe(t))
})

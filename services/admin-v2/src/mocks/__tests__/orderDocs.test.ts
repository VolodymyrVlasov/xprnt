/** The invoice and the waybill of an order: dates, Вчасно or printing, a changed order; the exact time after the payment. */
import { getResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { OutboxItem } from '@/features/order-send/outbox'
import type { OrderDocRow, PrintPack } from '@/features/print-forms/types'
import type { Order } from '@/types'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
vi.mock('msw', async (load) => ({ ...(await load<typeof import('msw')>()), delay: async () => undefined }))

const { handlers } = await import('../handlers')
const mock = await import('../db')
const { chatStore } = await import('../chatStore')
const { officeStore } = await import('../officeStore')
const { settingsStore } = await import('../settingsStore')
const { makeToken } = await import('../handlers/utils')
const clock = await import('@/lib/clock')

type R = 'manager' | 'postpress' | 'admin'
async function ask<T>(role: R, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const r = await getResponse(handlers, new Request(`http://localhost/api/v1${path}`, { method, headers: { Authorization: `Bearer ${makeToken(mock.userByRole(role).id)}` }, body: body === undefined ? undefined : JSON.stringify(body) }), { baseUrl: 'http://localhost' })
  return { status: r!.status, body: (await r!.json().catch(() => null)) as T }
}
const contact = () => mock.db.contacts.find((c) => c.name === 'Ірина Мельник')!
const item = { name: 'Листівка', qty: 100, unit: 'шт', price: 292, discount: 0, params: '85 × 85 мм · 4+0', files: {}, layoutOk: true, preflightOk: true }
async function create(p: object = {}) {
  const r = await ask<Order>('manager', 'POST', '/orders', { contact_id: contact().id, payer_company_id: null, payment_method: 'bank', delivery: { type: 'pickup', ttn: null, city: 'Київ', point: 'Поділ' }, deadline: '2026-11-28T18:00:00', channel: 'offline', urgent: false, discount: 0, items: [item], ...p })
  expect(r.status).toBe(201)
  return mock.db.orders.find((o) => o.id === r.body.id)!
}
const docs = async (o: Order) => (await ask<OrderDocRow[]>('manager', 'GET', `/orders/${o.number}/documents`)).body
const box = async (role: R = 'manager') => (await ask<OutboxItem[]>(role, 'GET', '/outbox')).body.filter((x) => x.event === 'invoice' || x.event === 'waybill')
const history = (o: Order) => mock.db.history.filter((h) => h.order_id === o.id).map((h) => h.text)
const at = (...d: [number, number, number, number]) => vi.mocked(clock.now).mockImplementation(() => new Date(2026, d[0], d[1], d[2], d[3]))
/** both sides take documents through Вчасно */
function connect(o: Partial<Order>) {
  const company = mock.db.clientCompanies.find((c) => c.code && !c.contract)!
  company.edo = true
  const seller = mock.db.ownCompanies.find((c) => c.id === o.company_id) ?? mock.db.ownCompanies[0]
  if (!seller.accounts.length) seller.accounts.push({ iban: 'UA000000000000000000000000000', isMain: true } as never)
  const s = settingsStore.get()
  settingsStore.set({ services: { ...s.services, keys: { ...s.services.keys, edo: Object.fromEntries(mock.db.ownCompanies.map((c) => [c.id, 'aaaa'])) } } })
  for (const c of mock.db.ownCompanies) if (!c.accounts.length) c.accounts.push({ iban: 'UA000000000000000000000000000', isMain: true } as never)
  return company
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.spyOn(clock, 'now').mockImplementation(() => new Date(2026, 10, 25, 14, 20))
  mock.resetDb()
  chatStore.reset()
  officeStore.reset()
  settingsStore.reset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('documents of an order', () => {
  it('the invoice is offered for printing at once, the waybill when the order is ready, each with its date', async () => {
    const o = await create()
    expect(await box()).toMatchObject([{ event: 'invoice', state: 'print', text: expect.stringContaining('від 25.11.2026') }])
    expect(await docs(o)).toMatchObject([{ kind: 'invoice', date: '2026-11-25', made: null }, { kind: 'waybill', date: null }])
    at(10, 27, 16, 0)
    Object.assign(o, { status: 'printed', payment_status: 'paid' })
    expect((await ask('postpress', 'PUT', `/orders/${o.number}/status`, { status: 'done' })).status).toBe(200)
    // the workshop does not see prices, the manager gets it
    expect(await box('postpress')).toEqual([])
    expect((await box()).map((x) => x.event)).toEqual(['invoice', 'waybill'])
    at(11, 2, 11, 0)
    const pack = (await ask<PrintPack>('manager', 'GET', `/print-forms/documents?refs=${o.number}`)).body
    expect(pack.docs[0].dates).toEqual({ invoice: '2026-11-25', waybill: '2026-11-27' })
    await ask('manager', 'POST', '/print-forms/issued', [{ kind: 'waybill', ref: o.number, number: o.number, date: '2026-11-27', companyId: o.company_id }])
    expect((await box()).map((x) => x.event)).toEqual(['invoice'])
  })

  it('«Без друку»: nothing is kept, and it is not offered again', async () => {
    const o = await create()
    await ask('manager', 'POST', '/outbox', { ids: (await box()).map((x) => x.id), action: 'cancel' })
    expect(await box()).toEqual([])
    expect(mock.db.printForms.filter((f) => f.ref === o.number)).toEqual([])
  })

  it.each(['cash', 'card', 'liqpay'])('no documents for %s', async (payment_method) => {
    const o = await create({ payment_method })
    expect(await docs(o)).toEqual([])
    expect(await box()).toEqual([])
  })

  it('a quote has no invoice until it is an order', async () => {
    const o = await create({ as_quote: true })
    expect(await box()).toEqual([])
    await ask('manager', 'PUT', `/orders/${o.number}/status`, { status: 'pending' })
    expect(await box()).toHaveLength(1)
  })

  it('both have Вчасно: goes by itself in 30 seconds, may be canceled; a change of the order is seen', async () => {
    const company = connect({})
    const o = await create({ payer_company_id: company.id })
    expect(await box()).toMatchObject([{ event: 'invoice', channel: 'edo', state: 'count' }])
    vi.setSystemTime(Date.now() + 31_000)
    expect((await box())[0].state).toBe('sent')
    expect(await docs(o)).toMatchObject([{ sent: { at: expect.any(String) }, changed: false, edo: true }, {}])
    expect(history(o)).toContain(`Рахунок-фактура № ${o.number} надіслано у Вчасно.ЕДО`)
    o.total_price = '300.00'
    expect((await docs(o))[0].changed).toBe(true)
    expect((await ask<PrintPack>('manager', 'GET', `/print-forms/documents?refs=${o.number}`)).body.docs[0].issued[0]).toMatchObject({ changed: true })
    expect((await ask<OrderDocRow[]>('manager', 'POST', `/orders/${o.number}/documents/invoice/send`)).body[0].changed).toBe(false)
    expect((await ask('manager', 'POST', `/orders/${o.number}/documents/waybill/send`)).status).toBe(409)
  })

  it('Вчасно is not connected: cannot be sent', async () => {
    const o = await create()
    expect((await ask('manager', 'POST', `/orders/${o.number}/documents/invoice/send`)).status).toBe(409)
    expect((await ask('postpress', 'GET', `/orders/${o.number}/documents`)).status).toBe(403)
  })
})

describe('the exact time after the payment', () => {
  const pay = (o: Order) => ask('manager', 'POST', `/orders/${o.number}/payments`, { key: o.id, method: 'cash', amount: Number(o.total_price) })
  const confirm = (o: Order) => ask('manager', 'POST', `/orders/${o.number}/confirmation`, { channel: 'telegram', text: 'Замовлення', force: true })
  it('the workshop still can: the promised time stays', async () => {
    const o = await create({ payment_method: 'cash', deadline: '2026-11-26T18:00:00' })
    await confirm(o)
    at(10, 25, 15, 10)
    await pay(o)
    expect([o.status, o.finish_at]).toEqual(['execution', '2026-11-26T18:00:00'])
  })
  it('paid late: moves to the nearest time by the schedule, the message says it', async () => {
    const o = await create({ payment_method: 'cash', deadline: '2026-11-26T12:00:00' })
    await confirm(o)
    at(10, 27, 15, 0)
    await pay(o)
    expect(new Date(o.finish_at!).getTime()).toBeGreaterThan(new Date(2026, 10, 27, 15).getTime())
    expect(o.finish_at).toMatch(/T18:00/)
    expect((await ask<OutboxItem[]>('manager', 'GET', '/outbox')).body[0].text).toContain('о 18:00')
    expect(history(o)).toContain('Дедлайн за графіком після оплати')
  })
  it('a day without a time: the exact time is set', async () => {
    const o = await create({ payment_method: 'cash', deadline: '2026-12-01T00:00:00' })
    o.deadline_has_time = false
    await pay(o)
    expect([o.finish_at, o.deadline_has_time]).toEqual(['2026-12-01T18:00', true])
  })
  it('a later date chosen by the manager stays', async () => {
    const o = await create({ payment_method: 'cash', deadline: '2026-12-15T18:00:00' })
    at(10, 27, 15, 0)
    await pay(o)
    expect(o.finish_at).toBe('2026-12-15T18:00:00')
  })
})

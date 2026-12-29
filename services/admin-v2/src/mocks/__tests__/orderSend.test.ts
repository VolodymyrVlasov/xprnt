/** «Надіслати клієнту»: the order for confirmation (Order-Send). */
import { getResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { OrderConfirmation } from '@/features/settings/types'
import type { Order } from '@/types'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
vi.mock('msw', async (load) => ({ ...(await load<typeof import('msw')>()), delay: async () => undefined }))

const { handlers } = await import('../handlers')
const mock = await import('../db')
const { chatStore } = await import('../chatStore')
const { officeStore } = await import('../officeStore')
const { workOps } = await import('../production')
const { makeToken } = await import('../handlers/utils')

async function ask<T>(role: 'manager' | 'prepress', method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const r = await getResponse(handlers, new Request(`http://localhost/api/v1${path}`, { method, headers: { Authorization: `Bearer ${makeToken(mock.userByRole(role).id)}` }, body: body === undefined ? undefined : JSON.stringify(body) }), { baseUrl: 'http://localhost' })
  return { status: r!.status, body: (await r!.json().catch(() => null)) as T }
}
const history = (o: Order) => mock.db.history.filter((h) => h.order_id === o.id).map((h) => h.text)
const contact = () => mock.db.contacts.find((c) => c.name === 'Ірина Мельник')!
async function create(p: object = {}) {
  const r = await ask<Order>('manager', 'POST', '/orders', {
    contact_id: contact().id, payer_company_id: null, payment_method: 'monopay', delivery: { type: 'pickup', ttn: null, city: 'Київ', point: 'Поділ' }, deadline: '2026-11-28T18:00:00', channel: 'offline', urgent: false, discount: 0,
    items: [{ name: 'Листівка', qty: 100, unit: 'шт', price: 292, discount: 0, params: '85 × 85 мм · 4+0', files: {}, layoutOk: true, preflightOk: true }], ...p,
  })
  expect(r.status).toBe(201)
  return r.body
}
const read = async (o: Order) => (await ask<OrderConfirmation>('manager', 'GET', `/orders/${o.number}/confirmation`)).body

beforeEach(() => {
  mock.resetDb()
  chatStore.reset()
  officeStore.reset()
  vi.restoreAllMocks()
})

describe('order for confirmation', () => {
  it('nothing goes by itself after the order is made; the text has all the client has to check', async () => {
    const o = await create()
    expect(history(o).filter((t) => /надіслано|чекає/.test(t))).toEqual([])
    const m = await read(o)
    expect(m).toMatchObject({ mode: 'manual', client: 'Ірина Мельник', sent: null, changed: false })
    for (const part of ['1/1 ЛИСТІВКА', '· 85 × 85 мм', 'Кількість: 100 шт', '292,00', '28.11.2026 о 18:00 за оплати протягом години', 'Самовивіз, Київ, вул. Ярославська, 20/14 (вивіска PAPERFOX)', 'за посиланням: https://']) expect(m.text).toContain(part)
    expect(m.text).not.toMatch(/[{}]/)
  })

  it('bank transfer of any sum: working days after the payment, not a date', async () => {
    // Wednesday 25.11 → Tuesday 01.12
    expect((await read(await create({ payment_method: 'bank', deadline: '2026-12-01T18:00:00' }))).text).toContain('Готовність: 4 робочі дні після оплати')
    expect((await read(await create({ payment_method: 'bank', deadline: '2026-11-26T18:00:00' }))).text).toContain('1 робочий день після оплати')
  })

  it('the workshop is busy: a retail order gets the days it really takes', async () => {
    const work = (kind: string) => ({ op: workOps().find((x) => x.kind === kind && !x.broken)!.key, qty: 1 })
    const make = (dryHours: number) => create({ deadline: '2026-11-26T18:00:00', items: [{ name: 'Листівка', qty: 100, unit: 'шт', price: 292, discount: 0, params: 'А6', files: {}, layoutOk: true, preflightOk: true, work: { steps: [work('print'), work('post')], dryHours } }] })
    expect((await read(await make(0))).text).toContain('26.11.2026 о 18:00 за оплати протягом години')
    const o = await make(72)
    expect((await read(o)).text).toMatch(/Готовність: \d робоч\S+ д\S+ після оплати/)
  })

  it.each([
    ['cash', 'готівкою в офісі'],
    ['card', 'карткою в офісі'],
    ['bank', 'за рахунком № '],
    ['liqpay', 'за посиланням'],
  ])('payment %s → %s', async (payment_method, text) => {
    const m = await read(await create({ payment_method }))
    expect(m.text).toContain(text)
    expect(m.text.includes('https://pay.')).toBe(payment_method === 'liqpay')
  })

  it('goes to the conversation, is remembered, and a changed order says so', async () => {
    const o = await create()
    const m = await read(o)
    expect((await ask('manager', 'POST', `/orders/${o.number}/confirmation`, { channel: 'telegram', text: m.text })).status).toBe(201)
    const c = chatStore.get().chats.find((x) => x.contactId === contact().id)!
    expect(c.messages.at(-1)).toMatchObject({ channel: 'telegram', direction: 'out', confirm: true, orderNumber: o.number, text: m.text })
    expect(await read(o)).toMatchObject({ sent: { channel: 'telegram' }, changed: false })
    mock.db.orders.find((x) => x.id === o.id)!.finish_at = '2026-11-29T18:00:00'
    expect((await read(o)).changed).toBe(true)
    await ask('manager', 'POST', `/orders/${o.number}/confirmation/copied`)
    expect(history(o).slice(-2)).toEqual(['Замовлення надіслано клієнту · Telegram', 'Скопійовано текст замовлення для клієнта'])
  })

  it('a client without a conversation gets it by e-mail, the conversation starts', async () => {
    const other = mock.db.contacts.find((c) => c.points.some((p) => p.kind === 'email') && !chatStore.get().chats.some((x) => x.contactId === c.id))!
    const o = await create({ contact_id: other.id })
    expect((await ask('manager', 'POST', `/orders/${o.number}/confirmation`, { channel: 'email', text: 'Замовлення' })).status).toBe(201)
    expect(chatStore.get().chats.find((x) => x.contactId === other.id)?.messages).toHaveLength(1)
  })

  it('refuses the workshop, a gap in the text, a closed channel and a calculation', async () => {
    const o = await create()
    expect((await ask('prepress', 'GET', `/orders/${o.number}/confirmation`)).status).toBe(403)
    expect((await ask('manager', 'POST', `/orders/${o.number}/confirmation`, { channel: 'email', text: 'Готово {ready}' })).status).toBe(422)
    expect((await ask('manager', 'POST', `/orders/${o.number}/confirmation`, { channel: 'instagram', text: 'Готово' })).status).toBe(422)
    const quote = await create({ as_quote: true })
    expect((await ask('manager', 'GET', `/orders/${quote.number}/confirmation`)).status).toBe(409)
  })
})

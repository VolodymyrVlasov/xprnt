/** «Налаштування» and «Профіль»: printing, messages, discounts, rates, dictionaries, own data. */
import { getResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { discountError, eventOf, fillMessage, maxDiscount, printError, templateError, withReserve } from '@/features/settings/model'
import type { Dictionaries, MessageSettings, OrderMessage, PrintSettings } from '@/features/settings/types'
import type { User } from '@/types'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
vi.mock('msw', async (load) => ({ ...(await load<typeof import('msw')>()), delay: async () => undefined }))

const { handlers } = await import('../handlers')
const { db, userByRole } = await import('../db')
const { officeStore } = await import('../officeStore')
const { FX } = await import('../data/nomenclature')
const { makeToken } = await import('../handlers/utils')

const admin = userByRole('admin')
const manager = userByRole('manager')
async function ask<T>(user: User, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const r = await getResponse(handlers, new Request(`http://localhost/api/v1${path}`, { method, headers: { Authorization: `Bearer ${makeToken(user.id)}` }, body: body === undefined ? undefined : JSON.stringify(body) }), { baseUrl: 'http://localhost' })
  return { status: r!.status, body: (await r!.json().catch(() => null)) as T }
}
const texts = (number: string) => db.history.filter((h) => h.order_id === db.orders.find((o) => o.number === number)!.id).map((h) => h.text)
afterEach(() => officeStore.reset())

describe('model', () => {
  it('messages: known variables only, ТТН only when it is sent', () => {
    expect(fillMessage('{client}, {order}', { client: 'Ірина' })).toEqual({ text: 'Ірина, {order}', missing: ['order'] })
    const t = (text: string, event: 'paid' | 'shipped' = 'paid') => templateError({ event, mode: 'auto', text })
    expect([t('{sum}'), t('{ttn}'), t('{ttn}', 'shipped'), t('{toString}'), t('{sum'), t(' ')]).toEqual([null, 'Невідома змінна {ttn}', null, 'Невідома змінна {toString}', 'Зайва дужка { або }', 'Текст порожній'])
    expect([eventOf('done', 'pickup'), eventOf('done', 'np'), eventOf('printing', 'np')]).toEqual(['readyPickup', 'readyDelivery', null])
  })
  it('discount of a manager: each line and the whole order', () => {
    const limits = { managerItemPct: 20, managerOrderPct: 10 }
    expect(maxDiscount(333, 20)).toBe(66.6)
    expect(discountError([{ price: 100, discount: 20 }, { price: 100 }], 0, limits)).toBeNull()
    expect(discountError([{ price: 100, discount: 21 }, { price: 900 }], 0, limits)).toBe('Знижка на позицію — до 20 %')
    expect(discountError([{ price: 100, discount: 20 }, { price: 100 }], 1, limits)).toBe('Знижка на замовлення — до 10 %')
  })
  it('the reserve goes up to a kopiyka', () => expect([withReserve(57.48, 0), withReserve(57.48, 3), withReserve(50, 1)]).toEqual([57.48, 59.21, 50.5]))
})

describe('settings', () => {
  it('only the admin changes them, everyone reads the lists', async () => {
    const d = await ask<Dictionaries>(manager, 'GET', '/dictionaries')
    expect(d.status).toBe(200)
    expect((await ask(manager, 'PUT', '/dictionaries', d.body)).status).toBe(403)
    expect((await ask(manager, 'PUT', '/discount-settings', { managerItemPct: 90, managerOrderPct: 90 })).status).toBe(403)
  })
  it('print: a form keeps a printer with its paper, branches are apart', async () => {
    const s = (await ask<PrintSettings>(admin, 'GET', '/print-settings')).body
    expect(printError(s)).toBeNull()
    const wrong = { ...s, forms: { ...s.forms, receipt: { ...s.forms.receipt, printerId: 'pr-documents' } } }
    expect((await ask(admin, 'PUT', '/print-settings', wrong)).status).toBe(422)
    expect((await ask(admin, 'PUT', '/print-settings', { ...s, printers: s.printers.slice(1) })).status).toBe(422)
    db.branches.push({ ...db.branches[0], id: 'lviv', name: 'Львів' })
    const other = (await ask<PrintSettings>(admin, 'GET', '/print-settings?branchId=lviv')).body
    db.branches.pop()
    expect([s.branchId, other.branchId, other.printers.length]).toEqual(['podil', 'lviv', 0])
  })
  it('rates: prices follow, the history grows, the reset returns them', async () => {
    const p = await ask<{ items: number; options: number }>(admin, 'POST', '/exchange-rates/preview', { EUR: 57.48, USD: 50 })
    expect(p.body.items).toBeGreaterThan(0)
    expect((await ask(admin, 'POST', '/exchange-rates/preview', { EUR: 55, USD: 50 })).body).toMatchObject({ items: 0, options: 0 })
    const r = await ask<{ history: unknown[] }>(admin, 'PUT', '/exchange-rates', { mode: 'daily', reservePct: 2, rates: { EUR: 1, USD: 1 } })
    expect([FX.EUR, FX.USD, r.body.history.length]).toEqual([58.63, 50.62, 4])
    officeStore.reset()
    expect(FX.EUR).toBe(55)
  })
  it('dictionaries: a used supplier stays, names do not repeat', async () => {
    const d = (await ask<Dictionaries>(admin, 'GET', '/dictionaries')).body
    const used = d.suppliers.find((s) => s.used)!
    expect((await ask(admin, 'PUT', '/dictionaries', { ...d, suppliers: d.suppliers.filter((s) => s !== used) })).status).toBe(409)
    expect((await ask(admin, 'PUT', '/dictionaries', { ...d, cancelReasons: [...d.cancelReasons, { id: 'x', name: 'інше', used: 0 }] })).status).toBe(422)
    const renamed = d.suppliers.map((s) => (s === used ? { ...s, name: 'Інша назва' } : s))
    expect((await ask(admin, 'PUT', '/dictionaries', { ...d, suppliers: renamed })).status).toBe(200)
    expect((await ask<Array<{ name: string }>>(admin, 'GET', '/suppliers')).body.map((s) => s.name)).toContain('Інша назва')
  })
})

describe('messages of an order', () => {
  const withContact = (delivery: 'pickup' | 'np') => db.orders.find((o) => o.delivery.type === delivery && o.status === 'printed' && !o.super_order_id && !o.is_reprint)!
  it('«Готове» is offered with the address and hours of the branch', async () => {
    const o = withContact('pickup')
    const m = (await ask<OrderMessage>(manager, 'GET', `/orders/${o.number}/message?event=readyPickup`)).body
    expect(m.mode).toBe('manual')
    expect(m.text).toMatch(/вул\. Ярославська, 20\/14 \(вивіска PAPERFOX\)\n.*пн–пт 10:00–19:00/)
    expect(m.text).not.toMatch(/[{}]/)
    expect(m.channels.some((c) => c.channel === m.channel)).toBe(true)
  })
  it('an automatic one leaves a line in the history, «off» and a gap do not', async () => {
    const o = withContact('pickup')
    const set = async (mode: 'auto' | 'off', text: string) => {
      const s = structuredClone(officeStore.get().messages) as MessageSettings
      Object.assign(s.templates.find((t) => t.event === 'canceled')!, { mode, text })
      expect((await ask(admin, 'PUT', '/message-settings', s)).status).toBe(200)
      const n = texts(o.number).length
      await ask(admin, 'PUT', `/orders/${o.number}/status`, { status: 'canceled', reason: 'Інше', writeOff: [] })
      return texts(o.number).slice(n).filter((t) => t.includes('повідомлення'))
    }
    expect(await set('off', '{order} скасовано')).toEqual([])
    expect(await set('auto', '{order} скасовано')).toHaveLength(1)
  })
})

describe('order', () => {
  const body = (price: number, discount: number, order: number) => ({
    contact_id: db.contacts[0].id, payer_company_id: null, payment_method: 'cash', delivery: { type: 'pickup', ttn: null, city: 'Київ', point: 'Поділ' }, deadline: '2026-11-28T18:00:00', channel: 'offline', urgent: false, discount: order,
    items: [{ name: 'Візитки', qty: 100, unit: 'шт', price, discount, params: '', files: {}, layoutOk: true, preflightOk: true }],
  })
  it('the discount of a line is taken once; the manager has a limit, the admin has none', async () => {
    const r = await ask<{ total_price: string }>(manager, 'POST', '/orders', body(1000, 100, 50))
    expect([r.status, r.body.total_price]).toEqual([201, '850.00'])
    expect((await ask(manager, 'POST', '/orders', body(1000, 100, 150))).status).toBe(422)
    expect((await ask(admin, 'POST', '/orders', body(1000, 100, 150))).status).toBe(201)
  })
})

describe('profile', () => {
  const me = { name: 'Ірина', lastname: 'Кардаш', phone: '050 331 88 43', email: 'i.kardash@xprnt.ua', telegram: '' }
  it('own data go to the employee too, a phone of a colleague is refused', async () => {
    expect((await ask(manager, 'PUT', '/users/me', me)).status).toBe(200)
    expect(db.employees.find((e) => e.id === manager.id)?.phone).toBe('+380503318843')
    const other = db.employees.find((e) => e.id !== manager.id && e.phone)!
    expect((await ask(manager, 'PUT', '/users/me', { ...me, phone: other.phone })).status).toBe(409)
  })
  it('a new password closes the other sessions', async () => {
    expect((await ask(manager, 'POST', '/users/me/password', { current: 'old-secret', next: 'short' })).status).toBe(422)
    expect((await ask<{ sessions: unknown[] }>(manager, 'POST', '/users/me/password', { current: 'old-secret', next: 'new-secret-1' })).body.sessions).toHaveLength(1)
  })
})

/** «Модулі» (specs/46-modules.md): the switch works in every section, nothing that has been made is lost. */
import { getResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CheckResult, ModuleImpact, ModuleKeys, SystemModule } from '@/features/modules/contract'
import type { OrderMoney } from '@/features/money/types'
import type { ShipmentView } from '@/features/shipments/types'
import type { AppNotification } from '@/types/notifications'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
vi.mock('msw', async (load) => ({ ...(await load<typeof import('msw')>()), delay: async () => undefined }))

const { handlers } = await import('../handlers')
const dbs = await import('../db')
const { settingsStore } = await import('../settingsStore')
const { chatStore } = await import('../chatStore')
const { makeToken } = await import('../handlers/utils')
const { gatewayPaid, linksOf } = await import('../moneyStore')

async function ask<T>(role: 'admin' | 'manager' | null, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = role ? { Authorization: `Bearer ${makeToken(dbs.userByRole(role).id)}` } : {}
  const r = await getResponse(handlers, new Request(`http://localhost/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { baseUrl: 'http://localhost' })
  return { status: r!.status, body: (await r!.json().catch(() => null)) as T }
}
const list = async () => (await ask<SystemModule[]>('admin', 'GET', '/modules')).body
const one = async (id: string) => (await list()).find((m) => m.id === id)!
const active = async () => (await ask<string[]>(null, 'GET', '/modules/active')).body
const turn = (id: string, enabled: boolean) => ask<{ detail?: string }>('admin', 'PUT', `/modules/${id}`, { enabled })
const reset = () => {
  dbs.resetDb()
  settingsStore.reset()
  chatStore.reset()
}
beforeEach(reset)
afterEach(reset)

describe('list', () => {
  it('only the admin sees the modules; what is on is known to everyone, without keys', async () => {
    expect((await ask('manager', 'GET', '/modules')).status).toBe(403)
    expect((await ask('manager', 'GET', '/modules/keys')).status).toBe(403)
    const on = await active()
    expect(on).toContain('liqpay')
    expect(on).not.toContain('sms')
  })
  it('the state comes from the connections', async () => {
    const state = Object.fromEntries((await list()).map((m) => [m.id, m.state]))
    expect(state).toMatchObject({ kasa: 'silent', liqpay: 'works', terminal: 'works', np: 'works', sms: 'none', edo: 'none', google: 'none', ai: 'works', roll: 'none', baf: 'works' })
  })
  it('a module that is not connected cannot be switched on', async () => {
    expect((await turn('sms', true)).body.detail).toBe('Спершу підключіть модуль')
    expect((await turn('nothing', true)).status).toBe(404)
  })
  it('a service that does not answer stays on, the admin is told once', async () => {
    expect((await active()).includes('kasa')).toBe(true)
    expect((await ask<CheckResult>('admin', 'POST', '/modules/kasa/check')).body.ok).toBe(false)
    const events = async (role: 'admin' | 'manager') => (await ask<{ items: AppNotification[] }>(role, 'GET', '/notifications')).body.items.filter((n) => n.type === 'module')
    await events('admin')
    expect((await events('admin')).map((n) => n.moduleId)).toEqual(['kasa'])
    expect(await events('manager')).toEqual([])
  })
})

describe('keys', () => {
  it('a key never comes back, only its end; the module starts to work with it', async () => {
    expect((await ask('admin', 'PUT', '/modules/sms/key', { key: 'abc', name: 'PAPERFOX' })).status).toBe(422)
    expect((await ask('admin', 'PUT', '/modules/sms/key', { key: 'secret-key-1234', name: 'ПАПЕРОВИЙ' })).status).toBe(422)
    const r = await ask<ModuleKeys>('admin', 'PUT', '/modules/sms/key', { key: 'secret-key-1234', name: 'PAPERFOX' })
    expect(r.body.sms).toEqual({ sender: 'PAPERFOX', keyEnd: '1234' })
    expect(JSON.stringify(settingsStore.get())).not.toContain('secret-key')
    expect(await active()).toContain('sms')
    // the name alone is changed without the key
    expect((await ask<ModuleKeys>('admin', 'PUT', '/modules/sms/key', { key: '', name: 'FOX' })).body.sms).toEqual({ sender: 'FOX', keyEnd: '1234' })
    await ask('admin', 'DELETE', '/modules/sms/key')
    expect((await one('sms')).state).toBe('none')
  })
  it('Вчасно.ЕДО has a token per company', async () => {
    const [a, b] = dbs.db.ownCompanies
    await ask('admin', 'PUT', '/modules/edo/key', { key: 'token-aaaa', companyId: a.id })
    await ask('admin', 'PUT', '/modules/edo/key', { key: 'token-bbbb', companyId: b.id })
    expect((await ask<ModuleKeys>('admin', 'DELETE', `/modules/edo/key?companyId=${a.id}`)).body.edo).toEqual({ [b.id]: 'bbbb' })
    expect(await active()).toContain('edo')
  })
  it('sign in with Google and SMS only with a key', async () => {
    expect((await ask(null, 'GET', '/auth/google')).status).toBe(409)
    await ask('admin', 'PUT', '/modules/google/key', { key: 'secret-key', name: 'id' })
    expect((await ask(null, 'GET', '/auth/google')).status).toBe(200)
  })
})

describe('payments', () => {
  it('LiqPay off: no way of payment, but the money already sent is counted', async () => {
    const o = dbs.db.orders.find((x) => x.payment_method === 'liqpay' && x.payment_status === 'pending' && linksOf(dbs.db, 'liqpay').length && Number(x.total_price) > 0 && !x.super_order_id && !['calculation', 'remind', 'canceled', 'returned'].includes(x.status))!
    const impact = (await ask<ModuleImpact>('admin', 'GET', '/modules/liqpay/impact')).body
    expect(impact.waiting!.count).toBeGreaterThan(0)
    expect((await turn('liqpay', false)).status).toBe(200)
    const money = async () => (await ask<OrderMoney>('manager', 'GET', `/orders/${o.number}/money`)).body
    expect((await money()).ways).not.toContain('liqpay')
    // no new link in the text for the client, the manager writes how to pay
    const text = (await ask<{ text: string }>('manager', 'GET', `/orders/${o.number}/confirmation`)).body.text
    expect(text).toContain('{pay}')
    expect(text).not.toContain('https://pay')
    expect((await ask('manager', 'POST', `/orders/${o.number}/payments`, { key: 'k', method: 'card', amount: 1 })).status).toBeLessThan(500)
    expect(gatewayPaid(dbs.db, { orderId: o.id, method: 'liqpay', externalId: '1', amount: Number(o.total_price), at: o.created_at }, new Date(o.created_at)).ok).toBe(true)
    expect((await money()).due).toBe(0)
  })
  it('the terminal is a module too', async () => {
    const o = dbs.db.orders.find((x) => x.payment_method === 'card')!
    await turn('terminal', false)
    expect((await ask<OrderMoney>('manager', 'GET', `/orders/${o.number}/money`)).body.ways).not.toContain('card')
  })
  it('the cash register is not switched off with an open shift', async () => {
    expect(dbs.db.money.shifts.some((s) => !s.closed)).toBe(true)
    expect((await turn('kasa', false)).body.detail).toBe('Спершу закрийте зміну')
    for (const s of dbs.db.money.shifts) s.closed ??= { author: 'Тест', manual: true, at: s.openedAt }
    expect((await turn('kasa', false)).status).toBe(200)
    expect(await active()).not.toContain('kasa')
  })
  it('a statement that is off loses nothing: its operations come once it is on again', async () => {
    const before = dbs.db.money.incoming.length
    await turn('privat', false)
    await turn('mono', false)
    expect((await ask('admin', 'POST', '/bank/sync')).status).toBe(409)
    await turn('privat', true)
    await turn('mono', true)
    expect((await ask<{ added: number }>('admin', 'POST', '/bank/sync')).body.added).toBe(before)
  })
})

describe('Нова Пошта', () => {
  const order = () => dbs.db.orders.find((o) => o.delivery.type === 'np' && !o.delivery.ttn && ['paid', 'execution', 'printing'].includes(o.status))!
  const number = (o: { number: string }, ttn: string) => ask<ShipmentView & { detail?: string }>('manager', 'PUT', `/orders/${o.number}/shipment/number`, { ttn })
  it('off: only the number, by hand; on: only a ТТН of the program', async () => {
    const o = order()
    expect((await number(o, '20450000000001')).status).toBe(409)
    await turn('np', false)
    expect((await ask<ShipmentView>('manager', 'GET', `/orders/${o.number}/shipment`)).body.blocked).toBe('Нову Пошту вимкнено')
    expect((await number(o, '123')).status).toBe(422)
    expect((await number(o, '20450000000001')).body.shipment!.ttn).toBe('20450000000001')
    // a mistake is corrected
    expect((await number(o, '20450000000002')).status).toBe(200)
    await turn('np', true)
    expect((await ask('manager', 'DELETE', `/orders/${o.number}/shipment`)).status).toBe(200)
    expect(order().delivery.manual).toBeUndefined()
  })
  it('a ТТН made by the program is not touched while the module is off', async () => {
    const o = dbs.db.orders.find((x) => x.delivery.type === 'np' && x.delivery.ttn && ['paid', 'done', 'printing', 'printed'].includes(x.status)) ?? dbs.db.orders.find((x) => x.delivery.ttn)!
    const was = o.delivery.ttn
    await turn('np', false)
    expect((await ask('manager', 'DELETE', `/orders/${o.number}/shipment`)).status).toBe(409)
    expect((await number(o, '20450000000009')).status).toBe(409)
    expect(o.delivery.ttn).toBe(was)
  })
})

describe('other modules', () => {
  it('AI off: no hints and no scanning, its settings stay', async () => {
    const chat = async (id: string) => (await ask<{ ai: { draft: unknown; summary: unknown; order: unknown } }>('admin', 'GET', `/chats/${id}`)).body.ai
    const { items } = (await ask<{ items: { id: string }[] }>('admin', 'GET', '/chats?tab=all')).body
    const hints = async () => (await Promise.all(items.map((c) => chat(c.id)))).filter((a) => a.draft || a.summary || a.order).length
    expect(await hints()).toBeGreaterThan(0)
    expect(await active()).toContain('ai.invoices')
    await turn('ai', false)
    expect(await hints()).toBe(0)
    expect(await active()).not.toContain('ai.invoices')
    expect(chatStore.get().settings.ai.features.draft).toBe(true)
  })
  it('a program for files: one at a place', async () => {
    const added = (await ask<{ id: string }>('admin', 'POST', '/modules/programs', { url: 'http://192.168.1.20:8092', key: '' })).body
    expect((await one(added.id)).state).toBe('off')
    await turn(added.id, true)
    expect([(await one(added.id)).enabled, (await one('preflight')).enabled]).toEqual([true, false])
  })
})

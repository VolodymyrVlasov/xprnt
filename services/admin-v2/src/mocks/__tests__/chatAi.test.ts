import { getResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { compareForm, topicOf } from '@/features/chats/ai'
import type { AiLogRow, FormResult } from '@/features/chats/aiTypes'
import type { ChatRow, ChatSettings, ChatView } from '@/features/chats/types'

const BASE = 'http://localhost'
const store = new Map<string, string>()
vi.stubGlobal('location', new URL(BASE))
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })

// the namespace, not a copy: resetDb replaces the database
const mock = await import('../db')
const { chatStore } = await import('../chatStore')
const { receive } = await import('../chatModel')
const { makeToken } = await import('../handlers/utils')
const { handlers } = await import('../handlers')
const clock = await import('@/lib/clock')

type Role = 'admin' | 'manager'
async function raw(role: Role, method: string, path: string, body?: unknown) {
  const id = mock.db.users.find((u) => u.role.role === role)!.id
  return (await getResponse(handlers, new Request(`${BASE}/api/v1${path}`, { method, headers: { Authorization: `Bearer ${makeToken(id)}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })))!
}
async function call<T>(role: Role, method: string, path: string, body?: unknown): Promise<T> {
  const res = await raw(role, method, path, body)
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
  return (await res.json()) as T
}
const chat = (id: string) => call<ChatView>('manager', 'GET', `/chats/${id}`)
const ai = () => chatStore.get().settings.ai

beforeEach(() => {
  mock.resetDb()
  chatStore.reset()
  vi.restoreAllMocks()
})

describe('typical questions', () => {
  it.each([
    ['До котрої сьогодні можна забрати наліпки?', 'hours'],
    ['Коли буде готове замовлення?', 'status'],
    ['Скиньте ТТН, будь ласка', 'ttn'],
    ['Які вимоги до макета?', 'layout'],
    ['А можна завтра зранку, до 10:00?', null],
    ['Скільки коштують 300 наліпок?', null],
    ['Коли буде готово? І можна знижку?', null],
    ['Можна ще 200 штук таких самих?', null],
  ])('%s → %s', (text, topic) => expect(topicOf(text)).toBe(topic))
})

describe('the form against the conversation', () => {
  const order = { finish_at: '2026-11-26T18:00', delivery: { type: 'np' as const, ttn: null, city: null, point: null } }
  const items = [{ name: 'Постер А2', qty: 2, unit: 'шт' }]
  it('names every contradiction and nothing else', () => {
    expect(compareForm([], order, items)).toEqual([])
    expect(compareForm([{ kind: 'qty', item: 'постер', value: 2, messageId: 'a' }, { kind: 'deadline', value: '2026-11-26T19:00', messageId: 'b' }, { kind: 'delivery', value: 'np', messageId: 'c' }], order, items)).toEqual([])
    expect(compareForm([{ kind: 'qty', item: 'Постер', value: 3, messageId: 'a' }, { kind: 'delivery', value: 'pickup', messageId: 'c' }], order, items).map((d) => [d.said, d.form, d.messageId])).toEqual([['3 шт', '2 шт', 'a'], ['самовивіз', 'Нова Пошта', 'c']])
  })
})

// every mock call waits 300–700 ms (handle)
describe('AI in chats', { timeout: 30_000 }, () => {
  it('answers a typical question after the pause, once, and writes it down', async () => {
    const before = await chat('ch-6')
    expect(before.ai.draft!.sendAt).toBe(new Date(2026, 10, 25, 14, 23).toISOString())
    vi.spyOn(clock, 'now').mockReturnValue(new Date(2026, 10, 25, 14, 24))
    const after = await chat('ch-6')
    expect(after.messages.at(-1)).toMatchObject({ direction: 'out', ai: true, author: null })
    expect(after.messages.at(-1)!.text).toContain('W-2476 готове')
    expect(after.waiting).toBe(false)
    expect((await chat('ch-6')).messages).toHaveLength(after.messages.length)
    expect(await call<AiLogRow[]>('admin', 'GET', '/chats/ai/log')).toHaveLength(1)
    expect((await raw('manager', 'GET', '/chats/ai/log')).status).toBe(403)
  })

  it('stays silent when the manager took over, the topic is off, or a person is needed', async () => {
    expect((await call<ChatView>('manager', 'POST', '/chats/ch-6/auto', { act: 'hold' })).ai.draft!.sendAt).toBeNull()
    vi.spyOn(clock, 'now').mockReturnValue(new Date(2026, 10, 25, 14, 40))
    expect((await chat('ch-6')).waiting).toBe(true)
    // a complaint, a request to change the deadline, a price
    for (const id of ['ch-7', 'ch-1', 'ch-2']) expect((await chat(id)).messages.some((m) => m.ai)).toBe(false)
    chatStore.reset()
    ai().auto.topics.hours = false
    expect((await chat('ch-6')).messages.some((m) => m.ai)).toBe(false)
  })

  it('outside working hours answers at once, other questions get the usual auto reply', () => {
    vi.spyOn(clock, 'now').mockReturnValue(new Date(2026, 10, 25, 22, 0))
    const typical = receive({ channel: 'telegram', address: '@night' }, 'Яка у вас адреса?')
    expect(typical.messages.map((m) => [m.direction, Boolean(m.ai)])).toEqual([['in', false], ['out', true]])
    const other = receive({ channel: 'telegram', address: '@night2' }, 'Скільки коштує банер?')
    expect(other.messages.at(-1)).toMatchObject({ auto: true })
    expect(other.messages.at(-1)!.ai).toBeUndefined()
  })

  it('stops an order that differs from the conversation; it goes after it is corrected', async () => {
    const send = async (id: string, body: object) => {
      const { text } = await call<{ text: string }>('manager', 'GET', `/orders/${(await chat(id)).orderNumber}/confirmation`)
      return call<FormResult<ChatView>>('manager', 'POST', `/orders/${(await chat(id)).orderNumber}/confirmation`, { text, ...body })
    }
    const n = (await chat('ch-7')).messages.length
    const stopped = await send('ch-7', { channel: 'viber' })
    expect(stopped).toMatchObject({ sent: false, diffs: [{ said: '3 шт', form: '2 шт', messageId: 'ch-7-0' }] })
    expect((await chat('ch-7')).messages).toHaveLength(n)
    const doc = await call<{ items: { qty: number }[] }>('manager', 'GET', '/orders/W-2490')
    await call('manager', 'PUT', '/orders/W-2490/items', { items: doc.items.map((i) => ({ ...i, qty: 3 })) })
    const sent = await send('ch-7', { channel: 'viber' })
    expect(sent.sent).toBe(true)
    expect((await chat('ch-7')).messages.at(-1)).toMatchObject({ orderNumber: 'W-2490', confirm: true, channel: 'viber', text: expect.stringContaining('Кількість: 3 шт') })
    expect(chatStore.get().aiLog).toEqual([])
    // without contradictions at once; against them only when the manager insists
    expect((await send('ch-3', { channel: 'viber' })).sent).toBe(true)
    expect((await send('ch-1', { channel: 'telegram', force: true })).sent).toBe(true)
    expect(chatStore.get().aiLog[0]).toMatchObject({ kind: 'forced', chatId: 'ch-1' })
  })

  it('reads an order from the conversation; the calculator gives the price, also to the draft', async () => {
    const v = await chat('ch-2')
    expect(v.ai.order).toMatchObject({ asked: 300, missing: ['Матеріал', 'Строк', 'Доставка'] })
    expect(v.ai.order!.item.qty).toBeGreaterThanOrEqual(300)
    expect(v.ai.order!.item.price).toBeGreaterThan(0)
    expect(v.ai.draft!.variants[0]).toContain(`${v.ai.order!.item.qty} шт`)
  })

  it('offers requisites only while they differ from the card', async () => {
    const r = (await chat('ch-1')).ai.requisites['ch-1-9']
    expect(r.fields.filter((f) => f.was !== f.value).map((f) => f.key)).toEqual(['address'])
    await call('manager', 'PUT', `/companies/${r.companyId}`, { address: r.fields.find((f) => f.key === 'address')!.value })
    expect((await chat('ch-1')).ai.requisites).toEqual({})
  })

  it('flags put a conversation first among the unanswered; every feature can be switched off', async () => {
    const waiting = async () => (await call<{ items: ChatRow[] }>('manager', 'GET', '/chats?tab=waiting')).items
    expect((await waiting()).slice(0, 3).map((r) => r.flag)).toEqual(['urgent', 'complaint', null])
    const off = { ...ai(), features: { draft: false, summary: false, order: false, check: false, requisites: false, flags: false }, auto: { ...ai().auto, on: false } }
    await call<ChatSettings>('admin', 'PUT', '/chats/settings', { ai: off })
    expect((await waiting()).every((r) => r.flag === null)).toBe(true)
    expect((await chat('ch-1')).ai).toEqual({ draft: null, summary: null, order: null, requisites: {} })
    expect((await call<FormResult<ChatView>>('manager', 'POST', '/orders/W-2490/confirmation', { channel: 'viber', text: 'Замовлення' })).sent).toBe(true)
    expect((await raw('admin', 'PUT', '/chats/settings', { ai: { ...ai(), model: 'local', server: '' } })).status).toBe(422)
  })
})

import { getResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { attachments, feedChannel, offeredChannel, replyState, workMinutes } from '@/features/chats/rules'
import type { ChatRow, ChatView, IdentityView, ReachView, RoomMessage, RoomRow } from '@/features/chats/types'
import type { AppNotification } from '@/types/notifications'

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

type Role = 'admin' | 'manager' | 'prepress' | 'postpress'
const userOf = (role: Role) => mock.db.users.find((u) => u.role.role === role)!
async function raw(role: Role, method: string, path: string, body?: unknown) {
  const request = new Request(`${BASE}/api/v1${path}`, { method, headers: { Authorization: `Bearer ${makeToken(userOf(role).id)}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  return (await getResponse(handlers, request))!
}
async function call<T>(role: Role, method: string, path: string, body?: unknown): Promise<T> {
  const res = await raw(role, method, path, body)
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
  return (res.status === 204 ? null : await res.json()) as T
}
const list = async (role: Role = 'manager', q = '') => (await call<{ items: ChatRow[] }>(role, 'GET', `/chats${q}`)).items
const named = (name: string) => list().then((l) => l.find((c) => c.name === name)!)
const bell = async (role: Role) => (await call<{ items: AppNotification[] }>(role, 'GET', '/notifications?limit=50')).items

beforeEach(() => {
  mock.resetDb()
  chatStore.reset()
})

describe('channel rules', () => {
  const at = new Date('2026-11-25T14:20:00')
  const ago = (h: number) => new Date(at.getTime() - h * 3_600_000).toISOString()
  it.each([
    ['telegram', 23, 'free'],
    ['telegram', 25, 'closed'],
    ['whatsapp', 25, 'template'],
    ['viber', 25, 'paid'],
    ['instagram', 25, 'human'],
    ['instagram', 24 * 7 + 1, 'closed'],
    ['email', 2000, 'free'],
  ] as const)('%s, %i h after the client wrote: %s', (channel, h, mode) => {
    expect(replyState(channel, ago(h), at).mode).toBe(mode)
  })
  it('only e-mail and a WhatsApp template can be the first message', () => {
    expect((['telegram', 'whatsapp', 'viber', 'instagram', 'email'] as const).map((c) => replyState(c, null, at).mode)).toEqual(['closed', 'template', 'closed', 'closed', 'free'])
  })
  it('counts waiting in working hours only', () => {
    const hours = { days: [1, 2, 3, 4, 5], start: '10:00', end: '19:00' }
    expect(workMinutes(new Date('2026-11-27T18:50:00'), new Date('2026-11-30T10:05:00'), hours)).toBe(15)
  })
})

// every mock call waits 300–700 ms (handle)
describe('chats', { timeout: 30_000 }, () => {
  it('a new site order reaches neither the chats nor the bell, unless switched on', async () => {
    const before = (await list('admin')).length + (await call<RoomRow[]>('admin', 'GET', '/chats/internal')).length
    await call('admin', 'POST', '/__demo/new-order')
    expect((await list('admin')).length + (await call<RoomRow[]>('admin', 'GET', '/chats/internal')).length).toBe(before)
    expect((await bell('admin')).some((n) => n.type === 'new_order')).toBe(false)
    const { events } = chatStore.get().settings
    await call('admin', 'PUT', '/chats/settings', { events: { ...events, new_order: { ...events.new_order, admin: true } } })
    await call('admin', 'POST', '/__demo/new-order')
    expect((await bell('admin')).filter((n) => n.type === 'new_order')).toHaveLength(1)
    expect((await bell('manager')).some((n) => n.type === 'new_order')).toBe(false)
  })

  it('the workshop has no access to clients until it is given; then without prices', async () => {
    expect(await list('postpress')).toEqual([])
    const id = (await list())[0].id
    expect((await raw('postpress', 'GET', `/chats/${id}`)).status).toBe(404)
    expect((await raw('postpress', 'GET', '/chats/contacts')).status).toBe(403)
    expect((await raw('manager', 'PUT', '/chats/settings', { slaMinutes: 5 })).status).toBe(403)
    const { access } = chatStore.get().settings
    await call('admin', 'PUT', '/chats/settings', { access: { ...access, postpress: { clients: 'read', scope: 'all', first: 'internal' } } })
    const v = await call<ChatView>('postpress', 'GET', `/chats/${id}`)
    expect(v.canReply).toBe(false)
    expect(v.orders.every((o) => o.total === null)).toBe(true)
    expect((await raw('postpress', 'POST', `/chats/${id}/messages`, { channel: v.channel, text: 'Привіт' })).status).toBe(403)
  })

  it('refuses what the channel does not allow', async () => {
    const v = await call<ChatView>('manager', 'GET', `/chats/${(await named('Софія Лисенко')).id}`)
    const wa = v.identities.find((i) => i.channel === 'whatsapp')!
    expect(wa.reply.mode).toBe('template')
    expect((await raw('manager', 'POST', `/chats/${v.id}/messages`, { channel: 'whatsapp', text: 'Готово' })).status).toBe(422)
    const t = chatStore.get().settings.templates.find((x) => x.whatsapp === 'approved' && x.text.includes('{ready}'))!
    expect((await raw('manager', 'POST', `/chats/${v.id}/messages`, { channel: 'whatsapp', templateId: t.id })).status).toBe(422)
    const sent = await call<ChatView>('manager', 'POST', `/chats/${v.id}/messages`, { channel: 'whatsapp', templateId: t.id, ready: 'сьогодні до 19:00' })
    expect(sent.lastText).toContain('сьогодні до 19:00')
    expect(sent.waiting).toBe(false)
  })

  it('links an unknown person and makes one conversation; unlinking takes the channel out again', async () => {
    const v = await call<ChatView>('manager', 'GET', `/chats/${(await named('Невідомий')).id}`)
    expect(v.matches[0].reason).toBe('схожа назва')
    const before = (await list()).length
    const linked = await call<ChatView>('manager', 'POST', `/chats/${v.id}/link`, { contactId: v.matches[0].id })
    const contact = mock.db.contacts.find((c) => c.id === v.matches[0].id)!
    expect(linked.name).toBe(contact.name)
    expect(contact.points).toContainEqual({ kind: 'instagram', value: v.address })
    expect(linked.messages.filter((m) => m.channel === 'instagram')).toHaveLength(v.messages.length)
    const out = await call<ChatView>('manager', 'POST', `/chats/${linked.id}/unlink`, { channel: 'instagram', address: v.address })
    expect(out.contactId).toBeNull()
    expect(contact.points.some((p) => p.kind === 'instagram')).toBe(false)
    expect((await list()).length).toBe(before)
  })

  it('merging contacts joins their conversations', async () => {
    const [a, b] = chatStore.get().chats.filter((c) => c.contactId)
    const total = a.messages.length + b.messages.length
    await call('manager', 'POST', '/contacts/merge', { keep_id: a.contactId, drop_id: b.contactId, name: 'Одна людина', phone: null, email: null, manager: 'Ірина Кардаш' })
    const joined = chatStore.get().chats.filter((c) => c.contactId === a.contactId)
    expect(joined).toHaveLength(1)
    expect(joined[0].messages).toHaveLength(total)
    expect(joined[0].messages.map((m) => m.at)).toEqual(joined[0].messages.map((m) => m.at).sort())
  })

  it('a message from a known phone in a new channel goes to the conversation of that client', () => {
    const c = chatStore.get().chats.find((x) => x.contactId && !x.identities.some((i) => i.channel === 'viber') && mock.db.contacts.find((p) => p.id === x.contactId)!.points.some((p) => p.kind === 'phone'))!
    const phone = mock.db.contacts.find((x) => x.id === c.contactId)!.points.find((p) => p.kind === 'phone')!.value
    const n = chatStore.get().chats.length
    expect(receive({ channel: 'viber', address: phone.replace('+38', '') }, 'Вітаю').contactId).toBe(c.contactId)
    expect(chatStore.get().chats).toHaveLength(n)
    expect(receive({ channel: 'telegram', address: '@nobody_here' }, 'Вітаю').contactId).toBeNull()
  })

  it('writing to a client: a refused message leaves no trace', async () => {
    const free = mock.db.contacts.find((c) => !chatStore.get().chats.some((x) => x.contactId === c.id) && c.points.some((p) => p.kind === 'phone'))!
    const reach = await call<IdentityView[]>('manager', 'GET', `/chats/reach?contactId=${free.id}`)
    expect(reach.find((i) => i.channel === 'telegram')!.reply.mode).toBe('closed')
    const n = chatStore.get().chats.length
    expect((await raw('manager', 'POST', '/chats', { contactId: free.id, channel: 'telegram', address: '+380', text: 'Добрий день' })).status).toBe(422)
    expect(chatStore.get().chats).toHaveLength(n)
    await call('manager', 'POST', '/chats', { contactId: free.id, channel: 'email', address: 'a@b.ua', text: 'Добрий день' })
    expect(chatStore.get().chats).toHaveLength(n + 1)
  })

  it('a mention rings the bell of that person only and opens the conversation', async () => {
    const who = userOf('prepress')
    await call('manager', 'POST', '/chats/internal/shop/messages', { text: `@${who.name}, гільйотина вільна` })
    const n = (await bell('prepress')).find((x) => x.room === 'shop')!
    expect(n.type).toBe('mention')
    expect((await bell('admin')).some((x) => x.room === 'shop')).toBe(false)
  })

  it('a client who waits too long is an event of the bell, gone once no answer is needed', async () => {
    const late = (await list()).find((c) => c.late)!
    expect((await bell('manager')).filter((n) => n.chatId === late.id)).toHaveLength(1)
    await call('manager', 'PATCH', `/chats/${late.id}`, { settled: true })
    expect((await named(late.name)).waiting).toBe(false)
  })
})

describe('feed of a conversation', () => {
  const m = (channel: 'telegram' | 'email', direction: 'in' | 'system' = 'in') => ({ channel, direction })
  it('mixes channels in time order', async () => {
    const row = (await list()).find((r) => r.name === 'Ірина Мельник')!
    const v = await call<ChatView>('manager', 'GET', `/chats/${row.id}`)
    expect(v.messages.map((x) => x.at)).toEqual(v.messages.map((x) => x.at).toSorted())
    expect(v.messages.slice(-4).map((x) => x.channel)).toEqual(['telegram', 'telegram', 'email', 'telegram'])
  })
  it('shows one channel until another one brings a message', () => {
    const was = [m('email'), m('telegram')]
    const view = { channel: 'telegram' as const, seen: 2 }
    expect(feedChannel(was, null)).toBeNull()
    expect(feedChannel([...was, m('telegram'), m('email', 'system')], view)).toBe('telegram')
    expect(feedChannel([...was, m('email')], view)).toBeNull()
  })
})

describe('writing to a client', () => {
  const i = (channel: ReachView['channel'], mode: ReachView['reply']['mode'], lastAt: string | null): ReachView => ({ channel, address: 'x', reply: { mode, until: null, reason: null }, lastAt })
  it('offers the channel of the last contact, or the one before it when that is closed', () => {
    const email = i('email', 'free', '2026-11-20')
    const whatsapp = i('whatsapp', 'template', '2026-11-24')
    expect(offeredChannel([email, whatsapp])).toBe(whatsapp)
    expect(offeredChannel([email, whatsapp, i('telegram', 'closed', '2026-11-25')])).toBe(whatsapp)
    expect(offeredChannel([i('whatsapp', 'template', null), i('email', 'free', null)])?.channel).toBe('email')
    expect(offeredChannel([])).toBeUndefined()
  })
  it('knows when each channel was used last', async () => {
    const row = (await list()).find((r) => r.name === 'Ірина Мельник')!
    const reach = await call<ReachView[]>('manager', 'GET', `/chats/reach?contactId=${row.contactId}`)
    expect(offeredChannel(reach)?.channel).toBe('telegram')
    expect(reach.find((x) => x.channel === 'whatsapp')?.lastAt).toBeNull()
  })
})

describe('media, files and links', () => {
  it('are collected from every channel, the newest first', async () => {
    const row = (await list()).find((r) => r.name === 'Ірина Мельник')!
    const a = attachments((await call<ChatView>('manager', 'GET', `/chats/${row.id}`)).messages)
    expect(a.media.map((m) => m.file!.name)).toEqual(['nalipka_na_paketi.jpg', 'paket_foto.jpg'])
    expect(a.files.map((m) => m.channel)).toEqual(['email', 'email', 'email'])
    // the full stop after a link is not a part of it
    expect(a.links.map((x) => x.link)).toEqual(['https://example.com/kava-guild/brandbook', 'https://example.com/vymohy-do-maketu'])
  })
  it('colleagues send files too; a file alone is a message', async () => {
    type Room = { messages: RoomMessage[] }
    const file = { name: 'zrazok.jpg', size: 1000 }
    await call('manager', 'POST', '/chats/internal/shop/messages', { file })
    expect((await raw('manager', 'POST', '/chats/internal/shop/messages', { text: ' ' })).status).toBe(422)
    const a = attachments((await call<Room>('prepress', 'GET', '/chats/internal/shop/messages')).messages)
    expect(a.media.map((m) => m.file!.name)).toEqual(['zrazok.jpg', 'nalipka_na_paketi.jpg'])
    expect((await call<RoomRow[]>('prepress', 'GET', '/chats/internal')).find((r) => r.id === 'shop')!.lastText).toMatch(/: zrazok\.jpg$/)
  })
  it('a file in the talk of an order is in its comments', async () => {
    const file = { name: 'kontur.pdf', size: 2000 }
    await call('manager', 'POST', '/orders/W-2481/comments', { text: '', file })
    const room = await call<{ messages: RoomMessage[] }>('admin', 'GET', `/chats/internal/${encodeURIComponent('order:W-2481')}/messages`)
    expect(attachments(room.messages).files.map((m) => m.file)).toEqual([file])
    expect((await raw('manager', 'POST', '/orders/W-2481/comments', { text: '' })).status).toBe(422)
  })
})

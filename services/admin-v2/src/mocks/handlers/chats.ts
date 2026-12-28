import { http, HttpResponse } from 'msw'

import { canWrite, fillTemplate } from '@/features/chats/rules'
import type { Channel, ChatContext, ChatEvent, ChatFile, ChatSettings, IncomingMessage, RoomMessage, RoomRow } from '@/features/chats/types'
import { now } from '@/lib/clock'
import { formatMoney } from '@/lib/format'
import type { User } from '@/types'
import type { Contact } from '@/types/clients'

import { checkForm, formOf, logForced, runAuto, sendAuto } from '../aiModel'
import { accessOf, chatsFor, contactOption, linkChat, openOrders, receive, replyOf, rowOf, unlinkChannel, unreadOf, viewOf } from '../chatModel'
import { chatStore } from '../chatStore'
import type { StoredChat, StoredRoom } from '../data/chats'
import { db, saveDb } from '../db'
import { markOrderRead, notifyMentions, threadOf } from './notifications'
import { ROLE_TITLE } from './orderDoc'
import { API, error, handle } from './utils'

// «Чати» (specs/10-notif.md). Mock contract — to be confirmed with the backend.

const store = () => chatStore.get()
const nameOf = (u: Pick<User, 'name' | 'lastname'>) => `${u.name} ${u.lastname ?? ''}`.trim()
type Ctx = Parameters<Parameters<typeof handle>[0]>[0]
const saveAll = () => {
  chatStore.save()
  saveDb()
}
/** the timer of the server that sends the answers of the AI */
const live = (fn: (ctx: Ctx) => Response | Promise<Response>) =>
  handle((ctx) => {
    runAuto()
    return fn(ctx)
  })
/** a conversation the person may open */
const chat = (fn: (ctx: Ctx, c: StoredChat) => Response | Promise<Response>, need: 'read' | 'reply' = 'reply') =>
  live((ctx) => {
    const c = chatsFor(ctx.user).find((x) => x.id === ctx.params.id)
    if (!c) return error(404, 'Розмову не знайдено')
    if (need === 'reply' && accessOf(ctx.user).clients !== 'reply') return error(403, 'Відповідати клієнтам не дозволено')
    return fn(ctx, c)
  })
const replying = (fn: (ctx: Ctx) => Response | Promise<Response>) => handle((ctx) => (accessOf(ctx.user).clients === 'reply' ? fn(ctx) : error(403, 'Писати клієнтам не дозволено')))
const admin = (fn: (ctx: Ctx) => Response | Promise<Response>) => handle((ctx) => (ctx.user.role.role === 'admin' ? fn(ctx) : error(403, 'Недостатньо прав')))

interface Outgoing {
  channel: Channel
  text?: string
  templateId?: string
  ready?: string
  file?: ChatFile
}
/** checks the rules of the channel once more: the screen may be behind */
function send(c: StoredChat, u: User, b: Outgoing): string | null {
  if (!c.identities.some((i) => i.channel === b.channel)) return 'Канал не привʼязано до клієнта'
  const r = replyOf(c, b.channel)
  let text = b.text?.trim() ?? ''
  if (r.mode === 'template') {
    const t = store().settings.templates.find((x) => x.id === b.templateId)
    if (t?.whatsapp !== 'approved') return 'WhatsApp приймає лише погоджений шаблон'
    const o = db.orders.find((x) => x.number === c.orderNumber)
    const filled = fillTemplate(t, { client: db.contacts.find((x) => x.id === c.contactId)?.name.split(' ')[0], order: o?.number, sum: o && formatMoney(o.total_price), ready: b.ready?.trim() })
    if (filled.missing.length) return 'Заповніть шаблон'
    text = filled.text
  } else if (!canWrite(r)) return 'Канал зараз не приймає повідомлень'
  if (!text && !b.file) return 'Повідомлення порожнє'
  c.messages.push({ id: crypto.randomUUID(), channel: b.channel, direction: 'out', text, at: now().toISOString(), author: nameOf(u), orderNumber: c.orderNumber, ...(b.file ? { file: b.file } : {}) })
  c.readAt[u.id] = now().toISOString()
  return null
}

// ---------------------------------------------------------------- internal conversations
const roomsOf = (u: User) => store().rooms.filter((r) => !r.memberIds || r.memberIds.includes(u.id))
const lastAt = (ms: RoomMessage[]) => ms.at(-1)?.at ?? ''
/** never opened: today's messages are new, but not those before my own answer */
const seenAt = (u: User, id: string, said: RoomMessage[]) => store().roomRead[u.id]?.[id] ?? [now().toISOString().slice(0, 10), said.findLast((m) => m.author === nameOf(u))?.at ?? ''].sort()[1]
const staffName = (id: string) => {
  const e = db.employees.find((x) => x.id === id)
  return e ? nameOf(e) : ''
}
const titleOf = (r: StoredRoom, u: User) => (r.kind === 'direct' ? staffName(r.memberIds!.find((id) => id !== u.id)!) : r.title)
const preview = (m: RoomMessage, u: User) => `${m.author === nameOf(u) ? 'Ви' : m.author.split(' ')[0]}: ${m.text || m.file?.name || ''}`
/** @Ірина or @Ірина Кардаш; a longer name does not count */
export const mentions = (text: string, u: Pick<User, 'name'>) => new RegExp(`@${u.name}(?![\\p{L}])`, 'u').test(text)

function roomRow(id: string, kind: RoomRow['kind'], title: string, sub: string | null, ms: RoomMessage[], u: User, orderNumber: string | null): RoomRow {
  const said = ms.filter((m) => m.kind === 'message')
  const last = said.at(-1)
  const fresh = said.filter((m) => m.author !== nameOf(u) && m.at > seenAt(u, id, said))
  return { id, kind, title, sub, lastText: last ? preview(last, u) : '', lastAt: last?.at ?? '', unread: fresh.length, mentioned: said.some((m) => mentions(m.text, u)), orderNumber }
}
/** an order is here only when a person wrote in it and it concerns me: events alone do not open a conversation */
function orderRooms(u: User): RoomRow[] {
  const talked = new Set(db.comments.filter((c) => !c.system).map((c) => c.order_id))
  return db.orders.flatMap((o) => {
    const ms = threadOf(o, u)
    if (!talked.has(o.id) && !ms.some((m) => m.kind === 'message')) return []
    const mine = u.role.role === 'admin' || o.manager_id === u.id || o.executor_ids.includes(u.id) || o.executor_names.includes(nameOf(u)) || o.manager_name === nameOf(u) || ms.some((m) => m.kind === 'message' && (m.author === nameOf(u) || mentions(m.text, u)))
    return mine ? [roomRow(`order:${o.number}`, 'order', o.number, o.customer_name, ms, u, o.number)] : []
  })
}
export const roomRows = (u: User): RoomRow[] => [...orderRooms(u), ...roomsOf(u).map((r) => roomRow(r.id, r.kind, titleOf(r, u), null, r.messages, u, null))].sort((a, b) => b.lastAt.localeCompare(a.lastAt))

const allowed = (e: ChatEvent, u: User) => store().settings.events[e][u.role.role]
/** counter of «Чати» in the menu: messages of people; events are counted by the bell */
export const unreadChats = (u: User) => ({ clients: chatsFor(u).reduce((n, c) => n + unreadOf(c, u), 0), internal: roomRows(u).reduce((n, r) => n + r.unread, 0) })

const DEMO_TEXTS = ['Добрий день! Підкажіть, чи встигнете до пʼятниці?', 'Дякую! Рахунок оплатили.', 'Можна ще 200 штук таких самих?', 'Надіслала новий макет, перевірте, будь ласка']

export const chatHandlers = [
  http.get(
    `${API}/chats/context`,
    handle(({ user }) => {
      const s = store().settings
      const body: ChatContext = {
        access: accessOf(user),
        channels: s.channels.filter((c) => c.connected && c.enabled).map((c) => c.channel),
        templates: s.templates,
        people: db.employees.map((e) => ({ id: e.id, name: nameOf(e), role: e.role })),
        slaMinutes: s.slaMinutes,
      }
      return HttpResponse.json(body)
    }),
  ),
  http.get(`${API}/chats/unread`, live(({ user }) => HttpResponse.json(unreadChats(user)))),
  // stands in for the chats.message WebSocket
  http.get(
    `${API}/chats/incoming`,
    handle(({ user }) => {
      const out: IncomingMessage[] = []
      if (allowed('client_message', user))
        for (const c of chatsFor(user).filter((x) => unreadOf(x, user) > 0)) {
          const r = rowOf(c, user)
          out.push({ key: `${c.id}:${r.lastAt}`, tab: 'clients', id: c.id, title: r.name, text: r.lastText, sub: [r.company, r.orderNumber].filter(Boolean).join(' · ') || r.address })
        }
      if (allowed('colleague_message', user)) for (const r of roomRows(user).filter((x) => x.unread > 0)) out.push({ key: `${r.id}:${r.lastAt}`, tab: 'internal', id: r.id, title: r.title, text: r.lastText, sub: r.sub ?? 'Внутрішні' })
      return HttpResponse.json(out)
    }),
  ),

  // ---- settings, before /chats/:id
  http.get(`${API}/chats/settings`, admin(() => HttpResponse.json(store().settings))),
  http.put(
    `${API}/chats/settings`,
    admin(async ({ request }) => {
      const p = (await request.json()) as Partial<ChatSettings>
      if (p.slaMinutes !== undefined && !(p.slaMinutes >= 1 && p.slaMinutes <= 1440)) return error(422, 'Час нагадування: від 1 до 1 440 хв')
      if (p.templates?.some((t) => !t.name.trim() || !t.text.trim())) return error(422, 'Заповніть назву й текст відповіді')
      if (p.ai?.auto.on && !(p.ai.auto.minutes >= 1 && p.ai.auto.minutes <= 60)) return error(422, 'Відповідь ШІ: через 1–60 хв')
      if (p.ai?.model === 'local' && !p.ai.server.trim()) return error(422, 'Вкажіть адресу локальної моделі')
      if (p.auto?.on && !p.auto.text.trim()) return error(422, 'Напишіть текст автовідповіді')
      Object.assign(store().settings, p)
      chatStore.save()
      return HttpResponse.json(store().settings)
    }),
  ),
  http.get(`${API}/chats/ai/log`, admin(() => HttpResponse.json(store().aiLog))),
  http.post(
    `${API}/chats/channels/:channel/:act`,
    admin(async ({ params, request }) => {
      const ch = store().settings.channels.find((c) => c.channel === params.channel)
      if (!ch) return error(404, 'Канал не знайдено')
      if (params.act === 'connect') {
        const b = (await request.json()) as { account: string; key: string }
        if (!b.account.trim() || !b.key.trim()) return error(422, 'Вкажіть обліковий запис і ключ доступу')
        // the key stays on the server and never comes back
        Object.assign(ch, { account: b.account.trim(), connected: true, enabled: true, checkedAt: now().toISOString() })
      } else if (params.act === 'disconnect') Object.assign(ch, { connected: false, enabled: false, checkedAt: null })
      else if (params.act === 'check') ch.checkedAt = now().toISOString()
      else return error(404, 'Невідома дія')
      chatStore.save()
      return HttpResponse.json(ch)
    }),
  ),

  // ---- internal
  http.get(
    `${API}/chats/internal`,
    handle(({ url, user }) => {
      const tab = url.searchParams.get('tab') ?? 'all'
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      return HttpResponse.json(
        roomRows(user)
          .filter((r) => (tab === 'mentions' ? r.mentioned : tab === 'orders' ? r.kind === 'order' : tab === 'people' ? r.kind !== 'order' : true))
          .filter((r) => !q || [r.title, r.sub, r.lastText].some((x) => x?.toLowerCase().includes(q))),
      )
    }),
  ),
  http.post(
    `${API}/chats/internal`,
    handle(async ({ request, user }) => {
      const b = (await request.json()) as { memberIds: string[]; title?: string }
      const ids = [...new Set([user.id, ...b.memberIds])]
      if (ids.length < 2) return error(422, 'Виберіть колегу')
      const same = store().rooms.find((r) => ids.length === 2 && r.kind === 'direct' && ids.every((id) => r.memberIds?.includes(id)))
      if (same) return HttpResponse.json({ id: same.id })
      if (ids.length > 2 && !b.title?.trim()) return error(422, 'Назвіть групу')
      const r: StoredRoom = { id: crypto.randomUUID(), kind: ids.length > 2 ? 'group' : 'direct', title: b.title?.trim() ?? '', memberIds: ids, messages: [] }
      store().rooms.push(r)
      chatStore.save()
      return HttpResponse.json({ id: r.id }, { status: 201 })
    }),
  ),
  http.get(
    `${API}/chats/internal/:id/messages`,
    handle(({ params, user }) => {
      const id = decodeURIComponent(String(params.id))
      if (id.startsWith('order:')) {
        const o = db.orders.find((x) => x.number === id.slice(6))
        return o ? HttpResponse.json({ title: o.number, messages: threadOf(o, user) }) : error(404, 'Замовлення не знайдено')
      }
      const r = roomsOf(user).find((x) => x.id === id)
      return r ? HttpResponse.json({ title: titleOf(r, user), messages: r.messages }) : error(404, 'Розмову не знайдено')
    }),
  ),
  http.post(
    `${API}/chats/internal/:id/messages`,
    handle(async ({ params, request, user }) => {
      const id = decodeURIComponent(String(params.id))
      const { text = '', file } = (await request.json()) as { text?: string; file?: ChatFile }
      if (!text.trim() && !file) return error(422, 'Повідомлення порожнє')
      const r = roomsOf(user).find((x) => x.id === id)
      if (!r) return error(404, 'Розмову не знайдено')
      const m = { id: crypto.randomUUID(), kind: 'message' as const, authorId: user.id, author: nameOf(user), role: ROLE_TITLE[user.role.role], text: text.trim(), at: now().toISOString(), ...(file ? { file } : {}) }
      r.messages.push(m)
      notifyMentions({ text: m.text, actor: user, room: r.id, memberIds: r.memberIds })
      chatStore.save()
      return HttpResponse.json(m, { status: 201 })
    }),
  ),
  http.post(
    `${API}/chats/internal/:id/read`,
    handle(({ params, user }) => {
      const id = decodeURIComponent(String(params.id))
      const order = db.orders.find((o) => `order:${o.number}` === id)
      const messages = order ? threadOf(order, user) : (roomsOf(user).find((r) => r.id === id)?.messages ?? [])
      ;(store().roomRead[user.id] ??= {})[id] = [now().toISOString(), lastAt(messages)].sort()[1]
      if (order) markOrderRead(user, order.number)
      chatStore.save()
      return new HttpResponse(null, { status: 204 })
    }),
  ),

  // ---- clients
  http.get(
    `${API}/chats/contacts`,
    replying(({ url }) => {
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const digits = q.replace(/\D/g, '')
      const hit = (c: Contact) => {
        const o = contactOption(c)
        return [o.name, o.company].some((x) => x?.toLowerCase().includes(q)) || (digits.length > 2 && c.points.some((p) => p.value.replace(/\D/g, '').includes(digits))) || (/^[wo]-\d/.test(q) && openOrders(c.id).some((x) => x.number.toLowerCase().includes(q)))
      }
      return HttpResponse.json((q ? db.contacts.filter(hit) : db.contacts).slice(0, 6).map(contactOption))
    }),
  ),
  // where a client can be written to right now
  http.get(
    `${API}/chats/reach`,
    replying(({ url }) => {
      const contact = db.contacts.find((c) => c.id === url.searchParams.get('contactId'))
      if (!contact) return error(404, 'Контакт не знайдено')
      const c = store().chats.find((x) => x.contactId === contact.id)
      const phone = contactOption(contact).phone
      const address = (ch: Channel) => c?.identities.find((i) => i.channel === ch)?.address ?? contact.points.find((p) => p.kind === ch)?.value ?? (ch === 'whatsapp' ? (phone ?? '') : '')
      return HttpResponse.json(store().settings.channels.map(({ channel }) => ({
          channel,
          address: address(channel),
          reply: address(channel) || channel !== 'email' ? replyOf(c, channel) : { mode: 'closed', until: null, reason: 'neverWrote' },
          lastAt: c?.messages.findLast((m) => m.channel === channel && m.direction !== 'system' && !m.auto)?.at ?? null,
        })))
    }),
  ),
  http.get(
    `${API}/chats`,
    live(({ url, user }) => {
      const tab = url.searchParams.get('tab') ?? 'all'
      const channel = url.searchParams.get('channel')
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const all = chatsFor(user)
      const rows = all
        .filter((c) => !channel || c.identities.some((i) => i.channel === channel))
        .map((c) => ({ c, r: rowOf(c, user) }))
        .filter(({ c, r }) => (tab === 'waiting' ? r.waiting : tab === 'mine' ? viewOf(c, user).assigneeId === user.id : true))
        .filter(({ c, r }) => !q || [r.name, r.company, r.orderNumber, ...c.identities.map((i) => i.address), ...c.messages.map((m) => m.text)].some((x) => x?.toLowerCase().includes(q)))
        .map(({ r }) => r)
      // whom to answer first
      if (tab === 'waiting') rows.sort((a, b) => Number(b.flag !== null) - Number(a.flag !== null))
      return HttpResponse.json({ items: rows, waiting: all.filter((c) => rowOf(c, user).waiting).length })
    }),
  ),
  http.post(
    `${API}/chats`,
    replying(async ({ request, user }) => {
      const b = (await request.json()) as Outgoing & { contactId: string; address: string }
      const contact = db.contacts.find((c) => c.id === b.contactId)
      if (!contact) return error(404, 'Контакт не знайдено')
      const was = store().chats.find((c) => c.contactId === contact.id)
      const open = openOrders(contact.id)
      const c: StoredChat = was ?? { id: crypto.randomUUID(), contactId: contact.id, identities: [], messages: [], orderNumber: open.length === 1 ? open[0].number : null, assigneeId: null, readAt: {}, settledAt: null }
      const known = c.identities.some((i) => i.channel === b.channel)
      if (!known) c.identities.push({ channel: b.channel, address: b.address })
      const problem = send(c, user, b)
      if (problem) {
        if (!known) c.identities.pop()
        return error(422, problem)
      }
      if (!was) store().chats.push(c)
      saveAll()
      return HttpResponse.json(viewOf(c, user), { status: 201 })
    }),
  ),
  http.get(`${API}/chats/:id`, chat(({ user }, c) => HttpResponse.json(viewOf(c, user)), 'read')),
  http.patch(
    `${API}/chats/:id`,
    chat(async ({ request, user }, c) => {
      const p = (await request.json()) as { orderNumber?: string | null; assigneeId?: string; settled?: boolean }
      if (p.orderNumber && !openOrders(c.contactId).some((o) => o.number === p.orderNumber)) return error(422, 'Це замовлення іншого клієнта')
      if (p.orderNumber !== undefined) c.orderNumber = p.orderNumber
      if (p.assigneeId) c.assigneeId = p.assigneeId
      if (p.settled) c.settledAt = c.messages.at(-1)?.at ?? null
      // not visible to me any more when I handed over a conversation and see only mine
      const view = viewOf(c, user)
      saveAll()
      return HttpResponse.json(view)
    }),
  ),
  http.post(
    `${API}/chats/:id/read`,
    chat(({ user }, c) => {
      c.readAt[user.id] = now().toISOString()
      chatStore.save()
      return new HttpResponse(null, { status: 204 })
    }, 'read'),
  ),
  http.post(
    `${API}/chats/:id/messages`,
    chat(async ({ request, user }, c) => {
      const problem = send(c, user, (await request.json()) as Outgoing)
      if (problem) return error(422, problem)
      saveAll()
      return HttpResponse.json(viewOf(c, user), { status: 201 })
    }),
  ),
  // the answer of the AI: send it now or leave it to the manager
  http.post(
    `${API}/chats/:id/auto`,
    chat(async ({ request, user }, c) => {
      const { act } = (await request.json()) as { act: 'send' | 'hold' }
      if (act === 'hold') c.aiHeld = c.messages.findLast((m) => m.direction === 'in')?.id ?? null
      else if (!sendAuto(c)) return error(409, 'На це повідомлення вже відповіли')
      if (act === 'send') c.readAt[user.id] = now().toISOString()
      chatStore.save()
      return HttpResponse.json(viewOf(c, user))
    }),
  ),
  // the order form goes to the client only when it agrees with the conversation, or when the manager insists
  http.post(
    `${API}/chats/:id/order-form`,
    chat(async ({ request, user }, c) => {
      const b = (await request.json()) as { channel: Channel; force?: boolean }
      const o = db.orders.find((x) => x.number === c.orderNumber)
      if (!o) return error(422, 'Виберіть замовлення розмови')
      if (!c.identities.some((i) => i.channel === b.channel) || !canWrite(replyOf(c, b.channel))) return error(422, 'Канал зараз не приймає повідомлень')
      const diffs = checkForm(c, o)
      if (diffs.length && !b.force) return HttpResponse.json({ sent: false, diffs })
      if (diffs.length) logForced(c, nameOf(user), diffs)
      c.messages.push({ id: crypto.randomUUID(), channel: b.channel, direction: 'out', text: '', at: now().toISOString(), author: nameOf(user), orderNumber: o.number, form: formOf(o) })
      c.readAt[user.id] = now().toISOString()
      saveAll()
      return HttpResponse.json({ sent: true, chat: viewOf(c, user) }, { status: 201 })
    }),
  ),
  http.post(
    `${API}/chats/:id/link`,
    chat(async ({ request, user }, c) => {
      const b = (await request.json()) as { contactId?: string; contact?: { name: string; phone: string } }
      let contact = db.contacts.find((x) => x.id === b.contactId)
      if (!contact && b.contact) {
        if (!b.contact.name.trim()) return error(422, 'Вкажіть імʼя')
        contact = { id: crypto.randomUUID(), name: b.contact.name.trim(), points: b.contact.phone.trim() ? [{ kind: 'phone', value: b.contact.phone.trim() }] : [], addresses: [], balance: 0, orders_count: 0, orders_sum: 0, last_order_at: null, manager_name: nameOf(user), since: now().toISOString().slice(0, 10), note: '', duplicate_of: null, archived: false, contract: null }
        db.contacts.unshift(contact)
      }
      if (!contact) return error(404, 'Контакт не знайдено')
      const target = linkChat(c, contact)
      saveAll()
      return HttpResponse.json(viewOf(target, user))
    }),
  ),
  http.post(
    `${API}/chats/:id/unlink`,
    chat(async ({ request, user }, c) => {
      const b = (await request.json()) as { channel: Channel; address: string }
      if (!c.identities.some((i) => i.channel === b.channel && i.address === b.address)) return error(404, 'Канал не знайдено')
      const out = unlinkChannel(c, b.channel, b.address)
      saveAll()
      return HttpResponse.json(viewOf(out, user))
    }),
  ),

  // Demo: a client writes now
  http.post(
    `${API}/__demo/client-message`,
    handle(
      () => {
        const on = store().settings.channels.filter((c) => c.connected && c.enabled).map((c) => c.channel)
        const known = store().chats.flatMap((c) => c.identities).filter((i) => on.includes(i.channel))
        if (!known.length) return error(409, 'Немає увімкнених каналів')
        const c = receive(known[Math.floor(Math.random() * known.length)], DEMO_TEXTS[Math.floor(Math.random() * DEMO_TEXTS.length)])
        saveDb()
        return HttpResponse.json({ id: c.id })
      },
      { failable: false },
    ),
  ),
]

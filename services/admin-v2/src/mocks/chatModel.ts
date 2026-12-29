import { phoneKey, replyState, workMinutes } from '@/features/chats/rules'
import type { Channel, ChatIdentity, ChatMessage, ChatOrder, ChatRow, ChatView, ContactMatch, ContactOption, RoleAccess } from '@/features/chats/types'
import { now } from '@/lib/clock'
import { CAPABILITIES } from '@/lib/permissions'
import type { Order, User } from '@/types'
import type { Contact, ContactPointKind } from '@/types/clients'

import { aiView, flagOf, runAuto } from './aiModel'
import { chatStore } from './chatStore'
import type { StoredChat } from './data/chats'
import { db, workshop } from './db'

/** What the server does with conversations: whose they are, what may be answered, how they join. */
export const accessOf = (u: User): RoleAccess => chatStore.get().settings.access[u.role.role]

const contactOf = (c: StoredChat) => (c.contactId ? db.contacts.find((x) => x.id === c.contactId) : undefined)
const companiesOf = (contactId: string) =>
  db.members
    .filter((m) => m.contact_id === contactId && !m.until)
    .sort((a, b) => Number(b.is_main) - Number(a.is_main))
    .flatMap((m) => db.clientCompanies.find((x) => x.id === m.company_id) ?? [])
export const contactOption = (c: Contact): ContactOption => ({ id: c.id, name: c.name, company: companiesOf(c.id)[0]?.name ?? null, phone: c.points.find((p) => p.kind === 'phone')?.value ?? null })

const CLOSED = ['successful', 'canceled', 'returned']
export function openOrders(contactId: string | null): Order[] {
  if (!contactId) return []
  const own = new Set([contactId, ...companiesOf(contactId).map((c) => c.id)])
  return db.orders.filter((o) => (o.contact_id ? o.contact_id === contactId : own.has(o.customer_id)) && !CLOSED.includes(o.status)).sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export function assigneeOf(c: StoredChat): string {
  if (c.assigneeId) return c.assigneeId
  const { byOrder, defaultAssigneeId } = chatStore.get().settings
  const manager = byOrder && c.orderNumber ? db.orders.find((o) => o.number === c.orderNumber)?.manager_id : null
  return manager && db.employees.some((e) => e.id === manager) ? manager : defaultAssigneeId
}

const talk = (c: StoredChat) => c.messages.filter((m) => m.direction !== 'system')
/** what the client wrote last and nobody has said that no answer is needed; «we are closed» is not an answer, one of the AI is */
export function waitingOf(c: StoredChat): ChatMessage[] {
  const people = talk(c).filter((m) => !m.auto || m.ai)
  const answered = people.findLastIndex((m) => m.direction === 'out')
  return people.slice(answered + 1).filter((m) => !c.settledAt || m.at > c.settledAt)
}
const waitsSince = (c: StoredChat): string | null => waitingOf(c)[0]?.at ?? null
/** the workshop is open at this moment */
export function openHours(at: Date): boolean {
  const { days, start, end } = workshop().hours
  const hm = at.toTimeString().slice(0, 5)
  return days.includes(at.getDay() || 7) && hm >= start && hm < end
}
export function lateMinutes(c: StoredChat): number | null {
  const since = waitsSince(c)
  if (!since) return null
  const min = workMinutes(new Date(since), now(), workshop().hours)
  return min > chatStore.get().settings.slaMinutes ? min : null
}

/** conversations a person may open, the newest first */
export function chatsFor(u: User): StoredChat[] {
  const a = accessOf(u)
  if (a.clients === 'none') return []
  return chatStore
    .get()
    .chats.filter((c) => talk(c).length > 0 && (a.scope === 'all' || assigneeOf(c) === u.id))
    .sort((x, y) => talk(y).at(-1)!.at.localeCompare(talk(x).at(-1)!.at))
}

export const unreadOf = (c: StoredChat, u: User) => c.messages.filter((m) => m.direction === 'in' && m.at > (c.readAt[u.id] ?? '')).length

/** in the list and for those who do not see prices */
const hiddenText = (m: ChatMessage) => `Замовлення ${m.orderNumber} на підтвердження`

export function rowOf(c: StoredChat, u: User): ChatRow {
  const contact = contactOf(c)
  const last = talk(c).at(-1)!
  return {
    id: c.id,
    contactId: contact?.id ?? null,
    name: contact?.name ?? 'Невідомий',
    company: contact ? (companiesOf(contact.id)[0]?.name ?? null) : null,
    channel: last.channel,
    address: c.identities.find((i) => i.channel === last.channel)?.address ?? '',
    orderNumber: c.orderNumber,
    lastText: (last.confirm ? hiddenText(last) : last.text) || last.file?.name || '',
    lastAt: last.at,
    lastMine: last.direction === 'out',
    unread: unreadOf(c, u),
    waiting: waitsSince(c) !== null,
    late: lateMinutes(c) !== null,
    flag: flagOf(c),
  }
}

const LAT: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia' }
const latin = (x: string) => [...x.toLowerCase()].map((ch) => LAT[ch] ?? ch).join('')

/** the contacts that own this phone or mailbox for certain */
export function exactMatches(i: ChatIdentity): Contact[] {
  const phone = phoneKey(i.address)
  return db.contacts.filter((c) => c.points.some((p) => (phone ? phoneKey(p.value) === phone : p.value.toLowerCase() === i.address.toLowerCase())))
}
/** who an unknown person may be, with the reason; the manager decides */
export function matchesOf(c: StoredChat): ContactMatch[] {
  if (c.contactId) return []
  const out = new Map<string, ContactMatch>()
  const add = (x: Contact | undefined, reason: string) => x && !out.has(x.id) && out.set(x.id, { ...contactOption(x), reason })
  for (const i of c.identities) for (const x of exactMatches(i)) add(x, phoneKey(i.address) ? 'той самий телефон' : 'та сама адреса')
  const text = talk(c)
    .filter((m) => m.direction === 'in')
    .map((m) => m.text)
    .join(' ')
  for (const n of text.match(/[WO]-\d{4,}/g) ?? []) {
    const o = db.orders.find((x) => x.number === n)
    if (o) add(db.contacts.find((x) => openOrders(x.id).includes(o)), `пише про ${n}`)
  }
  for (const p of text.match(/\+?\d[\d\s()-]{8,}\d/g) ?? []) for (const x of exactMatches({ channel: 'telegram', address: p })) add(x, 'телефон у повідомленні')
  const handle = c.identities.map((i) => i.address.toLowerCase().replace(/[^a-z0-9]/g, '')).join(' ')
  for (const x of db.contacts) {
    const words = [x.name, ...companiesOf(x.id).map((y) => y.name)].flatMap((n) => n.split(/[^\p{L}]+/u)).filter((w) => w.length >= 5)
    if (words.some((w) => handle.includes(latin(w)))) add(x, 'схожа назва')
  }
  return [...out.values()].slice(0, 3)
}

const enabled = (ch: Channel) => chatStore.get().settings.channels.some((x) => x.channel === ch && x.connected && x.enabled)
export const replyOf = (c: StoredChat | undefined, ch: Channel) => replyState(ch, c?.messages.findLast((m) => m.channel === ch && m.direction === 'in')?.at ?? null, now(), enabled(ch))

export function viewOf(c: StoredChat, u: User): ChatView {
  const contact = contactOf(c)
  const prices = CAPABILITIES[u.role.role].canSeePrices
  const canReply = accessOf(u).clients === 'reply'
  const twin = contact && db.contacts.find((x) => x.duplicate_of === contact.id || x.id === contact.duplicate_of)
  return {
    ...rowOf(c, u),
    identities: c.identities.map((i) => ({ ...i, reply: replyOf(c, i.channel) })),
    messages: prices ? c.messages : c.messages.map((m) => (m.confirm ? { ...m, text: hiddenText(m) } : m)),
    orders: openOrders(c.contactId).map((o): ChatOrder => ({ number: o.number, status: o.status, summary: o.summary, total: prices ? o.total_price : null, finishAt: o.finish_at })),
    assigneeId: assigneeOf(c),
    matches: matchesOf(c),
    duplicate: twin ? contactOption(twin) : null,
    canReply,
    ai: aiView(c, canReply),
  }
}

const byTime = (a: ChatMessage, b: ChatMessage) => a.at.localeCompare(b.at)
/** the only open order becomes the topic by itself */
function setTopic(c: StoredChat) {
  const open = openOrders(c.contactId)
  if (c.orderNumber && open.some((o) => o.number === c.orderNumber)) return
  c.orderNumber = open.length === 1 ? open[0].number : null
}
function join(into: StoredChat, from: StoredChat) {
  into.messages = [...into.messages, ...from.messages].sort(byTime)
  into.identities.push(...from.identities.filter((i) => !into.identities.some((x) => x.channel === i.channel && x.address === i.address)))
  // nothing unread may become read because the other conversation was opened later
  for (const id of new Set([...Object.keys(into.readAt), ...Object.keys(from.readAt)])) into.readAt[id] = [into.readAt[id] ?? '', from.readAt[id] ?? ''].sort()[0]
  into.settledAt = into.settledAt && from.settledAt ? [into.settledAt, from.settledAt].sort()[1] : null
  into.orderNumber ??= from.orderNumber
  chatStore.get().chats = chatStore.get().chats.filter((x) => x !== from)
}

/** one client — one conversation: the channel goes to the card, two conversations become one */
export function linkChat(c: StoredChat, contact: Contact): StoredChat {
  for (const i of c.identities) if (!contact.points.some((p) => p.kind === i.channel && p.value === i.address)) contact.points.push({ kind: i.channel as ContactPointKind, value: i.address })
  const other = chatStore.get().chats.find((x) => x !== c && x.contactId === contact.id)
  c.contactId = contact.id
  if (other) join(other, c)
  const target = other ?? c
  setTopic(target)
  return target
}

/** a channel linked by mistake becomes a conversation of its own again */
export function unlinkChannel(c: StoredChat, channel: Channel, address: string): StoredChat {
  const contact = contactOf(c)
  if (contact) contact.points = contact.points.filter((p) => !(p.kind === channel && p.value === address))
  if (c.identities.length === 1) {
    c.contactId = null
    c.orderNumber = null
    return c
  }
  const mine = (m: ChatMessage) => m.channel === channel
  const out: StoredChat = { ...c, id: crypto.randomUUID(), contactId: null, orderNumber: null, assigneeId: null, readAt: { ...c.readAt }, identities: [{ channel, address }], messages: c.messages.filter(mine) }
  c.identities = c.identities.filter((i) => !(i.channel === channel && i.address === address))
  c.messages = c.messages.filter((m) => !mine(m))
  chatStore.get().chats.push(out)
  return out
}

/** contacts are merged in «Клієнти»: their conversations follow */
export function mergeChats(keepId: string, dropId: string) {
  const { chats } = chatStore.get()
  const from = chats.find((c) => c.contactId === dropId)
  if (!from) return
  const into = chats.find((c) => c.contactId === keepId)
  if (into) join(into, from)
  else from.contactId = keepId
  chatStore.save()
}

/** a message from a channel: finds or opens the conversation, links it when exactly one contact fits */
export function receive(i: ChatIdentity, text: string): StoredChat {
  const s = chatStore.get()
  const at = now()
  let c = s.chats.find((x) => x.identities.some((y) => y.channel === i.channel && y.address === i.address))
  if (!c) {
    c = { id: crypto.randomUUID(), contactId: null, identities: [i], messages: [], orderNumber: null, assigneeId: null, readAt: {}, settledAt: null }
    s.chats.push(c)
    const exact = exactMatches(i)
    if (exact.length === 1) c = linkChat(c, exact[0])
  }
  c.messages.push({ id: crypto.randomUUID(), channel: i.channel, direction: 'in', text, at: at.toISOString(), author: null, orderNumber: c.orderNumber })
  const open = openHours(at)
  // a typical question gets a real answer at once instead of «we are closed»
  runAuto()
  // once until somebody answers
  const since = c.messages.findLastIndex((m) => m.direction === 'out' && !m.auto)
  if (s.settings.auto.on && !open && c.messages.at(-1)!.direction === 'in' && !c.messages.slice(since + 1).some((m) => m.auto && !m.orderNumber)) c.messages.push({ id: crypto.randomUUID(), channel: i.channel, direction: 'out', text: s.settings.auto.text, at: new Date(at.getTime() + 1).toISOString(), author: null, auto: true })
  chatStore.save()
  return c
}

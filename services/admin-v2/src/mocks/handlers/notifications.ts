import { http, HttpResponse } from 'msw'

import type { RoomMessage } from '@/features/chats/types'
import { operationState } from '@/features/money/model'
import { canAccessPath, rolesOf } from '@/lib/permissions'
import { formatMoney } from '@/lib/format'
import { now } from '@/lib/clock'
import type { Order, User } from '@/types'
import type { AppNotification } from '@/types/notifications'

import { chatsFor, lateMinutes, rowOf } from '../chatModel'
import { chatStore } from '../chatStore'
import { db, saveDb } from '../db'
import { silentModules } from '../moduleStore'
import { preflightRows } from '../prepressStore'
import { buildDoc } from './orderDoc'
import { API, handle } from './utils'

// Notifications (specs/10-notif): events of the bell and toasts; messages of people are «Чати». Mock contract — to be confirmed.

const ago = (min: number) => new Date(now().getTime() - min * 60_000).toISOString()

/** Artboard set for a user (Notif-Popover), created on first read. */
function seedFor(u: User): AppNotification[] {
  const exists = (n: string) => db.orders.some((o) => o.number === n)
  const pick = (want: string) => (exists(want) ? want : (db.orders.find((o) => o.manager_id)?.number ?? want))
  const me = u.name
  const list: AppNotification[] = [
    { id: crypto.randomUUID(), type: 'mention', order: pick('W-2481'), actor: 'Діана Кутова', title: 'Діана Кутова — згадка про вас', text: `@${me}, матовий ламінат закінчився на половині тиражу. Беремо глянцевий чи чекаємо поставку до завтра 10:00?`, at: ago(2), read: false },
    { id: crypto.randomUUID(), type: 'urgent', order: pick('O-0936'), actor: 'Система', title: 'Терміново — до дедлайну 1 год 40 хв', text: 'Терміново: до дедлайну 1 год 40 хв', at: ago(12), read: false },
    { id: crypto.randomUUID(), type: 'assigned', order: pick('W-2480'), actor: 'Ірина Кардаш', title: 'Ірина Кардаш призначила вас виконавцем', text: 'Ірина призначила вас виконавцем', at: ago(62), read: false },
    { id: crypto.randomUUID(), type: 'status', order: pick('W-2481'), actor: 'Олександр Самек', title: 'Олександр Самек змінив стан на «Друк»', text: 'Олександр Самек змінив стан: В роботі → Друк', at: ago(258), read: true },
    { id: crypto.randomUUID(), type: 'payment_error', order: pick('W-2477'), actor: 'LiqPay', title: 'Помилка оплати — картку відхилено', text: 'Помилка оплати — картку відхилено', at: ago(1180), read: true },
  ]
  return list
}

function listFor(u: User) {
  if (!db.notifications[u.id]) {
    db.notifications[u.id] = seedFor(u)
    saveDb()
  }
  return db.notifications[u.id]
}

/** a client waits longer than the norm: one event per wait */
function addWaiting(u: User) {
  const list = listFor(u)
  for (const c of chatsFor(u)) {
    const min = lateMinutes(c)
    if (min === null) continue
    const r = rowOf(c, u)
    const id = `wait-${c.id}-${r.lastAt}`
    if (!list.some((n) => n.id === id)) list.unshift({ id, type: 'waiting', chatId: c.id, actor: r.name, title: `${r.name} чекає відповіді ${min} хв`, text: r.lastText, at: r.lastAt, read: false })
  }
}
/** a service has stopped answering: one event per failure */
function addSilent(u: User) {
  const list = listFor(u)
  const silent = silentModules()
  // once it answers again, the next failure is a new event
  db.notifications[u.id] = list.filter((n) => !n.moduleId || silent.some((m) => m.id === n.moduleId))
  for (const m of silent)
    if (!list.some((n) => n.moduleId === m.id)) db.notifications[u.id].unshift({ id: crypto.randomUUID(), type: 'module', moduleId: m.id, actor: 'Система', title: `${m.name} не відповідає`, text: 'Перевірте підключення в «Модулях»', at: now().toISOString(), read: false })
}
/** money nobody knows the order of, and an error of a layout: one event each; a solved one is read */
function addSolvable(u: User, type: 'unknown_payment' | 'preflight', open: AppNotification[]) {
  const list = listFor(u)
  const ids = new Set(open.map((n) => n.id))
  for (const n of list) if (n.type === type && !ids.has(n.id)) n.read = true
  for (const n of open) if (!list.some((x) => x.id === n.id)) list.unshift(n)
}
function addUnknownPayments(u: User) {
  const office = (u.role.role === 'admin' || u.role.role === 'manager') && canAccessPath(u.role.role, '/bank')
  if (!office || !db.money.settings.rules.notifyUnknown) return
  const found = db.money.operations.filter((o) => operationState(o) === 'new' && !o.manual)
  addSolvable(u, 'unknown_payment', found.map((o) => ({ id: `bank-${o.id}`, type: 'unknown_payment', operationId: o.id, actor: o.party || 'Банк', title: `Нерозпізнана оплата — ${formatMoney(o.amount)}`, text: [o.party, o.purpose].filter(Boolean).join(' · '), at: o.at, read: false })))
}
function addPreflight(u: User) {
  const found = preflightRows().filter((r) => r.state === 'error' && r.open)
  addSolvable(u, 'preflight', found.map((r) => ({ id: `preflight-${r.id}`, type: 'preflight', order: r.order, check: r.id, actor: 'Префлайт', title: `Помилка макета — ${r.order}, виріб ${r.id.slice(r.order.length + 1)}`, text: r.issues[0] ? `${r.issues[0].name}: ${r.issues[0].actual}` : '', at: r.checkedAt ?? now().toISOString(), read: false })))
}
/** what the role is told about: Налаштування → Чати → Сповіщення */
function visibleFor(u: User) {
  const { events } = chatStore.get().settings
  const told = (type: keyof typeof events) => rolesOf(u).some((r) => events[type][r])
  if (told('waiting')) addWaiting(u)
  if (told('module')) addSilent(u)
  if (told('unknown_payment')) addUnknownPayments(u)
  if (told('preflight')) addPreflight(u)
  return listFor(u)
    .filter((n) => told(n.type))
    .sort((a, b) => b.at.localeCompare(a.at))
}

/** a new site order: nobody is told unless the settings say so (Володимир, 27.12.2026); the counter of «Замовлення» shows it */
export function notifyNewOrder(number: string, customer: string) {
  const { new_order } = chatStore.get().settings.events
  for (const u of db.users.filter((x) => rolesOf(x).some((r) => new_order[r])))
    listFor(u).unshift({ id: crypto.randomUUID(), type: 'new_order', order: number, actor: 'Сайт', title: `Нове замовлення з сайту — ${customer}`, text: 'Нове замовлення з сайту — очікує прийняття', at: now().toISOString(), read: false })
}

/** @Імʼя in an order or a conversation → the bell of that person */
export function notifyMentions({ text, actor, order, room, memberIds }: { text: string; actor: User; order?: string; room?: string; memberIds?: string[] | null }) {
  const who = `${actor.name} ${actor.lastname ?? ''}`.trim()
  for (const u of db.users.filter((x) => x.id !== actor.id && (!memberIds || memberIds.includes(x.id)) && new RegExp(`@${x.name}(?![\\p{L}])`, 'u').test(text)))
    listFor(u).unshift({ id: crypto.randomUUID(), type: 'mention', order, room, actor: who, title: `${who} — згадка про вас`, text, at: now().toISOString(), read: false })
  saveDb()
}

/** equipment breakdown → admins and managers; `order` only when it was reported from an order */
export function notifyBreakdown({ order, equipmentId, machine, comment, actor }: { order?: string; equipmentId: string; machine: string; comment: string; actor: string }) {
  for (const u of db.users.filter((x) => x.role.role === 'admin' || x.role.role === 'manager'))
    listFor(u).unshift({ id: crypto.randomUUID(), type: 'breakdown', order, equipmentId, actor, title: `Поломка обладнання — ${machine}`, text: comment, at: now().toISOString(), read: false })
  saveDb()
}

export const unreadCount = (u: User) => visibleFor(u).filter((n) => !n.read).length

export function markOrderRead(u: User, order: string) {
  for (const n of listFor(u)) if (n.order === order) n.read = true
  saveDb()
}

/** Conversation about an order: its comments + the events that concern me */
export function threadOf(o: Order, user: User): RoomMessage[] {
  const comments = o.number === 'W-2481' ? buildDoc(o).comments : db.comments.filter((c) => c.order_id === o.id)
  const mine = listFor(user).filter((n) => n.order === o.number)
  return [
    ...comments.map((c) => ({ id: c.id, kind: c.system ? ('system' as const) : ('message' as const), author: c.author, role: c.role ?? null, text: c.text, ...(c.file ? { file: c.file } : {}), at: c.created_at })),
    ...mine.filter((n) => n.type === 'mention' && !comments.some((c) => c.text === n.text)).map((n) => ({ id: n.id, kind: 'message' as const, author: n.actor, role: 'постобробник', text: n.text, at: n.at })),
    ...mine.filter((n) => n.type === 'assigned' || n.type === 'status' || n.type === 'urgent').map((n) => ({ id: n.id, kind: 'system' as const, author: n.actor, role: null, text: n.type === 'assigned' ? 'Вас призначено відповідальним за видачу' : n.title, at: n.at })),
  ].sort((a, b) => a.at.localeCompare(b.at))
}

export const notificationsHandlers = [
  http.get(
    `${API}/notifications`,
    handle(({ url, user }) => {
      const all = visibleFor(user)
      const tab = url.searchParams.get('tab') ?? 'all'
      const items = tab === 'mentions' ? all.filter((n) => n.type === 'mention') : all
      return HttpResponse.json({ items: items.slice(0, Number(url.searchParams.get('limit') ?? 50)), unread: all.filter((n) => !n.read).length, mentions_unread: all.filter((n) => n.type === 'mention' && !n.read).length, mentions: all.filter((n) => n.type === 'mention').length, total: all.length })
    }),
  ),
  http.patch(
    `${API}/notifications/read`,
    handle(async ({ request, user }) => {
      const b = (await request.json()) as { ids?: string[]; order?: string; all?: boolean }
      for (const n of listFor(user)) if (b.all || b.ids?.includes(n.id) || (b.order && n.order === b.order)) n.read = true
      saveDb()
      return HttpResponse.json({ unread: unreadCount(user) })
    }),
  ),
]

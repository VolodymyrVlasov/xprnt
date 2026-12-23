import { http, HttpResponse } from 'msw'

import { now } from '@/lib/clock'
import type { User } from '@/types'
import type { AppNotification, NotifThread, ThreadMessage } from '@/types/notifications'

import { db, saveDb } from '../db'
import { buildDoc } from './orderDoc'
import { API, handle } from './utils'

// Notifications (specs/10-notif): bell popover, toasts, messenger-like page. Mock contract — to be confirmed.

const ago = (min: number) => new Date(now().getTime() - min * 60_000).toISOString()

/** Artboard set for a user (Notif-Popover / Notif-Page), created on first read. */
function seedFor(u: User): AppNotification[] {
  const exists = (n: string) => db.orders.some((o) => o.number === n)
  const pick = (want: string) => (exists(want) ? want : (db.orders.find((o) => o.manager_id)?.number ?? want))
  const me = u.name
  const list: AppNotification[] = [
    { id: crypto.randomUUID(), type: 'mention', order: pick('W-2481'), actor: 'Тарас Гнатюк', title: 'Тарас Гнатюк згадав вас у коментарі', text: `@${me}, матовий ламінат закінчився на половині тиражу. Беремо глянцевий чи чекаємо поставку до завтра 10:00?`, at: ago(2), read: false },
    { id: crypto.randomUUID(), type: 'new_order', order: pick('W-2494'), actor: 'Сайт', title: 'Нове замовлення з сайту — Кавʼярня «Ранок»', text: 'Нове замовлення з сайту — очікує прийняття', at: ago(8), read: false },
    { id: crypto.randomUUID(), type: 'urgent', order: pick('O-0936'), actor: 'Система', title: 'Терміново — до дедлайну 1 год 40 хв', text: 'Терміново: до дедлайну 1 год 40 хв', at: ago(12), read: false },
    { id: crypto.randomUUID(), type: 'assigned', order: pick('W-2480'), actor: 'Олена Ковальчук', title: 'Олена Ковальчук призначила вас виконавцем', text: 'Олена призначила вас виконавцем', at: ago(62), read: false },
    { id: crypto.randomUUID(), type: 'status', order: pick('W-2481'), actor: 'Максим Руденко', title: 'Максим Руденко змінив стан на «Друк»', text: 'Максим Руденко змінив стан: В роботі → Друк', at: ago(258), read: true },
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

/** a new site order → a notification for staff (WebSocket notifications.created) */
export function notifyNewOrder(number: string, customer: string) {
  for (const id of Object.keys(db.notifications))
    db.notifications[id].unshift({ id: crypto.randomUUID(), type: 'new_order', order: number, actor: 'Сайт', title: `Нове замовлення з сайту — ${customer}`, text: 'Нове замовлення з сайту — очікує прийняття', at: now().toISOString(), read: false })
}

/** equipment breakdown → admins and managers; `order` only when it was reported from an order */
export function notifyBreakdown({ order, equipmentId, machine, comment, actor }: { order?: string; equipmentId: string; machine: string; comment: string; actor: string }) {
  for (const u of db.users.filter((x) => x.role.role === 'admin' || x.role.role === 'manager'))
    listFor(u).unshift({ id: crypto.randomUUID(), type: 'breakdown', order, equipmentId, actor, title: `Поломка обладнання — ${machine}`, text: comment, at: now().toISOString(), read: false })
  saveDb()
}

export const unreadCount = (u: User) => listFor(u).filter((n) => !n.read).length

export const notificationsHandlers = [
  http.get(
    `${API}/notifications`,
    handle(({ url, user }) => {
      const all = listFor(user)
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
  // Messenger page: one thread per order with events for me
  http.get(
    `${API}/notifications/threads`,
    handle(({ url, user }) => {
      const tab = url.searchParams.get('tab') ?? 'all'
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const byOrder = new Map<string, AppNotification[]>()
      // a breakdown without an order has no thread: it lives in the bell and opens the machine card
      for (const n of listFor(user)) if (n.order) byOrder.set(n.order, [...(byOrder.get(n.order) ?? []), n])
      const threads: NotifThread[] = [...byOrder.entries()]
        .map(([order, ns]) => {
          const o = db.orders.find((x) => x.number === order)
          const last = ns[0]
          return { order, customer: o?.customer_name ?? '', status: o?.status ?? 'pending', last_text: last.type === 'mention' ? `${last.actor.split(' ')[0]}: ${last.text}` : last.text, last_at: last.at, unread: ns.filter((n) => !n.read).length, types: [...new Set(ns.map((n) => n.type))] }
        })
        .filter((t) => (tab === 'mentions' ? t.types.includes('mention') : tab === 'mine' ? t.types.includes('assigned') || t.types.includes('urgent') : tab === 'new' ? t.types.includes('new_order') : true))
        .filter((t) => !q || t.order.toLowerCase().includes(q) || t.customer.toLowerCase().includes(q) || t.last_text.toLowerCase().includes(q))
        .sort((a, b) => b.last_at.localeCompare(a.last_at))
      return HttpResponse.json(threads)
    }),
  ),
  // Thread of an order: comments of the order + events that concern me
  http.get(
    `${API}/orders/:ref/thread`,
    handle(({ params, user }) => {
      const o = db.orders.find((x) => x.number === decodeURIComponent(String(params.ref)))
      if (!o) return HttpResponse.json([])
      const doc = buildDoc(o)
      const mine = listFor(user).filter((n) => n.order === o.number)
      const msgs: ThreadMessage[] = [
        ...doc.comments.map((c) => ({ id: c.id, kind: c.system ? ('system' as const) : ('message' as const), author: c.author, role: c.role ?? null, text: c.text, at: c.created_at })),
        ...mine
          .filter((n) => n.type === 'mention')
          .filter((n) => !doc.comments.some((c) => c.text === n.text))
          .map((n) => ({ id: n.id, kind: 'message' as const, author: n.actor, role: 'Післядрук', text: n.text, at: n.at })),
        ...mine.filter((n) => n.type === 'assigned' || n.type === 'status' || n.type === 'urgent').map((n) => ({ id: n.id, kind: 'system' as const, author: n.actor, role: null, text: n.type === 'assigned' ? 'Вас призначено відповідальним за видачу' : n.title, at: n.at })),
      ].sort((a, b) => a.at.localeCompare(b.at))
      return HttpResponse.json(msgs)
    }),
  ),
]

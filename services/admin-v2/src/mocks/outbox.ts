import { channelLabel, eventLabel, HOLD, isDoc, type OutboxAction, type OutboxChannel, type OutboxEvent, type OutboxItem } from '@/features/order-send/outbox'
import type { OrderDocKind } from '@/features/print-forms/types'
import { eventOf } from '@/features/settings/model'
import type { MessageChannel, MessageEvent } from '@/features/settings/types'
import { formatDate, formatMoney } from '@/lib/format'
import { stageIndex } from '@/lib/status'
import type { Order, User } from '@/types'

import { chatStore } from './chatStore'
import { db, findUser, saveDb } from './db'
import { clientOf, log } from './handlers/orderDoc'
import { officeStore } from './officeStore'
import { docDate, edoFor, hasDocs, lastDoc, seesDocs, sendDoc } from './orderDocs'
import { messageFor, putInChat, quietNow } from './orderMessages'

/** Automatic messages and documents wait here before they go; on the real server a queue with a timer does it, with nobody online too. */
export interface QueuedMessage {
  id: string
  orderId: string
  event: OutboxEvent
  channel: OutboxChannel
  /** who caused it: a person sees what goes after their own action */
  userId: string
  state: OutboxItem['state']
  /** real time, not the demo clock: that one starts again with the page */
  at: number
}
/** how long a sent one is still shown */
const SHOWN = 6_000

const what = (event: OutboxEvent, channel: OutboxChannel) => `«${eventLabel(event)}» · ${channelLabel(channel)}`
const tell = (o: Order, user: User, text: string, group: 'comments' | 'documents' = 'comments') => log(o, user, { group, text })
const nameOf = (u: User) => `${u.name} ${u.lastname ?? ''}`.trim()

function put(o: Order, user: User, event: OutboxEvent, channel: OutboxChannel, state: OutboxItem['state']) {
  db.outbox = [...db.outbox.filter((q) => q.state === 'sent' || q.orderId !== o.id || q.event !== event), { id: crypto.randomUUID(), orderId: o.id, event, channel, userId: user.id, state, at: Date.now() + HOLD }]
}

/** the automatic message of an event; one with something missing (no ТТН yet) is not sent, the history says why */
export function autoMessage(o: Order, user: User, event: MessageEvent | null) {
  if (!event || o.is_reprint) return
  const m = messageFor(o, clientOf(o).contact_id, event)
  if (m.mode !== 'auto') return
  if (!m.channel) return tell(o, user, `Повідомлення «${eventLabel(event)}» не надіслано: у клієнта немає каналу звʼязку`)
  if (m.missing.length) return tell(o, user, `Повідомлення «${eventLabel(event)}» не надіслано: немає значення {${m.missing[0]}}`)
  const quiet = quietNow()
  put(o, user, event, m.channel, quiet ? 'morning' : 'count')
  if (quiet) tell(o, user, `Повідомлення клієнту чекає до ${officeStore.get().messages.from}: ${what(event, m.channel)}`)
}

/** the invoice of a new order, the waybill of a ready one: goes through Вчасно by itself or is offered for printing; once */
export function autoDoc(o: Order, user: User, kind: OrderDocKind) {
  if (!hasDocs(o) || !o.manager_id || lastDoc(o, kind)) return
  const edo = edoFor(o, kind)
  put(o, user, kind, edo ? 'edo' : 'print', edo ? 'count' : 'print')
}
/** the document has been made in another way */
export function dropDocOffer(o: Order, kind: OrderDocKind) {
  db.outbox = db.outbox.filter((q) => q.orderId !== o.id || q.event !== kind || q.state === 'sent')
}

/** why it must not go any more: the order is elsewhere, or there is no way to write */
function stale(o: Order, { event, channel }: QueuedMessage): string | null {
  const stage = stageIndex(o.status)
  if (isDoc(event)) {
    if (!hasDocs(o) || (event === 'waybill' && stage < stageIndex('done'))) return 'замовлення змінено'
    return channel === 'edo' && !edoFor(o, event) ? 'Вчасно.ЕДО недоступний' : null
  }
  const there = event === 'paid' ? o.payment_status === 'paid' && stage >= stageIndex('paid') && stage < stageIndex('done') : eventOf(o.status, o.delivery.type) === event
  if (!there) return 'стан змінено'
  const m = messageFor(o, clientOf(o).contact_id, event)
  if (m.missing.length) return `немає значення {${m.missing[0]}}`
  return m.channels.some((c) => c.channel === channel) ? null : `${channelLabel(channel)} недоступний`
}

function send(q: QueuedMessage, o: Order, by?: User) {
  const user = by ?? findUser(q.userId) ?? db.users[0]
  if (isDoc(q.event)) {
    sendDoc(o, q.event, nameOf(user))
    tell(o, user, `${eventLabel(q.event)} № ${lastDoc(o, q.event)!.number} надіслано у Вчасно.ЕДО`, 'documents')
  } else {
    const { contact_id } = clientOf(o)
    // the text is made at the last moment: the order may have changed
    const m = messageFor(o, contact_id, q.event)
    if (putInChat(contact_id, q.channel as MessageChannel, { text: m.text, author: 'Система', auto: true, orderNumber: o.number })) chatStore.save()
    tell(o, user, `Клієнту надіслано повідомлення ${what(q.event, q.channel)}`)
  }
  q.state = 'sent'
  q.at = Date.now()
}

/** sends what is due and drops what is no longer true */
export function settleOutbox() {
  const before = JSON.stringify(db.outbox)
  db.outbox = db.outbox.filter((q) => {
    if (q.state === 'sent') return Date.now() - q.at < SHOWN
    const o = db.orders.find((x) => x.id === q.orderId)
    if (!o) return false
    const why = stale(o, q)
    if (why) {
      // nobody has been told of a sheet that was only offered
      if (q.state !== 'print') tell(o, findUser(q.userId) ?? db.users[0], `${isDoc(q.event) ? '' : 'Повідомлення '}«${eventLabel(q.event)}» не надіслано: ${why}`, isDoc(q.event) ? 'documents' : 'comments')
      return false
    }
    if (q.state === 'count' && Date.now() >= q.at) {
      // the hours are for messages: a document in Вчасно wakes nobody
      if (!isDoc(q.event) && quietNow()) q.state = 'morning'
      else send(q, o)
    } else if (q.state === 'morning' && !quietNow()) send(q, o)
    return true
  })
  if (JSON.stringify(db.outbox) !== before) saveDb()
}

/** a person sees what follows their own actions and what is of the orders they answer for; documents — who sees prices */
const mine = (q: QueuedMessage, user: User) => (q.userId === user.id || db.orders.some((o) => o.id === q.orderId && o.manager_id === user.id)) && (!isDoc(q.event) || seesDocs(user))

export function outboxOf(user: User): OutboxItem[] {
  return db.outbox
    .filter((q) => mine(q, user))
    .map((q) => {
      const o = db.orders.find((x) => x.id === q.orderId)!
      const { contact_id } = clientOf(o)
      return {
        id: q.id,
        order: o.number,
        event: q.event,
        channel: q.channel,
        client: isDoc(q.event) ? o.customer_name : (db.contacts.find((c) => c.id === contact_id)?.name ?? o.customer_name),
        text: isDoc(q.event) ? `№ ${o.number} від ${formatDate(lastDoc(o, q.event)?.date ?? docDate(o, q.event))} · ${formatMoney(o.total_price)}` : messageFor(o, contact_id, q.event).text,
        state: q.state,
        left: q.state === 'count' ? Math.max(0, q.at - Date.now()) : 0,
        from: officeStore.get().messages.from,
      }
    })
}

/** returns the numbers of the orders whose message has already gone */
export function actOutbox(user: User, ids: string[], action: OutboxAction): string[] {
  settleOutbox()
  const late: string[] = []
  for (const q of db.outbox.filter((x) => ids.includes(x.id) && mine(x, user))) {
    const o = db.orders.find((x) => x.id === q.orderId)!
    if (q.state === 'sent') late.push(o.number)
    else if (action === 'cancel') {
      db.outbox = db.outbox.filter((x) => x !== q)
      if (q.state !== 'print') tell(o, user, isDoc(q.event) ? `Відправку скасовано: ${what(q.event, q.channel)}` : `Повідомлення клієнту скасовано: ${what(q.event, q.channel)}`, isDoc(q.event) ? 'documents' : 'comments')
    } else if (q.state === 'print') continue
    else if (action === 'pause') q.state = 'paused'
    else send(q, o, user)
  }
  saveDb()
  return late
}

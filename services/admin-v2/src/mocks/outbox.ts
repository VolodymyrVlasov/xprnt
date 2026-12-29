import { HOLD, type OutboxAction, type OutboxItem } from '@/features/order-send/outbox'
import { EVENTS, eventOf, MESSAGE_CHANNEL } from '@/features/settings/model'
import type { MessageChannel, MessageEvent } from '@/features/settings/types'
import { stageIndex } from '@/lib/status'
import type { Order, User } from '@/types'

import { chatStore } from './chatStore'
import { db, findUser, saveDb } from './db'
import { clientOf, log } from './handlers/orderDoc'
import { officeStore } from './officeStore'
import { messageFor, putInChat, quietNow } from './orderMessages'

/** Automatic messages wait here before they go; on the real server a queue with a timer does it, with nobody online too. */
export interface QueuedMessage {
  id: string
  orderId: string
  event: MessageEvent
  channel: MessageChannel
  /** who caused it: a person sees what goes after their own action */
  userId: string
  state: OutboxItem['state']
  /** real time, not the demo clock: that one starts again with the page */
  at: number
}
/** how long a sent one is still shown */
const SHOWN = 6_000

const what = (event: MessageEvent, channel: MessageChannel) => `«${EVENTS[event].label}» · ${MESSAGE_CHANNEL[channel]}`
const tell = (o: Order, user: User, text: string) => log(o, user, { group: 'comments', text })

/** why it must not go any more: the order is elsewhere, or there is no way to write */
function stale(o: Order, { event, channel }: QueuedMessage): string | null {
  const stage = stageIndex(o.status)
  const there = event === 'paid' ? o.payment_status === 'paid' && stage >= stageIndex('paid') && stage < stageIndex('done') : eventOf(o.status, o.delivery.type) === event
  if (!there) return 'стан змінено'
  const m = messageFor(o, clientOf(o).contact_id, event)
  if (m.missing.length) return `немає значення {${m.missing[0]}}`
  return m.channels.some((c) => c.channel === channel) ? null : `${MESSAGE_CHANNEL[channel]} недоступний`
}

/** the automatic message of an event; one with something missing (no ТТН yet) is not sent, the history says why */
export function autoMessage(o: Order, user: User, event: MessageEvent | null) {
  if (!event || o.is_reprint) return
  const m = messageFor(o, clientOf(o).contact_id, event)
  if (m.mode !== 'auto') return
  if (!m.channel) return tell(o, user, `Повідомлення «${EVENTS[event].label}» не надіслано: у клієнта немає каналу звʼязку`)
  if (m.missing.length) return tell(o, user, `Повідомлення «${EVENTS[event].label}» не надіслано: немає значення {${m.missing[0]}}`)
  const quiet = quietNow()
  db.outbox = [
    ...db.outbox.filter((q) => q.state === 'sent' || q.orderId !== o.id || q.event !== event),
    { id: crypto.randomUUID(), orderId: o.id, event, channel: m.channel, userId: user.id, state: quiet ? 'morning' : 'count', at: Date.now() + HOLD },
  ]
  if (quiet) tell(o, user, `Повідомлення клієнту чекає до ${officeStore.get().messages.from}: ${what(event, m.channel)}`)
}

function send(q: QueuedMessage, o: Order, by?: User) {
  const user = by ?? findUser(q.userId) ?? db.users[0]
  const { contact_id } = clientOf(o)
  // the text is made at the last moment: the order may have changed
  const m = messageFor(o, contact_id, q.event)
  if (putInChat(contact_id, q.channel, { text: m.text, author: 'Система', auto: true, orderNumber: o.number })) chatStore.save()
  tell(o, user, `Клієнту надіслано повідомлення ${what(q.event, q.channel)}`)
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
      tell(o, findUser(q.userId) ?? db.users[0], `Повідомлення «${EVENTS[q.event].label}» не надіслано: ${why}`)
      return false
    }
    if (q.state === 'count' && Date.now() >= q.at) {
      if (quietNow()) q.state = 'morning'
      else send(q, o)
    } else if (q.state === 'morning' && !quietNow()) send(q, o)
    return true
  })
  if (JSON.stringify(db.outbox) !== before) saveDb()
}

/** a person sees the messages after their own actions and those of the orders they answer for */
const mine = (q: QueuedMessage, user: User) => q.userId === user.id || db.orders.some((o) => o.id === q.orderId && o.manager_id === user.id)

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
        client: db.contacts.find((c) => c.id === contact_id)?.name ?? o.customer_name,
        text: messageFor(o, contact_id, q.event).text,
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
    else if (action === 'pause') q.state = 'paused'
    else if (action === 'send') send(q, o, user)
    else {
      db.outbox = db.outbox.filter((x) => x !== q)
      tell(o, user, `Повідомлення клієнту скасовано: ${what(q.event, q.channel)}`)
    }
  }
  saveDb()
  return late
}

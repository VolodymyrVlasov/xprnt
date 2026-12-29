import { format } from 'date-fns'

import type { ChatMessage } from '@/features/chats/types'
import { canWrite } from '@/features/chats/rules'
import { fullAddress, hoursText } from '@/features/branches/model'
import { fillMessage, varsOf } from '@/features/settings/model'
import type { MessageChannel, MessageEvent, MessageVar, OrderMessage } from '@/features/settings/types'
import { now } from '@/lib/clock'
import { formatDate, formatInt, formatMoney, plural } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import { daysBetween, isoDay } from '@/features/production/model/calendar'
import type { Branch } from '@/features/branches/types'
import type { Order } from '@/types'

import { replyOf } from './chatModel'
import { chatStore } from './chatStore'
import type { StoredChat } from './data/chats'
import { db } from './db'
import { orderItemsOf } from './handlers/orderDoc'
import { onContract } from './mergedStore'
import { officeStore } from './officeStore'
import { readyBySchedule } from './production'
import { keyedOn, switchedOff } from './settingsStore'

/** where the client can be written to, the last used channel first */
function channelsOf(contactId: string | null): OrderMessage['channels'] {
  const contact = db.contacts.find((c) => c.id === contactId)
  if (!contact) return []
  const chat = chatStore.get().chats.find((c) => c.contactId === contact.id)
  const last = (channel: string) => chat?.messages.findLast((m) => m.channel === channel && m.direction !== 'system')?.at ?? ''
  // free text only: outside of its window WhatsApp takes nothing but an approved template
  const chats = (chat?.identities ?? []).filter((i) => i.channel !== 'email' && canWrite(replyOf(chat, i.channel)) && replyOf(chat, i.channel).mode === 'free').map((i) => ({ channel: i.channel as MessageChannel, address: i.address, at: last(i.channel) }))
  const email = chat?.identities.find((i) => i.channel === 'email')?.address ?? contact.points.find((p) => p.kind === 'email')?.value
  const phone = contact.points.find((p) => p.kind === 'phone')?.value
  return [...chats, ...(email ? [{ channel: 'email' as const, address: email, at: last('email') }] : []), ...(phone && keyedOn('sms') ? [{ channel: 'sms' as const, address: formatPhone(phone), at: '' }] : [])]
    .sort((a, b) => b.at.localeCompare(a.at))
    .map(({ channel, address }) => ({ channel, address }))
}

const dateTime = (at: string) => `${formatDate(at)} о ${format(new Date(at), 'HH:mm')}`
/** «28.11.2026 о 18:00» */
const readyText = (o: Order) => (!o.finish_at ? undefined : o.deadline_has_time ? dateTime(o.finish_at) : formatDate(o.finish_at))
const placeText = (b: Branch | undefined) => b && [fullAddress(b), b.sign && `(вивіска ${b.sign})`].filter(Boolean).join(' ')

/**
 * The ready time before the payment (Володимир, 29.12.2026). Any bank transfer, and what the workshop cannot make in the
 * standard time, counts from the payment in working days; the rest keep their time if paid soon. «Within an hour» is
 * conditional: the queue may grow, so the time is checked here and once more when the money comes.
 */
function readyIfPaid(o: Order, b: Branch): string | undefined {
  const { at, standard } = readyBySchedule(o)
  if (!at) return undefined
  if (standard && o.payment_method !== 'bank') return `${dateTime(at)} за оплати протягом години`
  const today = format(now(), 'yyyy-MM-dd')
  const last = at.slice(0, 10)
  const days = last > today ? daysBetween(today, last).slice(1).filter((d) => b.hours.days.includes(isoDay(d))).length : 0
  const n = Math.max(1, days)
  return `${n} ${plural(n, ['робочий день', 'робочі дні', 'робочих днів'])} після оплати`
}

function itemsText(o: Order): string {
  const items = orderItemsOf(o.number)
  const rows = items.map((it, i) =>
    [
      `${i + 1}/${items.length} ${it.name.toUpperCase()}`,
      ...(it.params ? it.params.split(' · ').map((p) => `· ${p}`) : []),
      `· Кількість: ${formatInt(it.qty)} ${it.unit}`,
      `· Вартість: ${formatMoney(it.price - (it.discount ?? 0))}`,
    ].join('\n'),
  )
  const less = items.reduce((s, it) => s + it.price - (it.discount ?? 0), 0) - Number(o.total_price)
  return [...rows, ...(less > 0.01 ? [`Знижка: ${formatMoney(less)}`] : [])].join('\n\n')
}

const deliveryText = (o: Order, b: Branch | undefined) =>
  o.delivery.type === 'np' ? [...new Set(['Нова Пошта', o.delivery.city, o.delivery.point])].filter(Boolean).join(', ') : o.delivery.type === 'pickup' ? `Самовивіз, ${placeText(b)}` : ['Таксі', o.delivery.point].filter(Boolean).join(', ')

/** no link of the acquirer yet: the address of the page is invented */
function payText(o: Order): string | undefined {
  if (o.payment_status === 'paid') return 'Замовлення оплачено.'
  if (onContract(db, o.customer_id)) return 'Оплата за договором.'
  switch (o.payment_method) {
    case 'cash':
      return 'Оплата готівкою в офісі.'
    case 'card':
      return 'Оплата карткою в офісі.'
    case 'bank':
      return `Оплата за рахунком № ${o.number} від ${formatDate(o.created_at)}.`
    default:
      // the module is off: no new link, the manager writes how to pay
      if ((o.payment_method === 'liqpay' || o.payment_method === 'monopay') && switchedOff(o.payment_method)) return undefined
      return `Оплата карткою будь-якого банку за посиланням: https://pay.example/${o.number}`
  }
}

/** what the client confirms; another one — the client has seen an old text */
export const stateOf = (o: Order) => JSON.stringify([orderItemsOf(o.number).map((i) => [i.name, i.params, i.qty, i.price, i.discount]), o.total_price, o.finish_at, o.delivery.type, o.delivery.city, o.delivery.point, o.payment_method])

/** the conversation of the client gets the message, by e-mail it may start here; SMS leaves only the history of the order */
export function putInChat(contactId: string | null, channel: MessageChannel, message: Pick<ChatMessage, 'text' | 'author' | 'orderNumber' | 'confirm' | 'auto'>): StoredChat | undefined {
  const address = channelsOf(contactId).find((x) => x.channel === channel)?.address
  if (!contactId || channel === 'sms' || !address) return undefined
  const { chats } = chatStore.get()
  let c = chats.find((x) => x.contactId === contactId)
  if (!c) chats.push((c = { id: crypto.randomUUID(), contactId, identities: [], messages: [], orderNumber: message.orderNumber ?? null, assigneeId: null, readAt: {}, settledAt: null }))
  if (!c.identities.some((i) => i.channel === channel)) c.identities.push({ channel, address })
  c.messages.push({ id: crypto.randomUUID(), channel, direction: 'out', at: now().toISOString(), ...message })
  return c
}

/** the text of an event for this order and the channel it goes to */
export function messageFor(o: Order, contactId: string | null, event: MessageEvent): OrderMessage & { missing: string[] } {
  const s = officeStore.get().messages
  const t = s.templates.find((x) => x.event === event)!
  const contact = db.contacts.find((c) => c.id === contactId)
  const branch = db.branches.find((b) => b.id === o.branch_id) ?? db.branches[0]
  const hours = branch && hoursText(branch.hours)
  const unpaid = o.payment_status !== 'paid' && !onContract(db, o.customer_id)
  const ready = readyText(o)
  const values: Partial<Record<MessageVar, string>> = {
    client: contact?.name.split(' ')[0],
    order: o.number,
    sum: formatMoney(o.total_price),
    ready: event === 'accepted' && unpaid && branch ? readyIfPaid(o, branch) : ready,
    ttn: o.delivery.ttn ?? undefined,
    address: placeText(branch),
    map: branch?.map,
    ...(event === 'accepted' ? { items: itemsText(o), delivery: deliveryText(o, branch), pay: payText(o) } : {}),
    hours: hours && hours.charAt(0).toLowerCase() + hours.slice(1),
  }
  const { text, missing } = fillMessage(branch?.map ? t.text : t.text.replace(/\n?.*\{map\}.*/g, ''), Object.fromEntries(varsOf(event).map((v) => [v, values[v]])))
  const channels = channelsOf(contactId)
  const has = (c: MessageChannel) => channels.some((x) => x.channel === c)
  // the last contact is a channel with a conversation; e-mail and SMS by themselves are only the spare way
  const talked = channels.find((x) => chatStore.get().chats.some((c) => c.contactId === contactId && c.messages.some((m) => m.channel === x.channel && m.direction !== 'system')))
  const wanted = s.first === 'last' ? talked?.channel : has(s.first) ? s.first : undefined
  const channel = wanted ?? (has(s.spare) ? s.spare : (channels[0]?.channel ?? null))
  return { mode: t.mode, text, channel, channels, missing }
}

/** automatic messages go only in these hours, the rest waits for the morning */
export function quietNow(): boolean {
  const { from, till } = officeStore.get().messages
  const hm = now().toTimeString().slice(0, 5)
  return hm < from || hm >= till
}

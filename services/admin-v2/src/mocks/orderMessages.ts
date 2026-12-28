import { canWrite } from '@/features/chats/rules'
import { fullAddress, hoursText } from '@/features/branches/model'
import { fillMessage, varsOf } from '@/features/settings/model'
import type { MessageChannel, MessageEvent, OrderMessage } from '@/features/settings/types'
import { now } from '@/lib/clock'
import { formatDate, formatDateTime, formatMoney } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import type { Order } from '@/types'

import { replyOf } from './chatModel'
import { chatStore } from './chatStore'
import { db } from './db'
import { officeStore } from './officeStore'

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
  return [...chats, ...(email ? [{ channel: 'email' as const, address: email, at: last('email') }] : []), ...(phone ? [{ channel: 'sms' as const, address: formatPhone(phone), at: '' }] : [])]
    .sort((a, b) => b.at.localeCompare(a.at))
    .map(({ channel, address }) => ({ channel, address }))
}

/** the text of an event for this order and the channel it goes to */
export function messageFor(o: Order, contactId: string | null, event: MessageEvent): OrderMessage & { missing: string[] } {
  const s = officeStore.get().messages
  const t = s.templates.find((x) => x.event === event)!
  const contact = db.contacts.find((c) => c.id === contactId)
  const branch = db.branches.find((b) => b.name === o.delivery.point) ?? db.branches.find((b) => b.pickup)
  const hours = branch && hoursText(branch.hours)
  const values = {
    client: contact?.name.split(' ')[0],
    order: o.number,
    sum: formatMoney(o.total_price),
    ready: o.finish_at ? (o.deadline_has_time ? formatDateTime(o.finish_at) : formatDate(o.finish_at)) : undefined,
    ttn: o.delivery.ttn ?? undefined,
    address: branch && fullAddress(branch),
    hours: hours && hours.charAt(0).toLowerCase() + hours.slice(1),
  }
  const { text, missing } = fillMessage(t.text, Object.fromEntries(varsOf(event).map((v) => [v, values[v]])))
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

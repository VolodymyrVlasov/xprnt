import type { Channel, ChatFile, ChatMessage, ReachView, ReplyState, ReplyTemplate, RoomMessage } from './types'

/** Rules of the channels, checked in their documentation on 27.12.2026 (specs/10-notif.md). The server decides; the screen only shows. */
export const HOUR = 3_600_000
export const WINDOW_HOURS = 24
export const HUMAN_DAYS = 7

/** How each channel works, for the settings and the connection dialog. */
export const CHANNEL_FACTS: Record<Channel, { first: string; reply: string; after: string; cost: string; needs: string }> = {
  telegram: { first: 'клієнт', reply: '24 год від повідомлення клієнта', after: 'з телефона або іншим каналом', cost: 'безплатно', needs: 'бот, підключений до номера в Telegram' },
  whatsapp: { first: 'клієнт; ми — лише шаблоном', reply: '24 год від повідомлення клієнта', after: 'погоджений шаблон, ≈ 0,03 $', cost: '1 000 відповідей на місяць безплатно, далі ≈ 0,03 $', needs: 'перевірений бізнес-акаунт Meta' },
  viber: { first: 'клієнт; ми — лише підписнику', reply: '24 год від повідомлення клієнта', after: 'платне повідомлення підписнику, ≈ 0,02 €', cost: '115 € на місяць', needs: 'договір з офіційним партнером Viber' },
  instagram: { first: 'клієнт', reply: '24 год від повідомлення клієнта', after: 'до 7 днів відповідає людина', cost: 'безплатно', needs: 'бізнес-акаунт Instagram і дозвіл Meta' },
  email: { first: 'хто завгодно', reply: 'без обмежень', after: 'без обмежень', cost: 'безплатно', needs: 'доступ до скриньки' },
}

const state = (mode: ReplyState['mode'], until: number | null = null, reason: ReplyState['reason'] = null): ReplyState => ({ mode, until: until === null ? null : new Date(until).toISOString(), reason })

/** What can be sent to a person now. `lastInAt` is their last message in this channel. */
export function replyState(channel: Channel, lastInAt: string | null, at: Date, enabled = true): ReplyState {
  if (!enabled) return state('closed', null, 'channelOff')
  if (channel === 'email') return state('free')
  if (!lastInAt) return channel === 'whatsapp' ? state('template', null, 'neverWrote') : state('closed', null, channel === 'viber' ? 'notSubscribed' : 'neverWrote')
  const since = new Date(lastInAt).getTime()
  const end = since + WINDOW_HOURS * HOUR
  if (at.getTime() < end) return state('free', end)
  // who wrote to the Viber bot is its subscriber
  if (channel === 'viber') return state('paid', null, 'expired')
  if (channel === 'whatsapp') return state('template', null, 'expired')
  const human = since + HUMAN_DAYS * 24 * HOUR
  if (channel === 'instagram' && at.getTime() < human) return state('human', human)
  return state('closed', null, 'expired')
}

export const canWrite = (r: ReplyState) => r.mode === 'free' || r.mode === 'paid' || r.mode === 'human'

/** The feed of one conversation: every channel in time order, or one of them. */
export interface FeedView {
  channel: Channel
  /** how many messages there were when the channel was picked */
  seen: number
}
/** A later message in another channel brings the whole feed back: it must not arrive unseen. */
export const feedChannel = (messages: Pick<ChatMessage, 'channel' | 'direction'>[], view: FeedView | null): Channel | null =>
  view && !messages.slice(view.seen).some((m) => m.direction !== 'system' && m.channel !== view.channel) ? view.channel : null

/**
 * «Написати клієнту» offers the channel of the last contact. When nothing can be sent there now, the one before it;
 * nobody has written yet: free text first, a template last.
 */
export function offeredChannel(items: ReachView[]): ReachView | undefined {
  const usable = items.filter((i) => i.address && i.reply.mode !== 'closed')
  const last = usable.filter((i) => i.lastAt).sort((a, b) => b.lastAt!.localeCompare(a.lastAt!))[0]
  return last ?? usable.find((i) => i.reply.mode === 'free') ?? usable.find((i) => canWrite(i.reply)) ?? usable[0]
}

const MEDIA = /\.(jpe?g|png|webp|gif|heic|mp4|mov|webm)$/i
export const isMedia = (f: ChatFile) => MEDIA.test(f.name)
const LINK = /((?:https?:\/\/|www\.)[^\s<>«»"]*[^\s<>«»".,:;!?)\]])/i
/** Pieces of a text: links at the odd places. */
export const splitLinks = (text: string) => text.split(new RegExp(LINK, 'gi'))
export const linkHref = (link: string) => (/^http/i.test(link) ? link : `https://${link}`)

/** a message of a client or of a colleague */
export type SentMessage = Pick<ChatMessage, 'id' | 'at' | 'text' | 'file' | 'author'> & { channel?: Channel; direction?: ChatMessage['direction']; kind?: RoomMessage['kind'] }
export interface Attachments {
  media: SentMessage[]
  files: SentMessage[]
  links: { message: SentMessage; link: string }[]
}
/** Everything sent in a conversation, the newest first. */
export function attachments(messages: SentMessage[]): Attachments {
  const sent = messages.filter((m) => m.direction !== 'system' && m.kind !== 'system').toReversed()
  return {
    media: sent.filter((m) => m.file && isMedia(m.file)),
    files: sent.filter((m) => m.file && !isMedia(m.file)),
    links: sent.flatMap((message) => splitLinks(message.text).flatMap((link, i) => (i % 2 ? [{ message, link }] : []))),
  }
}

export const phoneKey = (x: string) => {
  const d = x.replace(/\D/g, '')
  return d.length >= 9 && !x.includes('@') ? d.slice(-9) : null
}

export function fillTemplate(t: Pick<ReplyTemplate, 'text'>, v: { client?: string; order?: string; sum?: string; ready?: string }): { text: string; missing: string[] } {
  const missing: string[] = []
  const text = t.text.replace(/\{(client|order|sum|ready)\}/g, (all, k: keyof typeof v) => {
    if (v[k]) return v[k]
    missing.push(k)
    return all
  })
  return { text, missing }
}

/** Minutes of the working day between two moments; nobody is late at night. */
export function workMinutes(from: Date, to: Date, hours: { days: number[]; start: string; end: string }): number {
  const at = (d: Date, hm: string) => {
    const [h, m] = hm.split(':').map(Number)
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime()
  }
  let sum = 0
  for (let d = new Date(from.getFullYear(), from.getMonth(), from.getDate()); d <= to; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    if (!hours.days.includes(d.getDay() || 7)) continue
    sum += Math.max(0, Math.min(to.getTime(), at(d, hours.end)) - Math.max(from.getTime(), at(d, hours.start)))
  }
  return Math.floor(sum / 60_000)
}

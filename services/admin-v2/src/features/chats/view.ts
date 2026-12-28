import { format, isSameDay, subDays } from 'date-fns'
import { uk } from 'date-fns/locale'

import { now } from '@/lib/clock'
import { inputClass } from '@/lib/fieldStyles'
import { cn } from '@/lib/utils'

import type { Channel, ReplyState } from './types'

export const CHANNELS: Channel[] = ['telegram', 'whatsapp', 'viber', 'instagram', 'email']
export const CHANNEL_LABEL: Record<Channel, string> = { telegram: 'Telegram', whatsapp: 'WhatsApp', viber: 'Viber', instagram: 'Instagram', email: 'Пошта' }

/** what a ready reply still lacks: no code names for the manager */
export const blanks = (x: string) => x.replace(/\{\w+\}/g, '…')
export const hm = (iso: string) => format(new Date(iso), 'HH:mm')
/** «14:16» today, «вчора», else «22.11» */
export function shortTime(iso: string) {
  if (!iso) return ''
  const d = new Date(iso)
  return isSameDay(d, now()) ? hm(iso) : isSameDay(d, subDays(now(), 1)) ? 'вчора' : format(d, 'dd.MM')
}
/** «сьогодні, 18:00», «завтра, 14:16», «29.11, 12:20» */
export function dayTime(iso: string) {
  const d = new Date(iso)
  return `${isSameDay(d, now()) ? 'сьогодні' : isSameDay(subDays(d, 1), now()) ? 'завтра' : format(d, 'dd.MM')}, ${hm(iso)}`
}
export function dayTitle(iso: string) {
  const d = new Date(iso)
  const day = isSameDay(d, now()) ? 'Сьогодні' : isSameDay(d, subDays(now(), 1)) ? 'Вчора' : format(d, 'EEEE', { locale: uk })
  return `${day}, ${format(d, 'dd.MM.yyyy')}`
}
/** «Листопад 2026» */
export function monthTitle(iso: string) {
  const m = format(new Date(iso), 'LLLL yyyy', { locale: uk })
  return m[0].toUpperCase() + m.slice(1)
}
const left = (until: string) => {
  const min = Math.max(1, Math.ceil((new Date(until).getTime() - now().getTime()) / 60_000))
  const d = Math.floor(min / 1440)
  return d >= 1 ? `ще ${d} дн ${Math.floor((min % 1440) / 60)} год` : `ще ${Math.floor(min / 60)} год ${min % 60} хв`
}

/** Short state of a channel, for the client card and the list of channels. */
export function reach(channel: Channel, r: ReplyState): { text: string; warn: boolean } {
  if (r.reason === 'channelOff') return { text: 'канал вимкнено', warn: true }
  if (r.mode === 'free') return { text: r.until ? left(r.until) : 'без обмежень', warn: false }
  if (r.mode === 'human') return { text: left(r.until!), warn: false }
  if (r.mode === 'paid') return { text: 'платно, ≈ 0,02 €', warn: true }
  if (r.mode === 'template') return { text: 'лише шаблон, ≈ 0,03 $', warn: true }
  return { text: r.reason === 'notSubscribed' ? 'не підписаний на бот' : r.reason === 'expired' ? '24 год минули' : channel === 'email' ? 'немає адреси' : 'клієнт ще не писав', warn: true }
}
/** Full sentence over the input. */
export function replyNote(channel: Channel, r: ReplyState): { text: string; warn: boolean } | null {
  const name = CHANNEL_LABEL[channel]
  if (r.reason === 'channelOff') return { text: `${name} вимкнено в налаштуваннях`, warn: true }
  if (r.mode === 'free') return r.until ? { text: `Відповідь можлива до ${dayTime(r.until)}`, warn: false } : null
  if (r.mode === 'human') return { text: `Відповісти можна до ${dayTime(r.until!)}`, warn: false }
  if (r.mode === 'paid') return { text: '24 год минули: повідомлення платне, ≈ 0,02 €', warn: true }
  if (r.mode === 'template') return { text: `${r.reason === 'expired' ? '24 год минули' : 'Клієнт ще не писав'}: WhatsApp приймає лише погоджений шаблон`, warn: true }
  if (r.reason === 'notSubscribed') return { text: 'Клієнт не підписаний на бот Viber', warn: true }
  return { text: r.reason === 'neverWrote' ? `Клієнт ще не писав у ${name}` : `${channel === 'instagram' ? '7 днів' : '24 год'} минули: чекаємо на повідомлення клієнта`, warn: true }
}

export const textareaClass = cn(inputClass, 'h-auto min-h-[64px] resize-y py-2.5')

export const rowClass = (on: boolean) => cn('flex w-full cursor-pointer items-start gap-3 border-x-0 border-t-0 border-b bg-transparent px-3 py-2.5 text-left hover:bg-accent/60', on && 'bg-accent shadow-[inset_3px_0_0_var(--primary)]')

export const bubble = (mine: boolean) => cn('rounded-lg px-3 py-2 text-[13px] leading-5 break-words whitespace-pre-wrap', mine ? 'bg-primary text-primary-foreground' : 'bg-muted')

/** Enter sends, Shift+Enter starts a new line; not while an input method composes a word */
export const onEnter = (send: () => void) => (e: React.KeyboardEvent) => {
  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
  e.preventDefault()
  send()
}

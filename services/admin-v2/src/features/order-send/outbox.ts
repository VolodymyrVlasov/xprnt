import { FORM_LABEL } from '@/features/print-forms/model'
import type { OrderDocKind } from '@/features/print-forms/types'
import { EVENTS, MESSAGE_CHANNEL } from '@/features/settings/model'
import type { MessageChannel, MessageEvent } from '@/features/settings/types'

/** time to cancel or hold an automatic message, ms */
export const HOLD = 30_000

/** a message to the client, or a document of the order */
export type OutboxEvent = MessageEvent | OrderDocKind
/** a document goes through Вчасно.ЕДО, or a person prints it */
export type OutboxChannel = MessageChannel | 'edo' | 'print'
export const isDoc = (e: OutboxEvent): e is OrderDocKind => e === 'invoice' || e === 'waybill'
export const eventLabel = (e: OutboxEvent) => (isDoc(e) ? FORM_LABEL[e] : EVENTS[e].label)
export const channelLabel = (c: OutboxChannel) => (c === 'edo' ? 'Вчасно.ЕДО' : c === 'print' ? 'Друк' : MESSAGE_CHANNEL[c])

/** «count» — goes when the time is up; «paused» — waits for a person; «morning» — waits for the allowed hours; «print» — offered for printing; «sent» — shown for a moment after it has gone */
export type OutboxState = 'count' | 'paused' | 'morning' | 'print' | 'sent'
export type OutboxAction = 'cancel' | 'pause' | 'send'

/** an automatic message to a client that has not gone yet, or a document to print (Auto-Message, Doc-Offer) */
export interface OutboxItem {
  id: string
  order: string
  event: OutboxEvent
  channel: OutboxChannel
  client: string
  text: string
  state: OutboxState
  /** ms till it goes, for «count» */
  left: number
  /** «09:00», for «morning» */
  from: string
}

/** «0:24», the last second is still a second */
export const leftText = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

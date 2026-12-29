import type { MessageChannel, MessageEvent } from '@/features/settings/types'

/** time to cancel or hold an automatic message, ms */
export const HOLD = 30_000

/** «count» — goes when the time is up; «paused» — waits for a person; «morning» — waits for the allowed hours; «sent» — shown for a moment after it has gone */
export type OutboxState = 'count' | 'paused' | 'morning' | 'sent'
export type OutboxAction = 'cancel' | 'pause' | 'send'

/** an automatic message to a client that has not gone yet (Auto-Message) */
export interface OutboxItem {
  id: string
  order: string
  event: MessageEvent
  channel: MessageChannel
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

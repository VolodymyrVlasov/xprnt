import type { OrderStatus } from './index'

/** Notifications (specs/10-notif). Mock contract — to be confirmed with the backend. */
export type NotifType = 'mention' | 'new_order' | 'urgent' | 'assigned' | 'status' | 'payment_error' | 'breakdown'

export interface AppNotification {
  id: string
  type: NotifType
  /** order number; absent for a breakdown reported from the equipment journal */
  order?: string
  /** machine of a breakdown; without an order the notification opens its card */
  equipmentId?: string
  actor: string
  /** bold first line in the popover */
  title: string
  text: string
  at: string
  read: boolean
}

export interface NotifThread {
  order: string
  customer: string
  status: OrderStatus
  last_text: string
  last_at: string
  unread: number
  types: NotifType[]
}

export interface ThreadMessage {
  id: string
  kind: 'message' | 'system'
  author: string
  role: string | null
  text: string
  at: string
}

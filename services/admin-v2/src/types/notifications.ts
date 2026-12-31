/** Notifications (specs/10-notif). Mock contract — to be confirmed with the backend. */
export type NotifType = 'mention' | 'new_order' | 'urgent' | 'assigned' | 'status' | 'payment_error' | 'unknown_payment' | 'preflight' | 'breakdown' | 'waiting' | 'module'

export interface AppNotification {
  id: string
  type: NotifType
  /** order number; absent for a breakdown reported from the equipment journal */
  order?: string
  /** machine of a breakdown; without an order the notification opens its card */
  equipmentId?: string
  /** conversation with a client who waits for an answer */
  chatId?: string
  /** module that does not answer */
  moduleId?: string
  /** bank operation nobody knows the order of */
  operationId?: string
  /** line with an error of its layout, «O-0001-1»: opens the report of «Префлайт» */
  check?: string
  /** internal conversation of a mention outside orders */
  room?: string
  actor: string
  /** bold first line in the popover */
  title: string
  text: string
  at: string
  read: boolean
}

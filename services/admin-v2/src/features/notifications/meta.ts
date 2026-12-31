import { Banknote, Bell, CircleAlert, Clock, FileWarning, Hourglass, MessageSquare, Plug, Plus, RefreshCw, UserRound, Wrench } from 'lucide-react'

import { modulePath } from '@/features/modules/contract'
import { now } from '@/lib/clock'
import type { AppNotification, NotifType } from '@/types/notifications'

export const NOTIF_ICON: Record<NotifType, { icon: typeof Bell; cls: string }> = {
  mention: { icon: MessageSquare, cls: 'text-primary' },
  new_order: { icon: Plus, cls: 'text-success' },
  urgent: { icon: Clock, cls: 'text-destructive' },
  assigned: { icon: UserRound, cls: 'text-muted-foreground' },
  status: { icon: RefreshCw, cls: 'text-muted-foreground' },
  payment_error: { icon: CircleAlert, cls: 'text-destructive' },
  unknown_payment: { icon: Banknote, cls: 'text-warning' },
  preflight: { icon: FileWarning, cls: 'text-destructive' },
  breakdown: { icon: Wrench, cls: 'text-warning' },
  waiting: { icon: Hourglass, cls: 'text-destructive' },
  module: { icon: Plug, cls: 'text-destructive' },
}
export const TOAST_TYPE: Record<NotifType, 'info' | 'success' | 'warning' | 'error'> = { mention: 'info', new_order: 'success', urgent: 'error', assigned: 'info', status: 'info', payment_error: 'error', unknown_payment: 'warning', preflight: 'error', breakdown: 'warning', waiting: 'warning', module: 'error' }

/** where an event leads: the conversation, the order or the machine card */
export function notifLink(n: Pick<AppNotification, 'type' | 'order' | 'equipmentId' | 'chatId' | 'room' | 'moduleId' | 'operationId' | 'check'>): string | null {
  const to = (x: string) => encodeURIComponent(x)
  if (n.chatId) return `/chats?tab=clients&chat=${to(n.chatId)}`
  if (n.moduleId) return modulePath(n.moduleId)
  if (n.operationId) return `/bank/${to(n.operationId)}`
  if (n.check) return `/preflight/${to(n.check)}`
  if (n.type === 'mention') return n.room || n.order ? `/chats?tab=internal&room=${to(n.room ?? `order:${n.order}`)}` : null
  if (n.order) return `/orders/${to(n.order)}`
  return n.equipmentId ? `/workshop/equipment/${to(n.equipmentId)}` : null
}

/** «2 хв тому», «1 год тому», «сьогодні, 10:02», «вчора, 18:40» — against the business clock */
export const when = (iso: string) => {
  const d = new Date(iso)
  const min = Math.max(0, Math.floor((now().getTime() - d.getTime()) / 60_000))
  const hm = d.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })
  if (min < 1) return 'щойно'
  if (min < 60) return `${min} хв тому`
  if (min < 120) return '1 год тому'
  if (d.getDate() === now().getDate() && min < 24 * 60) return `сьогодні, ${hm}`
  return `вчора, ${hm}`
}

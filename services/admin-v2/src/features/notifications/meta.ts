import { Bell, CircleAlert, Clock, MessageSquare, Plus, RefreshCw, UserRound, Wrench } from 'lucide-react'

import { now } from '@/lib/clock'
import type { AppNotification, NotifType } from '@/types/notifications'

export const NOTIF_ICON: Record<NotifType, { icon: typeof Bell; cls: string }> = {
  mention: { icon: MessageSquare, cls: 'text-primary' },
  new_order: { icon: Plus, cls: 'text-success' },
  urgent: { icon: Clock, cls: 'text-destructive' },
  assigned: { icon: UserRound, cls: 'text-muted-foreground' },
  status: { icon: RefreshCw, cls: 'text-muted-foreground' },
  payment_error: { icon: CircleAlert, cls: 'text-destructive' },
  breakdown: { icon: Wrench, cls: 'text-warning' },
}
export const TOAST_TYPE: Record<NotifType, 'info' | 'success' | 'warning' | 'error'> = { mention: 'info', new_order: 'success', urgent: 'error', assigned: 'info', status: 'info', payment_error: 'error', breakdown: 'warning' }

/** where a notification leads: the order thread, or the machine card for a breakdown without an order */
export const notifLink = (n: Pick<AppNotification, 'order' | 'equipmentId'>) =>
  n.order ? `/notifications?order=${encodeURIComponent(n.order)}` : n.equipmentId ? `/workshop/equipment/${encodeURIComponent(n.equipmentId)}` : '/notifications'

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


/** «14:18» today, «вчора», else the date */
export const shortWhen = (iso: string) => {
  const d = new Date(iso)
  const min = (now().getTime() - d.getTime()) / 60_000
  return min < 24 * 60 && d.getDate() === now().getDate() ? d.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' }) : min < 48 * 60 ? 'вчора' : d.toLocaleDateString('uk-UA')
}

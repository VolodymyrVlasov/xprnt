import { Mail, MessageCircle, Phone, Send, Store } from 'lucide-react'

import type { PlanItem } from '@/features/production/types'
import type { DeliveryType, PaymentMethod } from '@/types'

import type { OrderItem } from '../types'
import type { BranchRef } from './api'
import type { ReqChannel, ReqDelivery } from './types'

export const REQ_CHANNELS: Array<{ id: ReqChannel; icon: typeof Mail }> = [
  { id: 'viber', icon: MessageCircle },
  { id: 'telegram', icon: Send },
  { id: 'email', icon: Mail },
  { id: 'phone', icon: Phone },
  { id: 'office', icon: Store },
]

export const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'card', 'liqpay', 'monopay', 'bank']

export function emptyDelivery(type: DeliveryType, recipient = '', phone = ''): ReqDelivery {
  return { type, city: null, warehouse: null, address: null, time: null, payer: 'recipient', recipient, phone, comment: '' }
}

/** Delivery is complete enough to place the order */
export function deliveryComplete(d: ReqDelivery | null | undefined) {
  if (!d) return false
  if (d.type === 'np') return Boolean(d.city && d.warehouse)
  if (d.type === 'pickup') return true
  return Boolean(d.address)
}

/** «1 д 2 год», «3 год 10 хв», «15 хв» */
export function leftText(ms: number) {
  const min = Math.max(0, Math.round(Math.abs(ms) / 60_000))
  const d = Math.floor(min / 1440)
  const h = Math.floor((min % 1440) / 60)
  const m = min % 60
  if (d) return `${d} д${h ? ` ${h} год` : ''}`
  if (h) return `${h} год${m ? ` ${m} хв` : ''}`
  return `${m} хв`
}

export function initials(name: string) {
  const words = name.replace(/[«»"]/g, '').split(/\s+/).filter((w) => w && !/^(ТОВ|ФОП|ГО|ПП)$/u.test(w))
  return words.slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'
}

/** «Оболонь ← Поділ»: hands over ← makes; one branch — its name */
export function branchValue(branches: BranchRef[] | undefined, branchId: string | null, productionBranchId: string | null): string | null {
  const name = (id: string | null) => branches?.find((b) => b.id === id)?.name
  const [handover, maker] = [name(branchId), name(productionBranchId)]
  return handover && maker && handover !== maker ? `${handover} ← ${maker}` : (handover ?? null)
}

/** order items for the plan of the workshop; an item without operations takes only the packing */
export const planItems = (items: (OrderItem & { ready?: boolean })[]): PlanItem[] => items.filter((i) => !i.ready).map((i) => ({ id: i.id, name: i.name, steps: i.work?.steps ?? [], dryHours: i.work?.dryHours ?? 0 }))

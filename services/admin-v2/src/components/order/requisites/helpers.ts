import { Mail, MessageCircle, Phone, Send, Store } from 'lucide-react'

import type { PlanItem } from '@/features/production/types'
import type { DeliveryType, PaymentMethod } from '@/types'

import type { OrderItem } from '../types'
import type { ReqChannel, ReqDelivery } from './types'

export const REQ_CHANNELS: Array<{ id: ReqChannel; icon: typeof Mail }> = [
  { id: 'viber', icon: MessageCircle },
  { id: 'telegram', icon: Send },
  { id: 'email', icon: Mail },
  { id: 'phone', icon: Phone },
  { id: 'office', icon: Store },
]

export const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'liqpay', 'monopay', 'bank']

export function emptyDelivery(type: DeliveryType, recipient = '', phone = ''): ReqDelivery {
  return { type, city: null, warehouse: null, branchId: type === 'pickup' ? 'podil' : null, address: null, time: null, payer: 'recipient', recipient, phone, comment: '' }
}

/** Delivery is complete enough to place the order */
export function deliveryComplete(d: ReqDelivery | null | undefined) {
  if (!d) return false
  if (d.type === 'np') return Boolean(d.city && d.warehouse)
  if (d.type === 'pickup') return Boolean(d.branchId)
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

/** ЄДРПОУ check digit (8 digits). */
export function edrpouValid(code: string) {
  if (!/^\d{8}$/.test(code)) return false
  const d = code.split('').map(Number)
  const n = Number(code)
  const base = n < 30_000_000 || n > 60_000_000 ? [1, 2, 3, 4, 5, 6, 7] : [7, 1, 2, 3, 4, 5, 6]
  const sum = (w: number[]) => w.reduce((s, x, i) => s + x * d[i], 0) % 11
  let c = sum(base)
  if (c === 10) c = sum(base.map((x) => x + 2)) % 10
  return c === d[7]
}

export function initials(name: string) {
  const words = name.replace(/[«»"]/g, '').split(/\s+/).filter((w) => w && !/^(ТОВ|ФОП|ГО|ПП)$/u.test(w))
  return words.slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'
}

/** order items for the plan of the workshop; an item without operations takes only the packing */
export const planItems = (items: (OrderItem & { ready?: boolean })[]): PlanItem[] => items.filter((i) => !i.ready).map((i) => ({ id: i.id, name: i.name, steps: i.work?.steps ?? [], dryHours: i.work?.dryHours ?? 0 }))

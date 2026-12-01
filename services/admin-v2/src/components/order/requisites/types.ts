import type { ClientCompany, DeliveryType, PaymentMethod } from '@/types'

/** «Канал звернення» of the order form (logic/08): Viber · Telegram · E-mail · Телефон · Офіс */
export type ReqChannel = 'viber' | 'telegram' | 'email' | 'phone' | 'office'

export interface ReqClient {
  company: ClientCompany
  contactId: string
}

export interface ReqDelivery {
  type: DeliveryType
  /** НП */
  city: string | null
  warehouse: string | null
  /** самовивіз */
  branchId: string | null
  /** таксі */
  address: string | null
  time: string | null
  payer: 'recipient' | 'sender'
  recipient: string
  phone: string
  comment: string
}

export interface Requisites {
  client: ReqClient | null
  payment: PaymentMethod | null
  organizationId: string | null
  delivery: ReqDelivery | null
  /** ISO datetime */
  deadline: string | null
  channel: ReqChannel | null
  urgent: boolean
}

export type ReqKey = 'client' | 'payment' | 'delivery' | 'deadline' | 'channel'

export const PAYMENT_LABEL: Record<PaymentMethod, string> = { cash: 'Готівка', liqpay: 'LiqPay', monopay: 'Monopay', bank: 'Безготівка' }
export const PAYMENT_SUB: Record<PaymentMethod, string> = { cash: 'каса філії', liqpay: 'посилання / картка', monopay: 'посилання / QR', bank: 'рахунок-фактура' }
export const CHANNEL_REQ_LABEL: Record<ReqChannel, string> = { viber: 'Viber', telegram: 'Telegram', email: 'E-mail', phone: 'Телефон', office: 'Офіс' }

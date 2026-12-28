import type { DeliveryType, PaymentMethod } from '@/types'
import type { ContactView } from '@/types/clients'

/** «Канал звернення» of the order form (logic/08): Viber · Telegram · E-mail · Телефон · Офіс */
export type ReqChannel = 'viber' | 'telegram' | 'email' | 'phone' | 'office'

/** «Контакт · Платник»: the customer contact and the payer (a company of this contact, null = personally). */
export interface ReqClient {
  contact: ContactView
  payerCompanyId: string | null
}

/** Main company of the contact = default payer; no companies → personally. */
export const defaultPayer = (c: ContactView) => c.companies.find((x) => x.is_main)?.company.id ?? c.companies[0]?.company.id ?? null

export const payerOf = (c: ReqClient) => c.contact.companies.find((x) => x.company.id === c.payerCompanyId) ?? null
/** «Софія Лисенко · ГО «Відкрите місто»» / «… · особисто» */
export const clientValue = (c: ReqClient) => `${c.contact.name} · ${payerOf(c)?.company.name ?? 'особисто'}`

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

export const PAYMENT_LABEL: Record<PaymentMethod, string> = { cash: 'Готівка', card: 'Термінал', liqpay: 'LiqPay', monopay: 'Monopay', bank: 'Безготівка' }
export const PAYMENT_SUB: Record<PaymentMethod, string> = { cash: 'каса філії', card: 'monobank на телефоні', liqpay: 'посилання / картка', monopay: 'посилання / QR', bank: 'рахунок-фактура' }
export const CHANNEL_REQ_LABEL: Record<ReqChannel, string> = { viber: 'Viber', telegram: 'Telegram', email: 'E-mail', phone: 'Телефон', office: 'Офіс' }

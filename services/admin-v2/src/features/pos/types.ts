import type { OrderMoney } from '@/features/money/types'
import type { OrderStatus } from '@/types'
import type { DocItem } from '@/types/orderDoc'

/** «До оплати»: money or a receipt is missing; «Чеки»: receipts of today */
export type PosTab = 'pay' | 'receipts'

export interface PosRow {
  id: string
  number: string
  client: string
  /** what is left to take or to fiscalize; for a finished order — its total */
  amount: number
}

export interface PosOrder {
  money: OrderMoney
  status: OrderStatus
  phone: string | null
  /** paid by the invoice of this super-order */
  mergedNumber: string | null
  items: Array<Pick<DocItem, 'id' | 'name' | 'unit' | 'qty' | 'price' | 'discount'>>
}

import type { OrderItem } from '@/components/order/types'

/** the order form kept while another screen is open (sessionStorage); «Нове замовлення» restores it */
export const DRAFT_KEY = 'xprnt-order-draft'

/** the next «Нове замовлення» starts with these lines */
export const startOrderWith = (items: OrderItem[]) => sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ items }))

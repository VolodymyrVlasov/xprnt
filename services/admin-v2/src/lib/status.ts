import type { OrderStatus, PaymentStatus, Role } from '@/types'

/** All 14 states in stage order (calculation → payment → production → logistics → final), OPanel-2-status. */
export const ORDER_STATUSES: OrderStatus[] = [
  'calculation',
  'remind',
  'pending',
  'paid',
  'execution',
  'printing',
  'printed',
  'postprint',
  'done',
  'waiting_delivery',
  'shipped',
  'successful',
  'canceled',
  'returned',
]

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  calculation: 'Розрахунок',
  remind: 'Нагадати',
  pending: 'Очікує',
  paid: 'Оплачено',
  execution: 'В роботі',
  printing: 'Друк',
  printed: 'Надруковано',
  postprint: 'Післядрук',
  done: 'Готово',
  waiting_delivery: 'Очікує доставки',
  shipped: 'Відправлено',
  successful: 'Успішно',
  canceled: 'Скасовано',
  returned: 'Повернено',
}

/** Tailwind classes per status (tokens --status-*). «Розрахунок» / «Нагадати» are outline badges. */
export const ORDER_STATUS_CLASS: Record<OrderStatus, string> = {
  calculation: 'bg-transparent text-foreground shadow-[inset_0_0_0_1px_var(--input)]',
  remind: 'bg-transparent text-warning shadow-[inset_0_0_0_1px_var(--warning)]',
  pending: 'bg-status-pending text-status-pending-foreground',
  paid: 'bg-status-paid text-status-paid-foreground',
  execution: 'bg-status-execution text-status-execution-foreground',
  printing: 'bg-status-printing text-status-printing-foreground',
  printed: 'bg-status-printed text-status-printed-foreground',
  postprint: 'bg-status-postprint text-status-postprint-foreground',
  done: 'bg-status-done text-status-done-foreground',
  waiting_delivery: 'bg-status-waiting-delivery text-status-waiting-delivery-foreground',
  shipped: 'bg-status-shipped text-status-shipped-foreground',
  successful: 'bg-status-successful text-status-successful-foreground',
  canceled: 'bg-status-canceled text-status-canceled-foreground',
  returned: 'bg-status-returned text-status-returned-foreground',
}

/** Final states: no urgency / red rows (logic/05: successful, canceled, returned, shipped). */
export const FINAL_STATUSES: OrderStatus[] = ['successful', 'canceled', 'returned', 'shipped']

/** States before production starts — items, requisites and discounts are still editable. */
export const EDITABLE_STATUSES: OrderStatus[] = ['calculation', 'remind', 'pending', 'paid']

export const isFinal = (s: OrderStatus) => FINAL_STATUSES.includes(s)

/** Forward graph of the order lifecycle (+ cancel from any non-final state). */
const NEXT: Record<OrderStatus, OrderStatus[]> = {
  calculation: ['remind', 'pending'],
  remind: ['calculation', 'pending'],
  pending: ['paid', 'execution'],
  paid: ['execution'],
  execution: ['printing'],
  printing: ['printed'],
  printed: ['postprint', 'done'],
  postprint: ['done'],
  done: ['waiting_delivery', 'shipped', 'successful'],
  waiting_delivery: ['shipped', 'successful'],
  shipped: ['successful', 'returned'],
  successful: ['returned'],
  canceled: [],
  returned: [],
}

/**
 * Status changes per role (Permissions matrix): admin / manager — whole lifecycle;
 * prepress — «paid → printed»; postpress — «printed → done».
 */
const ROLE_RANGE: Record<Role, { from: OrderStatus[]; to: OrderStatus[] } | 'all'> = {
  admin: 'all',
  manager: 'all',
  prepress: { from: ['paid', 'execution', 'printing'], to: ['execution', 'printing', 'printed'] },
  postpress: { from: ['printed', 'postprint'], to: ['postprint', 'done'] },
}

export function canTransition(role: Role, from: OrderStatus, to: OrderStatus): boolean {
  if (from === to) return false
  const range = ROLE_RANGE[role]
  if (range !== 'all' && !(range.from.includes(from) && range.to.includes(to))) return false
  if (to === 'canceled') return !isFinal(from)
  return NEXT[from].includes(to)
}

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: 'Очікує оплати',
  paid: 'Оплачено',
  failed: 'Помилка оплати',
  refunded: 'Повернено',
}

import type { OrderStatus, PaymentStatus } from '@/types'

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending: 'Очікує',
  paid: 'Оплачено',
  execution: 'В роботі',
  printing: 'Друк',
  printed: 'Надруковано',
  postprint: 'Післядрук',
  done: 'Готово',
  waiting_delivery: 'Очікує доставки',
  shipped: 'Відправлено',
  successful: 'Виконано',
  canceled: 'Скасовано',
  returned: 'Повернено',
}

/** Tailwind classes per status (tokens --status-*) */
export const ORDER_STATUS_CLASS: Record<OrderStatus, string> = {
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

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: 'Очікує оплати',
  paid: 'Оплачено',
  failed: 'Помилка оплати',
  refunded: 'Повернено',
}

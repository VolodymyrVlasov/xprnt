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

/** a person with several rights may do what any of them allows */
export function canTransition(roles: Role[], from: OrderStatus, to: OrderStatus): boolean {
  if (from === to) return false
  const may = (range: (typeof ROLE_RANGE)[Role]) => range === 'all' || (range.from.includes(from) && range.to.includes(to))
  if (!roles.some((r) => may(ROLE_RANGE[r]))) return false
  if (to === 'canceled') return !isFinal(from)
  return NEXT[from].includes(to)
}

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: 'Очікує оплати',
  paid: 'Оплачено',
  failed: 'Помилка оплати',
  refunded: 'Повернено',
}

// ---------------------------------------------------------------- order document (Order-Detail-State)

/** Stepper of the order document (Order-Detail): 9 stages in order. */
export const LIFECYCLE: OrderStatus[] = ['calculation', 'pending', 'paid', 'execution', 'printing', 'printed', 'postprint', 'done', 'successful']

/** Position of any status on the stepper (side states map onto the nearest stage). */
export function stageIndex(s: OrderStatus): number {
  const side: Partial<Record<OrderStatus, number>> = { remind: 0, waiting_delivery: 7, shipped: 7, canceled: -1, returned: -1 }
  return side[s] ?? LIFECYCLE.indexOf(s)
}

/** Statuses a role may move between in the document (prepress: В роботі ↔ Друк ↔ Надруковано; postpress: Надруковано → Післядрук → Готово / Очікує відправлення). */
const DOC_ROLE_RANGE: Record<Role, OrderStatus[] | 'all'> = {
  admin: 'all',
  manager: 'all',
  prepress: ['execution', 'printing', 'printed'],
  postpress: ['printed', 'postprint', 'done', 'waiting_delivery'],
}

export interface StateOption {
  status: OrderStatus
  /** reason when the move is not available (tooltip) */
  disabled: string | null
}

/**
 * «‹ назад» / «вперед ›» menus of the document: one step by click, any earlier / later stage from the menu
 * (skipped stages are logged). Blocked moves carry the reason.
 */
export function stateOptions(roles: Role[], o: { status: OrderStatus; payment_status: PaymentStatus; on_contract?: boolean; start_block?: { text: string; adminMay: boolean } | null; in_merged?: boolean; imposed?: boolean; print_block?: { text: string; adminMay: boolean } | null }) {
  const cur = stageIndex(o.status)
  const admin = roles.includes('admin')
  const ranges = roles.map((r) => DOC_ROLE_RANGE[r])
  const roleOk = (to: OrderStatus) => ranges.some((range) => range === 'all' || (range.includes(o.status) && range.includes(to)))
  const reason = (to: OrderStatus): string | null => {
    if (!roleOk(to)) return 'Недоступно для вашої ролі'
    if (to === 'paid' && o.in_merged && o.payment_status !== 'paid') return 'Оплата через зведене замовлення'
    const i = stageIndex(to)
    if (i >= stageIndex('execution') && cur < stageIndex('execution') && o.payment_status !== 'paid') {
      if (!o.on_contract) return o.start_block?.text ?? 'Немає оплати (публічна оферта)'
      if (o.start_block && !(o.start_block.adminMay && admin)) return o.start_block.text
    }
    if (i >= stageIndex('printing') && cur < stageIndex('printing') && o.imposed === false) return 'Немає спуску для всіх виробів'
    if (i >= stageIndex('printing') && cur < stageIndex('printing') && o.print_block && !(o.print_block.adminMay && admin)) return o.print_block.text
    return null
  }
  if (cur < 0) return { back: [] as StateOption[], forward: [] as StateOption[] }
  const back = LIFECYCLE.slice(0, cur).reverse().map((s) => ({ status: s, disabled: reason(s) }))
  // under a contract the unpaid order of a super-order goes straight into production
  const skipPaid = o.in_merged && o.on_contract && o.payment_status !== 'paid'
  const forward = LIFECYCLE.slice(cur + 1).filter((s) => !(skipPaid && s === 'paid')).map((s) => ({ status: s, disabled: reason(s) }))
  return { back, forward }
}

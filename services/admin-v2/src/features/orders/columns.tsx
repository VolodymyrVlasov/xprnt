import { columnOrderingFeature, columnVisibilityFeature, createColumnHelper, tableFeatures } from '@tanstack/react-table'

import type { Order, OrderColumnId } from '@/types'

import { BranchCell, ChannelCell, ClientCell, DeliveryCell, NumberCell, PaymentIcon, StatusCell, SumCell } from './cells'

export const journalFeatures = tableFeatures({ columnVisibilityFeature, columnOrderingFeature })

export interface ColumnMeta {
  label: string
  /** <col> width; null = takes the rest */
  width: number | null
  align?: 'left' | 'right' | 'center'
  /** cannot be hidden (lock in Налаштування → Колонки) */
  locked?: boolean
  /** hidden when the role has no «Вартість у замовленнях» */
  price?: boolean
}

/** logic/05 (2/6): fixed default order; extra columns Менеджер, Виконавець, Канал. */
export const COLUMN_META: Record<OrderColumnId, ColumnMeta> = {
  payment: { label: 'Оплата', width: 52, align: 'center' },
  number: { label: 'Замовлення · створено', width: 196, locked: true },
  client: { label: 'Клієнт / компанія', width: null },
  sum: { label: 'Сума', width: 128, align: 'right', price: true },
  status: { label: 'Стан', width: 156, locked: true },
  // shown by itself with «Усі філії» in the header
  branch: { label: 'Філія', width: 148 },
  delivery: { label: 'Доставка (ТТН)', width: 180 },
  deadline: { label: 'Дедлайн', width: 232 },
  manager: { label: 'Менеджер', width: 150 },
  executor: { label: 'Виконавець', width: 170 },
  channel: { label: 'Канал', width: 104 },
}

/** with «Філія» the client has to keep its place: the others give a little */
export const WIDTH_WITH_BRANCH: Partial<Record<OrderColumnId, number>> = { number: 168, sum: 116, status: 138, branch: 128, delivery: 152, deadline: 188 }

const helper = createColumnHelper<typeof journalFeatures, Order>()

/** Deadline is rendered by the table itself (it needs the live clock and row state). */
export const journalColumns = helper.columns([
  helper.display({ id: 'payment', header: 'Опл.', cell: ({ row }) => <PaymentIcon status={row.original.payment_status} /> }),
  helper.display({ id: 'number', header: 'Замовлення · створено', cell: ({ row }) => <NumberCell order={row.original} /> }),
  helper.display({ id: 'client', header: 'Клієнт / компанія', cell: ({ row }) => <ClientCell order={row.original} /> }),
  helper.display({ id: 'sum', header: 'Сума', cell: ({ row }) => <SumCell order={row.original} /> }),
  helper.display({ id: 'status', header: 'Стан', cell: ({ row }) => <StatusCell order={row.original} /> }),
  helper.display({ id: 'branch', header: 'Філія', cell: ({ row }) => <BranchCell order={row.original} /> }),
  helper.display({ id: 'delivery', header: 'Доставка', cell: ({ row }) => <DeliveryCell order={row.original} /> }),
  helper.display({ id: 'deadline', header: 'Дедлайн', cell: () => null }),
  helper.display({ id: 'manager', header: 'Менеджер', cell: ({ row }) => <span className="truncate">{row.original.manager_name ?? '—'}</span> }),
  helper.display({
    id: 'executor',
    header: 'Виконавець',
    cell: ({ row }) => <span className="line-clamp-2">{row.original.executor_names.join(', ') || '—'}</span>,
  }),
  helper.display({ id: 'channel', header: 'Канал', cell: ({ row }) => <ChannelCell order={row.original} /> }),
])

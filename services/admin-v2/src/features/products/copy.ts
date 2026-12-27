import { toast } from 'sonner'

import type { OrderItem } from '@/components/order/types'

import { clientText } from './cart'

export async function copyForClient(items: OrderItem[]) {
  try {
    await navigator.clipboard.writeText(clientText(items))
    toast.success('Розрахунок скопійовано', { description: 'Вставте його в чат клієнту' })
  } catch {
    toast.error('Не вдалося скопіювати')
  }
}

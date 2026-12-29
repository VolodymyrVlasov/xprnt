import { useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'

import type { FormResult } from '@/features/chats/aiTypes'
import type { ChatView } from '@/features/chats/types'
import type { MessageChannel, OrderConfirmation } from '@/features/settings/types'
import { api } from '@/lib/api'

interface Target {
  order: string
  /** the program offers it by itself: not when «Налаштування → Повідомлення» say so */
  offer?: boolean
  /** the channel of the conversation it is opened from */
  channel?: MessageChannel
}
/** «Надіслати клієнту»: the window lives in the layout, so the journal, the order and a conversation open the same one */
export const useOrderSend = create<{ target: Target | null }>()(() => ({ target: null }))
export const openOrderSend = (target: Target) => useOrderSend.setState({ target })
export const closeOrderSend = () => useOrderSend.setState({ target: null })

const path = (order: string) => `/orders/${encodeURIComponent(order)}/confirmation`
export const useConfirmation = (order: string) => useQuery({ queryKey: ['orders', 'confirmation', order], queryFn: ({ signal }) => api.get<OrderConfirmation>(path(order), undefined, signal), gcTime: 0, retry: false })

export function useConfirmationWrites(order: string) {
  const qc = useQueryClient()
  const told = () => {
    void qc.invalidateQueries({ queryKey: ['orders', 'history', order] })
    void qc.invalidateQueries({ queryKey: ['chats'] })
  }
  return {
    send: async (b: { channel: MessageChannel; text: string; force?: boolean }) => {
      const r = await api.post<FormResult<never>>(path(order), b)
      told()
      return r as { sent: true } | (Extract<FormResult<never>, { sent: false }> & { chat: ChatView })
    },
    copied: async () => {
      await api.post(`${path(order)}/copied`)
      told()
    },
  }
}

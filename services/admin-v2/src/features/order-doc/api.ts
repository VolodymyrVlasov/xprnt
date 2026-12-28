import { useQuery, useQueryClient } from '@tanstack/react-query'

import type { MessageChannel, MessageEvent, OrderMessage } from '@/features/settings/types'
import { api } from '@/lib/api'
import type { Order, OrderStatus } from '@/types'
import type { ChatFile } from '@/features/chats/types'
import type { DocItem, ImpositionReport, OrderComment, OrderDoc, OrderHistory, PreflightReport, RelatedResponse } from '@/types/orderDoc'

export const docKey = (ref: string) => ['orders', 'doc', ref] as const

export function useOrderDoc(ref: string) {
  return useQuery({
    queryKey: docKey(ref),
    queryFn: ({ signal }) => api.get<OrderDoc>(`/orders/${encodeURIComponent(ref)}`, undefined, signal),
    // comments and states change from other users — keep it fresh (stands in for WebSocket)
    refetchInterval: 15_000,
  })
}

const enc = encodeURIComponent

/** Writes return the updated document; the cache is updated and the journals are invalidated. */
export function useDocWrites(ref: string) {
  const qc = useQueryClient()
  const apply = async (p: Promise<OrderDoc>) => {
    const doc = await p
    qc.setQueryData(docKey(ref), doc)
    // the reserve and the balance follow the state of the order
    void qc.invalidateQueries({ queryKey: ['stock'] })
    void qc.invalidateQueries({ queryKey: ['orders'], predicate: (q) => q.queryKey[1] !== 'doc' })
    return doc
  }
  return {
    status: (b: { status: OrderStatus; reason?: string; comment?: string; notify?: string[]; writeOff?: Array<{ balanceId: string; qty: number }> }) => apply(api.put<OrderDoc>(`/orders/${enc(ref)}/status`, b)),
    requisites: (b: Record<string, unknown>) => apply(api.put<OrderDoc>(`/orders/${enc(ref)}`, b)),
    items: (items: DocItem[]) => apply(api.put<OrderDoc>(`/orders/${enc(ref)}/items`, { items })),
    itemReady: (itemId: string, ready: boolean) => apply(api.patch<OrderDoc>(`/orders/${enc(ref)}/items/${enc(itemId)}`, { ready })),
    comment: async (text: string, file?: ChatFile) => {
      const c = await api.post<OrderComment>(`/orders/${enc(ref)}/comments`, { text, file })
      await qc.invalidateQueries({ queryKey: docKey(ref) })
      return c
    },
    /** the text of an event for this order, by «Налаштування» → «Повідомлення» */
    message: (event: MessageEvent) => api.get<OrderMessage>(`/orders/${enc(ref)}/message`, { event }),
    notify: (channel: MessageChannel, text: string) => api.post<{ ok: boolean }>(`/orders/${enc(ref)}/notify`, { channel, text }),
    reprint: async (b: { items: Array<{ id: string; qty: number }>; reason: string; responsible: string; comment: string }) => {
      const o = await api.post<Order>(`/orders/${enc(ref)}/reprint`, b)
      await qc.invalidateQueries({ queryKey: ['orders'] })
      return o
    },
  }
}

export function useOrderHistory(ref: string, types: string[]) {
  return useQuery({
    queryKey: ['orders', 'history', ref, types],
    queryFn: ({ signal }) => api.get<OrderHistory>(`/orders/${enc(ref)}/history`, { types: types.join(',') || undefined }, signal),
  })
}

export const useRelated = (ref: string) =>
  useQuery({ queryKey: ['orders', 'related', ref], queryFn: ({ signal }) => api.get<RelatedResponse>(`/orders/${enc(ref)}/related`, undefined, signal) })

export const usePreflight = (id: string) =>
  useQuery({ queryKey: ['preflight', id], queryFn: ({ signal }) => api.get<PreflightReport>(`/preflight/${enc(id)}`, undefined, signal) })

export const useImposition = (id: string) =>
  useQuery({ queryKey: ['imposition', id], queryFn: ({ signal }) => api.get<ImpositionReport>(`/imposition/${enc(id)}`, undefined, signal), retry: false })

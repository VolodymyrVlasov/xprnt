import { keepPreviousData, useInfiniteQuery, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'

import { useCurrentUser } from '@/features/auth/authStore'
import { api } from '@/lib/api'
import type { CursorPage, Order, OrderListResponse, OrderTab, OrderTabKey, OrderStatus, ParticipantHit, TableSettings, TransitionInfo } from '@/types'

import { filtersToQuery, type JournalFilters, type JournalSort } from './filters'

export interface OrderDetail extends Order {
  items: Array<{ id: string; name: string; params: string; qty: number; unit: string; price: number }>
  comments: Array<{ id: string; author: string; text: string; created_at: string }>
}

export const ordersKeys = {
  all: ['orders'] as const,
  received: (q: unknown) => ['orders', 'received', q] as const,
  fresh: ['orders', 'new'] as const,
  facets: (q: unknown) => ['orders', 'facets', q] as const,
  transitions: (ids: string[]) => ['orders', 'transitions', ids] as const,
  detail: (ref: string) => ['orders', 'detail', ref] as const,
}

/** «Замовлення» (accepted): filters, sort, portions of 50 with a cursor (infinite scroll, CHANGELOG 02.12). */
export function useReceivedOrders(filters: JournalFilters, sort: JournalSort, tab: OrderTabKey) {
  const q = { ...filtersToQuery(filters), sort, tab, limit: 50 }
  return useInfiniteQuery({
    queryKey: ordersKeys.received(q),
    queryFn: ({ signal, pageParam }) => api.get<CursorPage<Order> & { all_total: number }>('/orders/', { ...q, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  })
}

/** «Нові замовлення»: polled (stands in for the orders.created WebSocket). */
export function useNewOrders() {
  return useQuery({
    queryKey: ordersKeys.fresh,
    queryFn: ({ signal }) => api.get<OrderListResponse>('/orders/', { group: 'new' }, signal),
    refetchInterval: 5_000,
  })
}

export function useOrderFacets(filters: JournalFilters, tab: OrderTabKey) {
  const q = { ...filtersToQuery(filters), tab }
  return useQuery({
    queryKey: ordersKeys.facets(q),
    queryFn: ({ signal }) => api.get<{ status: Record<OrderStatus, number>; total: number }>('/orders/facets', q, signal),
    placeholderData: keepPreviousData,
  })
}

export function useTransitions(ids: string[]) {
  return useQuery({
    queryKey: ordersKeys.transitions(ids),
    queryFn: ({ signal }) => api.get<TransitionInfo[]>('/orders/transitions', { ids: ids.join(',') }, signal),
    enabled: ids.length > 0,
    staleTime: 0,
  })
}

export function useParticipantSearch(q: string, scope: string) {
  return useQuery({
    queryKey: ['orders', 'participants', q, scope],
    queryFn: ({ signal }) => api.get<ParticipantHit[]>('/orders/participants/search', { q, scope }, signal),
    enabled: q.trim().length >= 2,
    placeholderData: keepPreviousData,
  })
}

export function useTableSettings() {
  const user = useCurrentUser()
  return useQuery({
    queryKey: ['table-settings', 'orders', user.id],
    queryFn: ({ signal }) => api.get<TableSettings>('/users/me/table-settings/orders', undefined, signal),
    staleTime: Infinity,
  })
}

export function useSaveTableSettings() {
  const user = useCurrentUser()
  const qc = useQueryClient()
  const key = ['table-settings', 'orders', user.id]
  return useMutation({
    // optimistic: the table updates immediately, the PUT follows
    mutationFn: async (s: TableSettings) => {
      qc.setQueryData(key, s)
      return api.put<TableSettings>('/users/me/table-settings/orders', s)
    },
  })
}

export function useOrderDetail(ref: string) {
  return useQuery({
    queryKey: ordersKeys.detail(ref),
    queryFn: ({ signal }) => api.get<OrderDetail>(`/orders/${encodeURIComponent(ref)}`, undefined, signal),
  })
}

export function useAcceptOrder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (ref: string) => {
      const o = await api.post<Order>(`/orders/${encodeURIComponent(ref)}/accept`)
      await qc.invalidateQueries({ queryKey: ordersKeys.all })
      return o
    },
  })
}

export async function bulkChangeStatus(ids: string[], status: OrderStatus) {
  return api.post<{ changed: string[]; skipped: string[] }>('/orders/bulk-status', { ids, status })
}

export async function addComments(orderIds: string[], text: string, notify: boolean) {
  return api.post<{ added: number }>('/orders/comments', { order_ids: orderIds, text, notify })
}

// ---------------------------------------------------------------- journal tabs (Orders-Tab-*)

export function useOrderTabs() {
  const user = useCurrentUser()
  return useQuery({
    queryKey: ['order-tabs', user.id],
    queryFn: ({ signal }) => api.get<OrderTab[]>('/users/me/order-tabs', undefined, signal),
    staleTime: Infinity,
  })
}

/** Optimistic: the tab strip updates at once, PUT /users/me/order-tabs follows. */
export function useSaveOrderTabs() {
  const user = useCurrentUser()
  const qc = useQueryClient()
  const key = ['order-tabs', user.id]
  return useMutation({
    mutationFn: async (tabs: OrderTab[]) => {
      const prev = qc.getQueryData<OrderTab[]>(key)
      qc.setQueryData(key, tabs)
      try {
        const saved = await api.put<OrderTab[]>('/users/me/order-tabs', tabs)
        qc.setQueryData(key, saved)
        return saved
      } catch (e) {
        qc.setQueryData(key, prev)
        throw e
      }
    },
  })
}

/** Tab counters (GET /orders/count?tab=…), live: refetched with the journal. */
export function useTabCounts(tabs: OrderTabKey[], filters: JournalFilters) {
  const q = filtersToQuery(filters)
  return useQueries({
    queries: tabs.map((tab) => ({
      queryKey: ['orders', 'count', tab, q],
      queryFn: ({ signal }: { signal: AbortSignal }) => api.get<{ count: number }>('/orders/count', { ...q, tab }, signal),
      placeholderData: keepPreviousData,
      refetchInterval: 15_000,
    })),
    combine: (rs) => Object.fromEntries(tabs.map((t, i) => [t, rs[i].data?.count])) as Record<string, number | undefined>,
  })
}

/** Preview count in «Нова вкладка»: accepted orders in the chosen states under the current filters. */
export function useStatusesCount(statuses: OrderStatus[], filters: JournalFilters, enabled: boolean) {
  const q = { ...filtersToQuery(filters), tab: 'all', statuses_override: statuses.join(',') }
  return useQuery({
    queryKey: ['orders', 'count', 'preview', q],
    queryFn: ({ signal }) => api.get<{ count: number }>('/orders/count', q, signal),
    placeholderData: keepPreviousData,
    enabled,
  })
}

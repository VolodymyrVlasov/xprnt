import { keepPreviousData, useInfiniteQuery, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

import { api } from '@/lib/api'
import type { CursorPage } from '@/types'

import { MERGED_STATES } from './model'
import type { MergedCandidate, MergedChannel, MergedEvent, MergedFacets, MergedPayer, MergedPayMethod, MergedRow, MergedRule, MergedSort, MergedState, MergedTab, MergedView } from './types'

// ---------------------------------------------------------------- journal state (session)

export type MergedCol = 'number' | 'payer' | 'period' | 'orders' | 'total' | 'received' | 'due' | 'state' | 'invoice' | 'manager'

export interface MergedFilters {
  q: string
  from: string | null
  to: string | null
  states: MergedState[]
  manager: string | null
  rule: MergedRule['kind'] | null
  overdue: boolean
}

export const defaultMergedFilters = (): MergedFilters => ({ q: '', from: null, to: null, states: [...MERGED_STATES], manager: null, rule: null, overdue: false })

interface MergedStore {
  tab: MergedTab
  sort: MergedSort
  filters: MergedFilters
  hidden: MergedCol[]
  setTab: (t: MergedTab) => void
  setSort: (s: MergedSort) => void
  setFilters: (p: Partial<MergedFilters>) => void
  reset: () => void
  toggleCol: (c: MergedCol) => void
}

export const useMergedStore = create<MergedStore>()(
  persist(
    (set) => ({
      tab: 'all',
      sort: 'created_desc',
      filters: defaultMergedFilters(),
      hidden: ['received', 'manager'],
      setTab: (tab) => set({ tab }),
      setSort: (sort) => set({ sort }),
      setFilters: (p) => set((s) => ({ filters: { ...s.filters, ...p } })),
      reset: () => set({ filters: defaultMergedFilters() }),
      toggleCol: (c) => set((s) => ({ hidden: s.hidden.includes(c) ? s.hidden.filter((x) => x !== c) : [...s.hidden, c] })),
    }),
    { name: 'xprnt-super-orders', storage: createJSONStorage(() => sessionStorage) },
  ),
)

const toQuery = (f: MergedFilters) => ({
  q: f.q || undefined,
  from: f.from ?? undefined,
  to: f.to ?? undefined,
  states: f.states.length === MERGED_STATES.length ? undefined : f.states.join(',') || 'none',
  manager: f.manager ?? undefined,
  rule: f.rule ?? undefined,
  overdue: f.overdue ? '1' : undefined,
})

// ---------------------------------------------------------------- queries

const KEY = 'super-orders'
const path = (number: string) => `/super-orders/${encodeURIComponent(number)}`

export function useMergedList(tab: MergedTab, sort: MergedSort, f: MergedFilters) {
  const q = { ...toQuery(f), tab, sort, limit: 50 }
  return useInfiniteQuery({
    queryKey: [KEY, 'list', q],
    queryFn: ({ signal, pageParam }) => api.get<CursorPage<MergedRow>>('/super-orders', { ...q, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  })
}

export function useMergedCounts(tabs: MergedTab[], f: MergedFilters) {
  const q = toQuery(f)
  return useQueries({
    queries: tabs.map((tab) => ({
      queryKey: [KEY, 'count', tab, q],
      queryFn: ({ signal }: { signal: AbortSignal }) => api.get<{ count: number }>('/super-orders/count', { ...q, tab }, signal),
      placeholderData: keepPreviousData,
    })),
    combine: (rs) => Object.fromEntries(tabs.map((t, i) => [t, rs[i].data?.count])) as Partial<Record<MergedTab, number>>,
  })
}

export const useMergedFacets = (tab: MergedTab, f: MergedFilters, enabled: boolean) =>
  useQuery({ queryKey: [KEY, 'facets', tab, toQuery(f)], queryFn: ({ signal }) => api.get<MergedFacets>('/super-orders/facets', { ...toQuery(f), tab }, signal), enabled, placeholderData: keepPreviousData })

export const useMerged = (number: string) => useQuery({ queryKey: [KEY, 'doc', number], queryFn: ({ signal }) => api.get<MergedView>(path(number), undefined, signal) })

export const useMergedHistory = (number: string | null) =>
  useQuery({ queryKey: [KEY, 'history', number], queryFn: ({ signal }) => api.get<MergedEvent[]>(`${path(number!)}/history`, undefined, signal), enabled: number !== null })

/** payers by a search text, or exactly these ids */
export const useMergedPayers = (p: { q?: string; ids?: string[] }, enabled = true) =>
  useQuery({
    queryKey: [KEY, 'payers', p],
    queryFn: ({ signal }) => api.get<MergedPayer[]>('/super-orders/payers', { q: p.q || undefined, ids: p.ids?.join(',') }, signal),
    enabled,
    placeholderData: keepPreviousData,
  })

export const useMergedCandidates = (payerId: string | null) =>
  useQuery({ queryKey: [KEY, 'candidates', payerId], queryFn: ({ signal }) => api.get<MergedCandidate[]>('/super-orders/candidates', { payer: payerId! }, signal), enabled: payerId !== null })

/** open documents of a payer: where an order may be added */
export const useOpenMerged = (payerName: string | null) =>
  useQuery({
    queryKey: [KEY, 'open', payerName],
    queryFn: async ({ signal }) => (await api.get<CursorPage<MergedRow>>('/super-orders', { tab: 'open', q: payerName!, limit: 20 }, signal)).items.filter((r) => r.payerName === payerName),
    enabled: payerName !== null,
  })

// ---------------------------------------------------------------- writes

export interface CreateMerged {
  payerId: string
  title: string | null
  managerName: string
  rule?: MergedRule
  orderIds: string[]
}

/** Every write changes the document, the journals and the orders in it. */
export function useMergedWrites() {
  const qc = useQueryClient()
  const run = async <T,>(p: Promise<T>) => {
    const r = await p
    await Promise.all([qc.invalidateQueries({ queryKey: [KEY] }), qc.invalidateQueries({ queryKey: ['orders'] })])
    return r
  }
  return {
    create: (b: CreateMerged) => run(api.post<MergedView>('/super-orders', b)),
    patch: (n: string, b: { title?: string | null; managerName?: string; rule?: MergedRule }) => run(api.patch<MergedView>(path(n), b)),
    addOrders: (n: string, orderIds: string[]) => run(api.post<MergedView>(`${path(n)}/orders`, { orderIds })),
    /** null: that was the last order, the document is gone */
    removeOrder: (n: string, orderId: string) => run(api.delete<MergedView | null>(`${path(n)}/orders/${encodeURIComponent(orderId)}`)),
    disband: (n: string) => run(api.delete<null>(path(n))),
    issueInvoice: (n: string, b: { companyId: string; date: string; dueDate: string; channels: MergedChannel[] }) => run(api.post<MergedView>(`${path(n)}/invoice`, b)),
    refreshInvoice: (n: string) => run(api.put<MergedView>(`${path(n)}/invoice`, {})),
    sendInvoice: (n: string) => run(api.post<MergedView>(`${path(n)}/invoice/send`, {})),
    cancelInvoice: (n: string) => run(api.delete<MergedView>(`${path(n)}/invoice`)),
    pay: (n: string, b: { key: string; method: MergedPayMethod; amount: number; date: string }) => run(api.post<MergedView>(`${path(n)}/payments`, b)),
    cancelPayment: (n: string, id: string, reason: string) => run(api.post<MergedView>(`${path(n)}/payments/${encodeURIComponent(id)}/cancel`, { reason })),
  }
}
